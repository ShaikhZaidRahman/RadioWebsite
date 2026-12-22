import fs from "fs";
import path from "path";
import crypto from "crypto";
import type { Db } from "./db";
import { config } from "./config";
import { hashPassword } from "./crypto";
import { CHIMES, toneSequence, wavDurationSec } from "./wav";

export const DEMO_USERS = [
  { username: "admin", password: "admin123", displayName: "Admin Priya", role: "admin" },
  { username: "operator", password: "operator123", displayName: "Operator Arjun", role: "operator" },
  { username: "rj", password: "rj12345", displayName: "RJ Maya", role: "rj" },
] as const;

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

export async function seedDemoData(db: Db) {
  const ts = new Date().toISOString();
  for (const u of DEMO_USERS) {
    await db.run("INSERT INTO users (username, display_name, role, password_hash, can_force, created_at) VALUES (?,?,?,?,?,?)",
      u.username, u.displayName, u.role, hashPassword(u.password), u.role === "admin" ? 1 : 0, ts);
  }
  const samples: [string, string, string, string, "active" | "draft"][] = [
    ["Library closing early", "Central library closes at 6 PM today for maintenance.", "Campus notice", "a", "active"],
    ["Fest registration open", "Annual fest registrations are open at the student centre.", "Events", "b", "active"],
    ["Heavy rain advisory", "Heavy rain expected this afternoon. Use covered walkways.", "Safety", "c", "active"],
    ["Station ID", "Standard station identification jingle.", "Station ID", "d", "active"],
    ["Exam timetable reminder", "Reminder that the revised exam timetable is on the portal.", "Academic", "e", "draft"],
  ];
  for (const [title, description, category, chime, status] of samples) {
    const wav = toneSequence(CHIMES[chime]);
    const filename = `${crypto.randomUUID()}.wav`;
    fs.writeFileSync(path.join(config.audioDir, filename), wav);
    await db.run(`INSERT INTO announcements (title, description, category, filename, mime, size_bytes, duration_sec, status, source, created_by, created_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?)`, title, description, category, filename, "audio/wav", wav.length,
      wavDurationSec(wav), status, "sample", "System (demo seed)", ts);
  }
  const q = (annId: number, title: string, dest: string, pri: string, by: string, minAgo: number, status: string, result: string) =>
    db.run(`INSERT INTO queue (announcement_id, title, destination, priority, requested_by, created_at, status, result, duration_sec, mode, started_at, finished_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, annId, title, dest, pri, by, ago(minAgo), status, result, 6, "simulated", ago(minAgo), ago(minAgo));
  await q(1, "Library closing early", "BOTH", "normal", "Operator Arjun", 95, "completed", "Simulated playback finished. Nothing was broadcast.");
  await q(3, "Heavy rain advisory", "PA_ONLY", "priority", "Admin Priya", 40, "completed", "Simulated playback finished. Nothing was broadcast.");
  await q(2, "Fest registration open", "WEB_ONLY", "normal", "Operator Arjun", 12, "cancelled", "Cancelled by Operator Arjun before playback.");

  const tomorrow = new Date(Date.now() + 24 * 3600_000); tomorrow.setHours(9, 0, 0, 0);
  await db.run("INSERT INTO schedule (announcement_id, title, destination, priority, run_at, created_by, created_at, status) VALUES (?,?,?,?,?,?,?,?)",
    2, "Fest registration open", "BOTH", "normal", tomorrow.toISOString(), "Admin Priya", ts, "scheduled");

  const log = (m: number, op: string, action: string, title: string | null, dest: string | null, pri: string | null, status: string, detail: string) =>
    db.run("INSERT INTO activity_log (ts, operator, action, announcement_title, destination, priority, status, detail) VALUES (?,?,?,?,?,?,?,?)",
      ago(m), op, action, title, dest, pri, status, detail);
  await log(180, "Admin Priya", "login", null, null, null, "success", "Signed in");
  await log(175, "Admin Priya", "activate", "Station ID", null, null, "success", "Announcement activated");
  await log(96, "Operator Arjun", "login", null, null, null, "success", "Signed in");
  await log(95, "Operator Arjun", "trigger", "Library closing early", "BOTH", "normal", "queued", "Queued (simulated)");
  await log(41, "Admin Priya", "trigger", "Heavy rain advisory", "PA_ONLY", "priority", "queued", "Queued (simulated)");
  await log(13, "Operator Arjun", "trigger", "Fest registration open", "WEB_ONLY", "normal", "queued", "Queued (simulated)");
  await log(12, "Operator Arjun", "cancel", "Fest registration open", "WEB_ONLY", "normal", "cancelled", "Cancelled while pending");
  await log(5, "unknown", "login", null, null, null, "failed", "Bad credentials for 'guest'");
}
