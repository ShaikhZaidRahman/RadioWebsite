// Exercises the server-side logic (no Next.js needed). Run: npm run test:smoke
import fs from "fs";
import os from "os";
import path from "path";
import { setupTestDb } from "./testdb";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-smoke-"));
process.env.DATA_DIR = tmp;

async function main() {
  const testDb = await setupTestDb(tmp);
  const { storage } = await import("../src/lib/adapters/storage");
  const { triggerAnnouncement, cancelQueueItem, advanceQueue } = await import("../src/lib/adapters/announcement");
  const { azuracast } = await import("../src/lib/adapters/azuracast");
  const { tts } = await import("../src/lib/adapters/tts");
  const { validateAudioUpload } = await import("../src/lib/adapters/upload");
  const { verifyPassword, signToken, verifyToken } = await import("../src/lib/crypto");
  const { can } = await import("../src/lib/permissions");
  const { rateLimit } = await import("../src/lib/rateLimit");
  const { toneSequence, wavDurationSec } = await import("../src/lib/wav");
  let n = 0;
  const ok = (c: unknown, m: string) => { if (!c) throw new Error("FAIL: " + m); n++; console.log("ok -", m); };

  const admin = (await storage.findUserByUsername("admin"))!;
  ok(admin && verifyPassword("admin123", admin.password_hash) && !verifyPassword("nope", admin.password_hash), "seeded admin + password check");
  const t = signToken({ uid: 1 }, "s");
  ok(verifyToken(t, "s") && !verifyToken(t, "other") && !verifyToken(t + "x", "s"), "session token sign/verify/tamper");
  ok(can("operator", "announcement:trigger") && !can("rj", "announcement:trigger") && !can("operator", "library:manage"), "role permissions");

  const lib = await storage.listAnnouncements(false);
  ok(lib.length === 5 && lib.some((a) => a.status === "draft"), "5 sample announcements incl. a draft");
  ok(fs.existsSync(storage.audioPath(lib[0].filename)!), "sample audio files exist");

  const user = { id: 2, username: "operator", displayName: "Operator Arjun", role: "operator" as const, canForce: false };
  const active = lib.filter((a) => a.status === "active");
  let threw = false;
  try { await triggerAnnouncement({ announcementId: lib.find((a) => a.status === "draft")!.id, destination: "BOTH", priority: "normal", user }); } catch { threw = true; }
  ok(threw, "draft announcements cannot be triggered");

  const q1 = await triggerAnnouncement({ announcementId: active[0].id, destination: "PA_ONLY", priority: "normal", user });
  const q2 = await triggerAnnouncement({ announcementId: active[1].id, destination: "WEB_ONLY", priority: "priority", user });
  await advanceQueue();
  ok((await storage.getQueueItem(q2.id))!.status === "playing" && (await storage.getQueueItem(q1.id))!.status === "pending", "priority item goes first (app-level ordering)");
  await cancelQueueItem(q1.id, user);
  ok((await storage.getQueueItem(q1.id))!.status === "cancelled", "pending item cancelled");
  threw = false; try { await cancelQueueItem(q2.id, user); } catch { threw = true; }
  ok(threw, "playing item cannot be cancelled");
  await storage.updateQueueItem(q2.id, { started_at: new Date(Date.now() - 60_000).toISOString() });
  await advanceQueue();
  ok((await storage.getQueueItem(q2.id))!.status === "completed" && /Nothing was broadcast/.test((await storage.getQueueItem(q2.id))!.result ?? ""), "simulated playback completes and says nothing was broadcast");
  ok((await storage.getQueueItem(q2.id))!.destination === "WEB_ONLY", "destination stored with queue item");

  await storage.createSchedule({ announcement_id: active[2].id, title: active[2].title, destination: "BOTH", priority: "normal", run_at: new Date(Date.now() - 1000).toISOString(), created_by: "Admin Priya" });
  await advanceQueue();
  ok((await storage.listQueue(50)).some((q) => q.requested_by.includes("(scheduled)")), "due schedule entry is queued");

  ok((await storage.listLogs({ action: "trigger" })).length >= 3 && (await storage.listLogs({ operator: "Operator Arjun", status: "cancelled" })).length >= 1, "audit log filtering");
  ok((await storage.listLogs({ from: "2000-01-01T00:00:00Z", to: "2000-01-02T00:00:00Z" })).length === 0, "date range filter");

  const snap = await azuracast.getSnapshot();
  ok(snap.mode === "demo" && snap.reason && snap.nowPlaying, "demo snapshot when AzuraCast unconfigured");

  const r = await tts.synthesize("Hello campus", "demo-tone");
  ok(r.simulated && r.durationSec! > 0.5 && tts.status().available, "demo TTS produces WAV");

  const wav = toneSequence([{ freq: 440, ms: 500 }]);
  ok(Math.abs(wavDurationSec(wav)! - 0.5) < 0.01, "WAV duration parsing");
  ok(validateAudioUpload("a.wav", wav).mime === "audio/wav", "valid wav accepted");
  let bad = 0;
  for (const [name, buf] of [["a.exe", wav], ["a.wav", Buffer.from("not audio at all, really")], ["a.mp3", wav], ["a.wav", Buffer.alloc(0)]] as const) {
    try { validateAudioUpload(name, buf as Buffer); } catch { bad++; }
  }
  ok(bad === 4, "invalid uploads rejected (ext, signature, mismatch, empty)");

  let allowed = 0; for (let i = 0; i < 15; i++) if (await rateLimit("k", 10, 60000)) allowed++;
  ok(allowed === 10, "rate limiter caps at 10/min");
  console.log(`\n${n} checks passed`);
  await testDb.cleanup();
}
main().catch((e) => { console.error(e); process.exit(1); });
