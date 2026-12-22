// Application-side tests of the liquidsoap backend against a FAKE control service (no Liquidsoap needed).
// This proves the app's auth header, failure handling and status mapping. It does NOT prove any audio plays: use test:routing for that.
import fs from "fs"; import os from "os"; import path from "path"; import http from "http";
import { setupTestDb } from "./testdb";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-backend-"));
Object.assign(process.env, { DATA_DIR: tmp, SEED_DEMO_DATA: "true" });
let n = 0;
const ok = (c: unknown, m: string) => { if (!c) throw new Error("FAIL: " + m); n++; console.log("ok -", m); };

// Fake control service. `mode` is switched per test.
let mode: "ok" | "unknown" | "completed" | "badtoken" | "locked" = "ok";
let lastAnnounce: URL | null = null;
const connections: (string | undefined)[] = [];
const sockets = new Set<unknown>();
const srv = http.createServer((req, res) => {
  const u = new URL(req.url!, "http://x");
  connections.push(req.headers.connection); sockets.add(req.socket);
  if (mode === "locked") { res.statusCode = 429; return res.end("too many failed attempts"); }
  if (mode === "badtoken" || req.headers["x-cr-token"] !== "secret") { res.statusCode = 401; return res.end("unauthorized"); }
  if (u.pathname === "/announce") { lastAnnounce = u; return res.end("queued"); }
  res.end(mode === "completed" ? "completed completed" : mode === "unknown" ? "unknown unknown" : "playing queued");
});

async function main() {
  const testDb = await setupTestDb(tmp);
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const port = (srv.address() as any).port;
  Object.assign(process.env, { ANNOUNCEMENT_BACKEND: "liquidsoap", LIQUIDSOAP_CONTROL_URL: `http://127.0.0.1:${port}`, LIQUIDSOAP_CONTROL_TOKEN: "secret" });
  const m = await import("../src/lib/adapters/announcement");

  // Selection rules: simulated is the default; half-configured live falls back to simulated and says why.
  ok(m.chooseBackend("simulated", "http://x", "t").simulated, "default backend is simulated");
  ok(m.chooseBackend("", "", "").simulated, "no configuration is simulated");
  const half = m.chooseBackend("liquidsoap", "http://x", "");
  ok(half.simulated && /not both set/.test(half.note ?? ""), "liquidsoap without URL/token falls back to SIMULATED with a note");
  ok(!m.chooseBackend("liquidsoap", "http://x", "t").simulated, "fully configured liquidsoap is live");
  ok(!m.backend.simulated && m.backend.name === "liquidsoap", "env-configured backend is live");

  const storage = (await import("../src/lib/adapters/storage")).storage;
  const a = (await storage.listAnnouncements(false)).find((x: any) => x.status === "active")!;
  const mk = (priority: any, destination: any) => storage.createQueueItem({ announcement_id: a.id, title: a.title, destination, priority, requested_by: "t", status: "pending", duration_sec: 5, mode: "live" } as any);

  // 3) Dispatch sends the token and maps priority/destination.
  let item = await mk("priority", "PA_ONLY");
  let r = await m.backend.dispatch(item, a);
  ok(r.accepted && lastAnnounce!.searchParams.get("priority") === "forced" && lastAnnounce!.searchParams.get("dest") === "PA_ONLY", "dispatch authenticates and maps priority to forced");
  item = await mk("normal", "BOTH");
  await m.backend.dispatch(item, a);
  ok(lastAnnounce!.searchParams.get("priority") === "normal", "normal priority maps to normal");

  // 4) Status mapping.
  mode = "ok"; ok((await m.backend.poll!(item)).state === "waiting", "queued/playing is waiting");
  mode = "completed"; ok((await m.backend.poll!(item)).state === "done", "completed on all wanted outputs is done");
  mode = "unknown"; let p = await m.backend.poll!(item);
  ok(p.state === "lost" && /no record/.test((p as any).message), "unknown to Liquidsoap (restart) is lost with a clear message");

  // 4b) Every control call asks for its own connection (Liquidsoap closes the socket after a reply without saying so).
  ok(connections.length >= 5 && connections.every((c) => c === "close"), "every control call sends 'connection: close'");
  ok(sockets.size === connections.length, "no control connection is reused");

  // 5) Wrong token.
  mode = "badtoken"; r = await m.backend.dispatch(item, a);
  ok(!r.accepted && /rejected the token/.test(r.message), "wrong token gives a clear failure");

  // 5b) Control service locked after repeated failures (HTTP 429): clear failure, nothing treated as sent.
  mode = "locked"; r = await m.backend.dispatch(item, a);
  ok(!r.accepted && /locked after too many failed attempts/.test(r.message) && /Not broadcast/.test(r.message), "HTTP 429 (lock) gives a clear failure and is not accepted");

  // 6) Whole queue path: unreachable at dispatch => item failed + audit log.
  srv.close(); await new Promise((r) => setTimeout(r, 100));
  for (const x of await storage.queueByStatus("pending")) await storage.updateQueueItem(x.id, { status: "cancelled" });
  const q = await mk("normal", "WEB_ONLY");
  await m.advanceQueue();
  const after = (await storage.getQueueItem(q.id))!;
  ok(after.status === "failed" && /unreachable/.test(after.result ?? "") && /Not broadcast/.test(after.result ?? ""), "unreachable backend marks the item failed with a clear message");
  ok((await m.backend.probe!()).reachable === false, "probe reports unreachable");

  // 7) Playing item + outage: tolerated within the grace period, failed after it.
  const g = await mk("normal", "WEB_ONLY");
  await storage.updateQueueItem(g.id, { status: "playing", started_at: new Date().toISOString(), dispatched_at: new Date().toISOString() }); // acknowledged by the engine
  await m.advanceQueue();
  ok((await storage.getQueueItem(g.id))!.status === "playing", "short outage does not fail a playing item");
  const realNow = Date.now; Date.now = () => realNow() + m.UNREACHABLE_GRACE_MS + 1000;
  try { await m.advanceQueue(); } finally { Date.now = realNow; }
  const lost = (await storage.getQueueItem(g.id))!;
  ok(lost.status === "failed" && /Lost contact/.test(lost.result ?? ""), "outage past the grace period fails the playing item with a clear message");
  await testDb.cleanup();
  console.log(`\n${n} checks passed`);
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
