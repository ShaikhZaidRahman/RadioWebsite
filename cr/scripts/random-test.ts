// Random announcements: one test per safeguard (plan 6.3 phase 3), on SQLite or PostgreSQL (CR_TEST_DB). Run: npm run test:random / test:random:pg
// The engine is driven directly with a fixed clock, a fixed random source and a fake live-RJ answer. Nothing here touches AzuraCast or Liquidsoap.
// scripts/session15-tools/run-random-mutations.sh switches ONE safeguard off at a time (tags `SAFEGUARD:` in src/lib/random.ts) and expects this file to fail.
import fs from "fs"; import os from "os"; import path from "path";
import { setupTestDb } from "./testdb";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-random-"));
process.env.DATA_DIR = tmp; process.env.SEED_DEMO_DATA = "false";
let n = 0;
const ok = (c: unknown, m: string) => { if (!c) throw new Error("FAIL: " + m); n++; console.log("ok -", m); };

async function main() {
  const testDb = await setupTestDb(tmp);
  const { storage } = await import("../src/lib/adapters/storage");
  const R = await import("../src/lib/random");
  const { workerTick } = await import("../src/lib/worker");
  const BASE = Date.UTC(2026, 11, 9, 10, 0, 0); // Wed 09 Dec 2026 10:00 UTC
  const min = (m: number) => m * 60_000;
  const never = async () => "not_live" as const;
  const mk = async (title: string, category: string, opts: { status?: "active" | "draft" | "archived"; tick?: boolean } = {}) => {
    const a = await storage.createAnnouncement({ title, description: "", category, filename: "x.wav", mime: "audio/wav", size_bytes: 1, duration_sec: 5, status: opts.status ?? "active", source: "upload", created_by: "test" });
    if (opts.tick !== false) await storage.setAnnouncementRandom(a.id, true);
    return a;
  };
  let mark = 0; // queue items up to this id belong to earlier checks
  const queue = async () => (await storage.listQueue(500)).filter((q) => q.id > mark);
  const logs = (action: string) => storage.listLogs({ action, limit: 500 });
  const finishAll = async () => { for (const s of ["pending", "playing"] as const) for (const q of await storage.queueByStatus(s)) await storage.updateQueueItem(q.id, { status: "completed" }); };
  /** Makes the slot due and fully allowed unless the test says otherwise. */
  const arm = async (patch: Record<string, unknown> = {}) => storage.updateRandomSettings({ enabled: true, paused: false, timezone: "UTC", allowed_from: "09:00", allowed_to: "21:00",
    min_gap_minutes: 30, max_gap_minutes: 60, allow_during_live_dj: false, next_due_at: 1, last_trigger_at: 0, last_announcement_id: null, last_skip_reason: null, ...patch }, "test");
  const ev = (o: Partial<{ now: number; rand: () => number; liveDj: () => Promise<"live" | "not_live" | "unknown"> }> = {}) => R.evaluateRandom({ now: BASE, rand: () => 0, liveDj: never, ...o });
  const reset = async () => { await finishAll(); mark = Math.max(0, ...(await storage.listQueue(500)).map((q) => q.id)); await arm({ enabled: false }); };

  // ---- defaults: the feature is OFF and nothing is eligible ----
  const clipA = await mk("Station ID A", "Station ID", { tick: false });
  let s = await storage.getRandomSettings();
  ok(!s.enabled && !s.paused && !s.allow_during_live_dj && s.next_due_at === 0 && s.last_trigger_at === 0, "fresh database: random announcements are DISABLED, not paused, live shows not allowed, nothing scheduled");
  ok(s.timezone === "Asia/Kolkata", "fresh database: the random-announcement time zone defaults to Asia/Kolkata (not UTC)");
  { // migration 009 on an upgraded database: only an untouched row changes; a row an administrator saved is left alone
    const { getDb } = await import("../src/lib/db");
    const d = await getDb();
    const mig = fs.readFileSync(path.join(process.cwd(), "migrations", d.dialect, "009_random_default_timezone.sql"), "utf8");
    const tzNow = async () => (await storage.getRandomSettings()).timezone;
    await d.run("UPDATE random_settings SET timezone = 'UTC', updated_by = '' WHERE id = 1"); await d.exec(mig);
    ok((await tzNow()) === "Asia/Kolkata", "migration 009: an untouched UTC row (disabled, never saved) becomes Asia/Kolkata");
    await d.run("UPDATE random_settings SET timezone = 'UTC', updated_by = 'admin' WHERE id = 1"); await d.exec(mig);
    ok((await tzNow()) === "UTC", "migration 009: a UTC row an administrator saved is NOT changed");
    await d.run("UPDATE random_settings SET timezone = 'UTC', updated_by = '', enabled = 1 WHERE id = 1"); await d.exec(mig);
    ok((await tzNow()) === "UTC", "migration 009: an enabled row is NOT changed");
    await d.run("UPDATE random_settings SET timezone = 'Asia/Kolkata', updated_by = '', enabled = 0 WHERE id = 1");
    s = await storage.getRandomSettings();
  }
  ok((await storage.listRandomCategories()).every((c) => !c.enabled) && clipA.random_enabled === 0, "fresh database: every category disabled and a new clip is not ticked for random play");
  await storage.setRandomCategory("Station ID", true, "PA_ONLY"); await storage.setAnnouncementRandom(clipA.id, true);
  ok((await ev()).result === "disabled" && (await queue()).length === 0 && (await logs("random_trigger")).length === 0, "disabled: even with a due slot, an enabled category and a ticked clip, nothing is triggered and nothing is logged");

  // ---- pause switch ----
  await arm({ paused: true });
  ok((await ev()).result === "paused" && (await queue()).length === 0, "SAFEGUARD pause: a paused feature triggers nothing even when due and allowed");
  await arm({ paused: false });
  ok((await ev()).result === "triggered", "(control) the same state unpaused does trigger");
  await reset();

  // ---- allowed hours ----
  await arm();
  let r = await ev({ now: Date.UTC(2026, 11, 9, 3, 0) });
  ok(r.result === "blocked" && /allowed hours/.test((r as any).reason) && (await queue()).length === 0, "SAFEGUARD hours: 03:00 UTC is outside 09:00-21:00, nothing triggered");
  await ev({ now: Date.UTC(2026, 11, 9, 3, 1) }); await ev({ now: Date.UTC(2026, 11, 9, 3, 2) });
  ok((await logs("random_skip")).length === 1, "a held-back slot is audited once, not on every worker tick");
  ok((await ev({ now: Date.UTC(2026, 11, 9, 21, 0) })).result === "blocked", "hours: the end time itself (21:00) is outside the window");
  ok((await ev({ now: Date.UTC(2026, 11, 9, 9, 0), rand: () => 0 })).result === "triggered", "hours: the start time (09:00) is inside the window");
  await reset(); await arm({ allowed_from: "22:00", allowed_to: "06:00" });
  ok((await ev({ now: Date.UTC(2026, 11, 9, 12, 0) })).result === "blocked", "hours (overnight window 22:00-06:00): midday is outside");
  ok((await ev({ now: Date.UTC(2026, 11, 9, 23, 30) })).result === "triggered", "hours (overnight): 23:30 is inside");
  await reset(); await arm({ allowed_from: "22:00", allowed_to: "06:00" });
  ok((await ev({ now: Date.UTC(2026, 11, 9, 3, 0) })).result === "triggered", "hours (overnight): 03:00 is inside");
  await reset(); await arm({ timezone: "Asia/Kolkata" });
  ok((await ev({ now: Date.UTC(2026, 11, 9, 16, 0) })).result === "blocked", "hours use the configured time zone: 16:00 UTC is 21:30 in Asia/Kolkata, outside 09:00-21:00 (it would be inside in UTC)");
  ok((await ev({ now: Date.UTC(2026, 11, 9, 4, 0) })).result === "triggered", "hours use the configured time zone: 04:00 UTC is 09:30 in Asia/Kolkata, inside");
  await reset();

  // ---- minimum gap ----
  await arm({ last_trigger_at: BASE - min(5), min_gap_minutes: 30, max_gap_minutes: 60 });
  r = await ev();
  ok(r.result === "blocked" && /minimum gap/.test((r as any).reason) && (await queue()).length === 0, "SAFEGUARD min gap: 5 minutes after the last automatic trigger with a 30 minute minimum, nothing triggered (even though the slot is due)");
  ok((await ev({ now: BASE + min(26) })).result === "triggered", "min gap: 31 minutes after the last trigger it is allowed");
  s = await storage.getRandomSettings();
  ok(s.next_due_at >= BASE + min(26) + min(30) && s.next_due_at <= BASE + min(26) + min(60), "the next slot is set between the minimum and the longest gap after a trigger");
  await finishAll(); await arm({ min_gap_minutes: 10, max_gap_minutes: 10 }); await ev({ now: BASE, rand: () => 0.9 });
  ok((await storage.getRandomSettings()).next_due_at === BASE + min(10), "with equal minimum and longest gap the next slot is exactly that gap away");
  await reset();

  // ---- no immediate repeat ----
  const clipB = await mk("Station ID B", "Station ID");
  await arm({ last_announcement_id: clipA.id });
  ok((await ev({ rand: () => 0 })).result === "triggered" && (await queue())[0].announcement_id === clipB.id, "SAFEGUARD no repeat: the clip played last is skipped even when the random draw would pick it (draw 0)");
  await reset(); await arm({ last_announcement_id: clipA.id });
  ok((await ev({ rand: () => 0.999 })).result === "triggered" && (await queue())[0].announcement_id === clipB.id, "no repeat: ... and with draw 0.999");
  await reset(); await arm({ last_announcement_id: null });
  let prev: number | null = null, rep = 0, seq = 0;
  const draws = [0, 0.99, 0.5, 0.2, 0.7, 0.1, 0.9, 0.4];
  for (let i = 0; i < 24; i++) {
    await finishAll(); await storage.updateRandomSettings({ next_due_at: 1, last_trigger_at: 0 }, "test");
    const o = await ev({ now: BASE + i * min(1), rand: () => draws[i % draws.length] });
    if (o.result !== "triggered") continue;
    seq++; if (prev === o.announcementId) rep++; prev = o.announcementId;
  }
  ok(seq === 24 && rep === 0, "no repeat: 24 consecutive triggers with two eligible clips never played the same clip twice in a row");
  await reset(); await storage.setAnnouncementRandom(clipB.id, false); await arm({ last_announcement_id: clipA.id });
  r = await ev();
  ok(r.result === "blocked" && /no immediate repeat/.test((r as any).reason) && (await queue()).length === 0, "no repeat: with only the last-played clip eligible nothing is triggered");
  await storage.setAnnouncementRandom(clipB.id, true); await reset();

  // ---- live RJ ----
  await arm();
  r = await ev({ liveDj: async () => "live" });
  ok(r.result === "blocked" && /live RJ is on air/.test((r as any).reason) && (await queue()).length === 0, "SAFEGUARD live RJ: a live RJ on air blocks the trigger (the station's live-DJ flag)");
  r = await ev({ liveDj: async () => "unknown" });
  ok(r.result === "blocked" && /failing closed/.test((r as any).reason) && (await queue()).length === 0, "SAFEGUARD live RJ unknown: when the station status cannot be read the trigger is blocked (fail closed)");
  await storage.updateRandomSettings({ allow_during_live_dj: true }, "test");
  r = await ev({ liveDj: async () => { throw new Error("must not be consulted when live shows are allowed"); } });
  ok(r.result === "triggered", "live RJ: when an administrator allows live shows the trigger goes ahead and the station is not even asked");
  ok(/live RJ check off/.test((await logs("random_trigger"))[0].detail ?? ""), "live RJ: the audit line says the live-RJ check was switched off");
  await reset();
  ok(await R.defaultLiveDj() === "not_live", "default live-RJ source: with no AzuraCast configured and the simulated backend it reports not live (dry runs are possible)");

  // ---- queue busy ----
  await arm(); const pend = await storage.createQueueItem({ announcement_id: clipA.id, title: "manual", destination: "WEB_ONLY", priority: "normal", requested_by: "x", status: "pending", duration_sec: 5, mode: "simulated" });
  r = await ev();
  ok(r.result === "blocked" && /queue is not empty/.test((r as any).reason), "SAFEGUARD queue: nothing is added while another announcement is pending or playing");
  await storage.updateQueueItem(pend.id, { status: "completed" });
  ok((await ev()).result === "triggered", "queue: with the queue empty it goes ahead");
  await reset();

  // ---- destination per category, eligibility ----
  await storage.setRandomCategory("Station ID", false, "WEB_ONLY");
  await arm(); r = await ev();
  ok(r.result === "blocked" && /no eligible clip/.test((r as any).reason), "category disabled: its clips are never chosen");
  await storage.setRandomCategory("Station ID", true, "PA_ONLY"); await reset(); await arm();
  ok((await ev() as any).destination === "PA_ONLY" && (await queue())[0].destination === "PA_ONLY", "SAFEGUARD destination: a category restricted to PA only is queued for PA only");
  await reset(); await storage.setRandomCategory("Station ID", true, "WEB_ONLY"); await arm(); await ev();
  ok((await queue())[0].destination === "WEB_ONLY", "destination: the same category restricted to web only is queued for web only (the restriction follows the setting)");
  await reset();
  const ev1 = await mk("Event clip", "Events"); await storage.setRandomCategory("Events", true, "BOTH");
  await storage.setAnnouncementRandom(clipA.id, false); await storage.setAnnouncementRandom(clipB.id, false);
  await arm(); await ev();
  ok((await queue())[0].announcement_id === ev1.id && (await queue())[0].destination === "BOTH", "destination: a second category with PA + web radio is queued for both");
  await reset();
  const draft = await mk("Draft clip", "Events", { status: "draft" }), arch = await mk("Archived clip", "Events", { status: "archived" }), unticked = await mk("Unticked", "Events", { tick: false });
  await storage.setAnnouncementRandom(ev1.id, false); await arm(); r = await ev();
  ok(r.result === "blocked" && (await queue()).length === 0 && draft.id > 0 && arch.id > 0 && unticked.id > 0, "draft, archived and unticked clips are never chosen");
  await storage.setAnnouncementRandom(ev1.id, true); await storage.setAnnouncementRandom(clipA.id, true); await storage.setAnnouncementRandom(clipB.id, true);
  await storage.updateAnnouncement(ev1.id, { status: "archived" });
  await reset(); await arm();
  ok((await ev()).result === "triggered" && (await queue())[0].announcement_id !== ev1.id, "a clip archived after being ticked drops out at once");
  await storage.updateAnnouncement(ev1.id, { status: "active" }); await reset();

  // ---- audit line + never forced ----
  const before = (await logs("random_trigger")).length, qBefore = (await queue()).length;
  for (let i = 0; i < 3; i++) { await finishAll(); await arm(); await ev({ now: BASE + i * min(120), rand: () => i / 3 }); }
  const trig = (await logs("random_trigger")), qAll = await queue();
  ok(trig.length - before === 3 && qAll.length - qBefore === 3, "SAFEGUARD audit: every automatic trigger writes exactly one random_trigger line (3 triggers, 3 lines, 3 queue items)");
  const last = trig[0], lastQ = qAll[0];
  ok(last.operator === "Random" && last.announcement_title === lastQ.title && last.destination === lastQ.destination && /Automatic trigger #\d+/.test(last.detail ?? "") && /never forced/.test(last.detail ?? "") && /category/.test(last.detail ?? ""), "the audit line names the clip, category, destination and says it was automatic and never forced");
  ok(qAll.slice(0, 3).every((q) => q.priority === "normal" && /automatic/.test(q.requested_by)), "automatic triggers are always normal priority (never forced) and marked automatic");
  await reset();

  // ---- arming, claim race, pause race ----
  await storage.updateRandomSettings({ enabled: true, next_due_at: 0 }, "test");
  r = await ev(); s = await storage.getRandomSettings();
  ok(r.result === "armed" && s.next_due_at > BASE && (await queue()).length === 0, "an enabled feature with no timer is armed for a later time instead of firing at once");
  ok((await ev({ now: s.next_due_at - 1 })).result === "not_due" && (await ev({ now: s.next_due_at })).result === "triggered", "not due one millisecond before the slot, triggers at the slot");
  await reset(); await arm();
  const item = { announcement_id: clipA.id, title: "x", destination: "WEB_ONLY" as const, priority: "normal" as const, requested_by: "r", status: "pending" as const, duration_sec: 5, mode: "simulated" as const };
  const aud = (q: { id: number }) => ({ action: "random_trigger", detail: `race ${q.id}` });
  const first = await storage.queueFromRandom(1, { nextDue: BASE + 1, nowMs: BASE, announcementId: clipA.id }, item, aud);
  const second = await storage.queueFromRandom(1, { nextDue: BASE + 2, nowMs: BASE, announcementId: clipA.id }, item, aud);
  ok(first && !second, "two processes claiming the same slot: exactly one wins (compare-and-set)");
  await storage.updateRandomSettings({ paused: true, next_due_at: 5 }, "test");
  ok(!(await storage.queueFromRandom(5, { nextDue: BASE, nowMs: BASE, announcementId: clipA.id }, item, aud)), "pausing between the check and the claim still stops the trigger (the claim only succeeds while enabled and not paused)");
  await storage.updateRandomSettings({ paused: false, enabled: false, next_due_at: 5 }, "test");
  ok(!(await storage.queueFromRandom(5, { nextDue: BASE, nowMs: BASE, announcementId: clipA.id }, item, aud)), "disabling between the check and the claim still stops the trigger");
  await reset();
  const raceQ = (await queue()).length;
  await arm(); const both = await Promise.all([ev(), ev()]);
  ok((await queue()).length - raceQ === 1 && both.filter((o) => o.result === "triggered").length === 1, "two evaluations at the same moment produce exactly one queue item");
  await reset();

  // ---- validation ----
  const good = { enabled: true, timezone: "Asia/Kolkata", allowed_from: "09:00", allowed_to: "21:00", min_gap_minutes: 30, max_gap_minutes: 60, allow_during_live_dj: false };
  const bad = (patch: Record<string, unknown>) => { try { R.validateRandomSettings({ ...good, ...patch }); return false; } catch (e) { return (e as { status?: number }).status === 400; } };
  ok(R.validateRandomSettings(good).timezone === "Asia/Kolkata", "validation: a good settings object is accepted");
  ok(bad({ timezone: "Mars/Phobos" }) && bad({ timezone: "" }) && bad({ allowed_from: "9:00" }) && bad({ allowed_to: "24:00" }) && bad({ allowed_from: "10:00", allowed_to: "10:00" }), "validation: bad time zone, bad times and equal start/end are refused");
  ok(bad({ allowed_from: { toString: 1 } }) && bad({ allowed_to: { toString: 1 } }) && bad({ allowed_from: 900 }) && bad({ allowed_to: null }) && bad({ timezone: { toString: 1 } }), "validation: objects, numbers and null as times or time zone are a 400, never a thrown error (found by the fuzz test)");
  ok(bad({ min_gap_minutes: 0 }) && bad({ min_gap_minutes: 1.5 }) && bad({ max_gap_minutes: 1441 }) && bad({ min_gap_minutes: 60, max_gap_minutes: 30 }) && bad({ enabled: "yes" }) && bad({ allow_during_live_dj: 1 }), "validation: bad gaps and non-boolean switches are refused");

  // ---- worker integration (real clock, real random): the worker leader runs the engine ----
  await finishAll();
  const nowD = Date.now(), hh = (ms: number) => new Date(ms).toISOString().slice(11, 16);
  await arm({ allowed_from: hh(nowD - min(60)), allowed_to: hh(nowD + min(60)), next_due_at: 1 });
  const tb = (await logs("random_trigger")).length;
  ok(await workerTick(`test-worker-${process.pid}`), "worker: the test worker took the lease");
  ok((await logs("random_trigger")).length === tb + 1 && (await queue())[0].requested_by.includes("automatic"), "worker: one worker pass runs the random engine and queues one automatic item");
  await storage.releaseLease("queue-worker", `test-worker-${process.pid}`);

  await testDb.cleanup();
  console.log(`\nall ${n} random announcement checks passed (${testDb.kind})`);
}
main().then(() => process.exit(0)).catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
