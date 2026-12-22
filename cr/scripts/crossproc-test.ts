// Cross-process tests of the database-backed rate limiter, login lockout counters and concurrent first-start migration/seed.
// Real OS processes share one database (SQLite file or Postgres via CR_TEST_DB). Run: npm run test:crossproc / test:crossproc:pg
import fs from "fs"; import os from "os"; import path from "path";
import { spawn } from "child_process";
import { setupTestDb } from "./testdb";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-xproc-"));
process.env.DATA_DIR = tmp; process.env.SEED_DEMO_DATA = "true";
let n = 0;
const ok = (c: unknown, m: string) => { if (!c) throw new Error("FAIL: " + m); n++; console.log("ok -", m); };

function child(mode: string, startAt: number, count: number, arg: string): Promise<{ allowed: number; last: number }> {
  return new Promise((resolve, reject) => {
    const c = spawn(path.resolve("node_modules/.bin/tsx"), ["scripts/crossproc-child.ts", mode, String(startAt), String(count), arg], { env: process.env, stdio: ["ignore", "pipe", "inherit"] });
    let out = ""; c.stdout.on("data", (d) => (out += d));
    c.on("exit", (code) => { if (code !== 0) return reject(new Error(`child exited ${code}`)); try { resolve(JSON.parse(out.trim().split("\n").pop()!)); } catch { reject(new Error("bad child output: " + out)); } });
  });
}

async function main() {
  const testDb = await setupTestDb(tmp);
  const P = 6;
  // 1) Rate limit: 6 processes x 5 concurrent attempts = 30 attempts on one bucket, limit 10/min -> exactly 10 allowed in total.
  let start = Date.now() + 6000;
  const r = await Promise.all(Array.from({ length: P }, () => child("rate", start, 5, "xproc:shared")));
  const total = r.reduce((a, x) => a + x.allowed, 0);
  ok(total === 10, `rate limit holds across ${P} processes (allowed ${total} of 30, limit 10)`);
  ok(r.filter((x) => x.allowed > 0).length > 1, "the allowed hits were spread over several processes (the race was real)");
  // 2) A different bucket is independent.
  const other = await child("rate", Date.now(), 3, "xproc:other");
  ok(other.allowed === 3, "separate buckets do not interfere");

  // 3) Login failure counters: 6 processes x 4 failures on one account = 24 recorded, none lost to a race.
  start = Date.now() + 3000;
  const l = await Promise.all(Array.from({ length: P }, () => child("login", start, 4, "user:victim")));
  ok(Math.max(...l.map((x) => x.last)) === 24, "no lost updates: 24 concurrent failures from 6 processes are all counted");

  // 4) Policy: lock after 5, backoff doubles, cap, success clears, quiet period forgives.
  const { storage } = await import("../src/lib/adapters/storage");
  const pol = { threshold: 5, baseMs: 30_000, maxMs: 15 * 60_000, resetAfterMs: 24 * 3600_000 };
  const t0 = 10_000_000; let s = "";
  for (let i = 1; i <= 4; i++) { const x = await storage.recordLoginFailure("a", t0 + i, pol); ok(x.locked_until === 0, `failure ${i} of 4: not locked yet`); s = String(i); }
  let x = await storage.recordLoginFailure("a", t0 + 10, pol);
  ok(x.failures === 5 && x.locked_until === t0 + 10 + 30_000, "5th failure locks for 30 s");
  ok((await storage.loginLock("a", t0 + 20)).locked_until === x.locked_until, "loginLock reports the active lock");
  ok((await storage.loginLock("a", x.locked_until + 1)).locked_until === 0, "lock expires by itself");
  x = await storage.recordLoginFailure("a", t0 + 100_000, pol);
  ok(x.locked_until === t0 + 100_000 + 60_000, "6th failure doubles the lock to 60 s");
  for (let i = 0; i < 12; i++) x = await storage.recordLoginFailure("a", t0 + 200_000 + i, pol);
  ok(x.locked_until - (t0 + 200_011) === 15 * 60_000, "lock duration is capped at 15 minutes");
  await storage.clearLoginFailures("a");
  ok((await storage.loginLock("a", t0 + 300_000)).failures === 0, "successful sign-in clears the counter");
  await storage.recordLoginFailure("b", t0, pol);
  x = await storage.recordLoginFailure("b", t0 + 25 * 3600_000, pol);
  ok(x.failures === 1, "old failures are forgiven after a quiet period");
  void s;

  // 5) Six processes migrated and seeded the same empty database at the same moment: exactly one set of demo users.
  ok((await storage.countUsers()) === 3, "concurrent first start: migrations and demo seed ran once (3 users, no duplicates)");
  await testDb.cleanup();
  console.log(`\n${n} checks passed`);
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
