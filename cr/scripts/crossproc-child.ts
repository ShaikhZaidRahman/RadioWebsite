// Child process for scripts/crossproc-test.ts. Waits for a shared start time, then hammers the shared database.
import { storage } from "../src/lib/adapters/storage";
import { closeDb } from "../src/lib/db";

const [mode, startAt, count, arg] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4]), process.argv[5]];
const POLICY = { threshold: 5, baseMs: 30_000, maxMs: 15 * 60_000, resetAfterMs: 24 * 3600_000 };
async function main() {
  await storage.countUsers(); // first use: every child migrates/seeds at the same time (advisory lock / BEGIN IMMEDIATE must serialize it)
  while (Date.now() < startAt) await new Promise((r) => setTimeout(r, 2));
  let allowed = 0, last = 0;
  if (mode === "rate") {
    const rs = await Promise.all(Array.from({ length: count }, () => storage.rateHit(arg, 10, 60_000, Date.now())));
    allowed = rs.filter(Boolean).length;
  } else if (mode === "login") {
    for (let i = 0; i < count; i++) last = (await storage.recordLoginFailure(arg, Date.now(), POLICY)).failures;
  }
  console.log(JSON.stringify({ allowed, last }));
  await closeDb();
}
main().catch((e) => { console.error(e); process.exit(1); });
