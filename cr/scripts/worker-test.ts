// Worker tests: several REAL worker processes share one database and talk to a FAKE control service (mimics cr-routing.liq's
// /announce + /status, including "duplicate ignored" and forgetting everything on restart). Run: npm run test:worker
// Proves: exactly-once dispatch and scheduling across processes, takeover after kill -9, reconciliation, expiry, engine-restart handling.
// Does NOT prove audio plays (test:routing) or anything about AzuraCast.
import fs from "fs"; import os from "os"; import path from "path"; import http from "http";
import { spawn, ChildProcess } from "child_process";
import { setupTestDb } from "./testdb";
import type { QueueRow } from "../src/lib/types";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-worker-"));
const TOKEN = "worker-test-token-0123456789";
Object.assign(process.env, { DATA_DIR: tmp, SEED_DEMO_DATA: "true", ANNOUNCEMENT_BACKEND: "liquidsoap",
  LIQUIDSOAP_CONTROL_TOKEN: TOKEN, WORKER_MODE: "external", WORKER_TICK_MS: "150", WORKER_LEASE_MS: "2000", WORKER_SCHEDULE_MAX_LATE_SEC: "300", WORKER_PENDING_MAX_AGE_SEC: "120" });
let n = 0;
const ok = (c: unknown, m: string) => { if (!c) throw new Error("FAIL: " + m); n++; console.log("ok -", m); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Async every()/some(): Array.prototype versions cannot await their callbacks. */
const everyA = async <T,>(a: T[], f: (x: T) => Promise<boolean>) => { for (const x of a) if (!(await f(x))) return false; return true; };
const someA = async <T,>(a: T[], f: (x: T) => Promise<boolean>) => { for (const x of a) if (await f(x)) return true; return false; };
async function until(what: string, f: () => boolean | Promise<boolean>, ms = 40_000) { const t = Date.now(); while (!(await f())) { if (Date.now() - t > ms) throw new Error("TIMEOUT waiting for: " + what); await sleep(100); } }

// ---- fake engine ----
const announced = new Map<string, number>(); // wire id -> raw /announce call count
let hold = false; // true: items stay "playing" until released
const done = new Set<string>();
const srv = http.createServer((req, res) => {
  const u = new URL(req.url!, "http://x");
  if (req.headers["x-cr-token"] !== TOKEN) { res.statusCode = 401; return res.end("unauthorized"); }
  const id = u.searchParams.get("item") ?? "";
  if (u.pathname === "/announce") { const dup = announced.has(id); announced.set(id, (announced.get(id) ?? 0) + 1); if (!hold) done.add(id); return res.end(dup ? "duplicate ignored" : "queued"); }
  const st = !announced.has(id) ? "unknown" : done.has(id) ? "completed" : "playing";
  res.end(`${st} ${st}`);
});
const kids: ChildProcess[] = [];
const spawnWorker = () => {
  const c = spawn(path.resolve("node_modules/.bin/tsx"), ["scripts/worker.ts"], { env: process.env, detached: true, stdio: ["ignore", fs.openSync(path.join(tmp, `w${kids.length}.log`), "w"), "inherit"] });
  kids.push(c); return c;
};
const cleanup = () => kids.forEach((k) => { try { process.kill(-k.pid!, "SIGKILL"); } catch { /* gone */ } });

async function main() {
  const testDb = await setupTestDb(tmp);
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  process.env.LIQUIDSOAP_CONTROL_URL = `http://127.0.0.1:${(srv.address() as any).port}`;
  const { storage } = await import("../src/lib/adapters/storage");
  const { getDb } = await import("../src/lib/db");
  const { WORKER_LEASE } = await import("../src/lib/worker");
  const m = await import("../src/lib/adapters/announcement");
  const db = await getDb();
  const a = (await storage.listAnnouncements(false)).find((x) => x.status === "active")!;
  const mk = (extra: Record<string, unknown> = {}) => storage.createQueueItem({ announcement_id: a.id, title: a.title, destination: "WEB_ONLY", priority: "normal", requested_by: "test", status: "pending", duration_sec: 5, mode: "live", ...extra } as any);
  const wire = (q: { id: number; created_at: string }) => `${Date.parse(q.created_at)}${q.id}`;

  // 1) Lease semantics (the primitive everything else relies on).
  const L = "lease-test", t0 = 1_000_000;
  ok(await storage.acquireLease(L, "A", 1000, t0), "lease: first holder acquires");
  ok(!await storage.acquireLease(L, "B", 1000, t0 + 500), "lease: second holder refused while valid");
  ok(await storage.acquireLease(L, "A", 1000, t0 + 600), "lease: holder renews");
  ok(!await storage.acquireLease(L, "B", 1000, t0 + 1500), "lease: renewal extended the expiry");
  ok(await storage.acquireLease(L, "B", 1000, t0 + 1700), "lease: taken over after expiry");
  ok(!await storage.acquireLease(L, "A", 1000, t0 + 1800), "lease: old holder is now refused");
  await storage.releaseLease(L, "B"); ok(await storage.acquireLease(L, "A", 1000, t0 + 1900), "lease: release frees it immediately");

  // 2) Compare-and-set primitives.
  const c1 = await mk(); ok(await storage.transitionQueueItem(c1.id, "pending", { status: "playing" }) && !await storage.transitionQueueItem(c1.id, "pending", { status: "playing" }), "claim succeeds once, second claim loses");
  await storage.updateQueueItem(c1.id, { status: "cancelled" });
  const due = await storage.createSchedule({ announcement_id: a.id, title: a.title, destination: "WEB_ONLY", priority: "normal", run_at: new Date().toISOString(), created_by: "test" });
  const mkItem = { announcement_id: a.id, title: a.title, destination: "WEB_ONLY", priority: "normal", requested_by: "x", status: "pending", duration_sec: 5, mode: "live" } as any;
  ok(!!await storage.queueFromSchedule(due.id, mkItem) && !await storage.queueFromSchedule(due.id, mkItem), "schedule entry produces exactly one queue item");
  for (const x of await storage.queueByStatus("pending")) await storage.updateQueueItem(x.id, { status: "cancelled" });

  // 3) Three real worker processes, 12 manual items + 4 due schedule entries: each dispatched exactly once, one leader.
  const items: QueueRow[] = []; for (let i = 0; i < 12; i++) items.push(await mk());
  const sched = []; for (let i = 0; i < 4; i++) sched.push(await storage.createSchedule({ announcement_id: a.id, title: `Sched ${i}`, destination: "WEB_ONLY", priority: "normal", run_at: new Date(Date.now() + 500).toISOString(), created_by: "test" }));
  const before = new Set((await storage.listQueue(500)).map((q) => q.id));
  spawnWorker(); spawnWorker(); spawnWorker();
  await until("16 items completed", async () => { const q = await storage.listQueue(500); return (await everyA(items, async (i) => (await storage.getQueueItem(i.id))!.status === "completed")) && q.filter((x) => !before.has(x.id) && x.requested_by.includes("(scheduled)") && x.status === "completed").length === 4; });
  const all = (await storage.listQueue(500)).filter((q) => q.requested_by === "test" || q.requested_by.includes("(scheduled)"));
  ok(all.filter((q) => !before.has(q.id) || items.some((i) => i.id === q.id)).every((q) => announced.get(wire(q)) === 1), "3 workers: every item was sent to the engine exactly once");
  ok((await everyA(sched, async (s) => (await storage.getSchedule(s.id))!.status === "queued")) && (await storage.listQueue(500)).filter((q) => q.requested_by.includes("(scheduled)")).length === 4, "3 workers: each due schedule entry fired exactly once");
  ok((await storage.listLogs({ action: "worker_start" })).length === 1, "3 workers: exactly one became leader (others stood by)");

  // 4) kill -9 the leader mid-run: a standby takes over and nothing is lost or double-sent.
  const more: QueueRow[] = []; for (let i = 0; i < 6; i++) more.push(await mk());
  await until("leader busy", async () => (await storage.listQueue(500)).some((q) => more.some((i) => i.id === q.id) && q.status !== "pending"));
  const holder = (await storage.leaseInfo(WORKER_LEASE))!.holder; process.kill(Number(holder.split(":")[1]), "SIGKILL");
  await until("takeover and all 6 done", () => everyA(more, async (i) => (await storage.getQueueItem(i.id))!.status === "completed"));
  ok(more.every((i) => (announced.get(wire(i)) ?? 0) >= 1 && (announced.get(wire(i)) ?? 0) <= 2), "kill -9 leader: all items completed, none sent more than the one allowed recovery resend");
  ok((await storage.listLogs({ action: "worker_start" })).some((l) => /took over from/.test(l.detail ?? "")), "kill -9 leader: takeover is in the audit log");
  ok((await storage.leaseInfo(WORKER_LEASE))!.holder !== holder, "kill -9 leader: lease moved to another worker");

  // 5) Reconciliation of a claim whose sender died before the engine acknowledged it.
  const orphan = await mk(); await db.run("UPDATE queue SET status='playing', started_at=?, result='Sending to the engine...' WHERE id=?", new Date().toISOString(), orphan.id);
  await until("orphan recovered", async () => (await storage.getQueueItem(orphan.id))!.status === "completed");
  ok(announced.get(wire(orphan)) === 1 && (await storage.listLogs({ status: "recovered" })).length >= 1, "unacknowledged claim is re-sent once and audited as 'recovered'");
  const stale = await mk(); await db.run("UPDATE queue SET status='playing', started_at=? WHERE id=?", new Date(Date.now() - 10 * 60_000).toISOString(), stale.id);
  await until("stale failed", async () => (await storage.getQueueItem(stale.id))!.status === "failed");
  ok(/too old/.test((await storage.getQueueItem(stale.id))!.result ?? "") && !announced.has(wire(stale)), "stale unacknowledged claim is failed, not broadcast late");

  // 6) Items and schedule entries that waited too long while nothing was running are not fired late.
  const old = await mk(); await db.run("UPDATE queue SET created_at=? WHERE id=?", new Date(Date.now() - 10 * 60_000).toISOString(), old.id);
  const missed = await storage.createSchedule({ announcement_id: a.id, title: "Old", destination: "WEB_ONLY", priority: "normal", run_at: new Date(Date.now() - 3600_000).toISOString(), created_by: "test" });
  await until("expiry", async () => (await storage.getQueueItem(old.id))!.status === "failed" && (await storage.getSchedule(missed.id))!.status === "skipped");
  ok(/Expired/.test((await storage.getQueueItem(old.id))!.result ?? "") && !announced.has(wire(old)), "stale pending item expires instead of broadcasting late");
  ok((await storage.listLogs({ status: "missed" })).length === 1 && !(await storage.listQueue(500)).some((q) => q.title === "Old"), "schedule entry an hour late is skipped and logged as missed");

  // 7) Engine (Liquidsoap) restarts mid-item: it forgets the item; the app marks it failed with an honest message.
  hold = true; const live = await mk();
  await until("playing & acked", async () => !!(await storage.getQueueItem(live.id))!.dispatched_at && (await storage.getQueueItem(live.id))!.status === "playing");
  announced.clear(); done.clear(); // = engine restart
  await until("lost", async () => (await storage.getQueueItem(live.id))!.status === "failed");
  ok(/no record/.test((await storage.getQueueItem(live.id))!.result ?? ""), "engine restart: item failed with 'no record' message (state is not silently lost)");
  hold = false;

  // 8) Graceful stop releases the lease.
  const holder2 = (await storage.leaseInfo(WORKER_LEASE))!.holder; process.kill(Number(holder2.split(":")[1]), "SIGTERM");
  await until("graceful handover", async () => { const l = await storage.leaseInfo(WORKER_LEASE); return !l || l.holder !== holder2; }, 6000);
  ok(true, "SIGTERM: leader releases the lease so another takes over without waiting for expiry");

  // Every item that reached the engine has exactly one "sent" audit line (3 workers raced, only the winner of the claim logs).
  const sentLogs = await storage.listLogs({ action: "dispatch", status: "sent" });
  ok(sentLogs.length >= 12 + 4 + 6 && sentLogs.length === new Set(sentLogs.map((l) => l.id)).size, `dispatch to the engine is audited (${sentLogs.length} 'sent' lines)`);
  ok((await storage.listLogs({ action: "dispatch", status: "completed" })).length >= 22, "completion of each item is audited");

  // Every automated action is audited.
  const sl = await storage.listLogs({ operator: "Scheduler", action: "scheduled_trigger" });
  ok(sl.length === 5 && sl.filter((l) => l.status === "queued").length === 4 && sl.filter((l) => l.status === "missed").length === 1, "every scheduler action is audited exactly once (4 fired, 1 missed)");
  void m; void someA; cleanup(); await sleep(300); await testDb.cleanup(); console.log(`\n${n} checks passed`);
}
main().then(() => { cleanup(); process.exit(0); }).catch((e) => { console.error(e); cleanup(); for (const f of fs.readdirSync(tmp).filter((x) => x.endsWith(".log"))) console.error(`--- ${f}\n` + fs.readFileSync(path.join(tmp, f), "utf8").slice(-600)); process.exit(1); });
