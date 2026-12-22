// Tests for `npm run create-admin` (scripts/create-admin.ts) as a real child process, on SQLite or PostgreSQL (CR_TEST_DB).
// Run: npm run test:admin / test:admin:pg
import fs from "fs"; import os from "os"; import path from "path";
import { spawnSync } from "child_process";
import { setupTestDb } from "./testdb";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-admin-"));
process.env.DATA_DIR = tmp;
let n = 0;
const ok = (c: unknown, m: string) => { if (!c) throw new Error("FAIL: " + m); n++; console.log("ok -", m); };
const STRONG = "Tr0ub4dor-and-3-horses";

function cli(args: string[], stdin: string, env: Record<string, string> = {}) {
  const r = spawnSync(path.resolve("node_modules/.bin/tsx"), ["scripts/create-admin.ts", ...args], { input: stdin, encoding: "utf8", env: { ...process.env, ...env }, timeout: 60_000 });
  return { code: r.status, out: (r.stdout ?? "") + (r.stderr ?? "") };
}

async function main() {
  process.env.SEED_DEMO_DATA = "false";
  const testDb = await setupTestDb(tmp);
  const { storage } = await import("../src/lib/adapters/storage");
  const { verifyPassword } = await import("../src/lib/crypto");
  const logsOf = async (action: string) => (await storage.listLogs({ action }));

  let r = cli(["--username", "alice", "--display-name", "Alice K"], STRONG + "\n");
  let u = await storage.findUserByUsername("alice");
  ok(r.code === 0 && u?.role === "admin" && u.display_name === "Alice K" && verifyPassword(STRONG, u.password_hash), "creates an admin from a password piped on stdin (default role admin)");
  ok(!r.out.includes(STRONG), "the password is never printed");
  ok(Number(u?.can_force) === 1, "create-admin: a new administrator holds the forced-announcement grant (can_force = 1)");
  const created = (await logsOf("user_create"))[0];
  ok(created && /alice/.test(created.detail ?? "") && /^CLI \(/.test(created.operator) && !JSON.stringify(await storage.listLogs({})).includes(STRONG), "creation is audited (who ran it, which user, which role) and the audit log does not contain the password");

  r = cli(["--username", "bob"], "short\n");
  ok(r.code === 1 && /at least 12/.test(r.out) && !(await storage.findUserByUsername("bob")), "password under 12 characters is refused and nothing is created");
  r = cli(["--username", "carol"], "carol-is-my-name-1\n");
  ok(r.code === 1 && /must not contain the username/.test(r.out), "password containing the username is refused");
  r = cli(["--username", "dave"], "operator123\n");
  ok(r.code === 1, "a published demo password is refused");
  r = cli(["--username", "erin", "--password", "x"], "");
  ok(r.code === 1 && /Do not pass the password/.test(r.out), "passing the password as an argument is refused");
  r = cli(["--username", "Bad Name!"], STRONG + "\n");
  ok(r.code === 1 && /--username is required/.test(r.out), "invalid username is refused");
  r = cli(["--username", "frank", "--role", "root"], STRONG + "\n");
  ok(r.code === 1 && /--role must be one of/.test(r.out), "unknown role is refused");
  r = cli(["--username", "alice"], STRONG + "\n");
  ok(r.code === 1 && /already exists/.test(r.out), "existing username is refused without --reset-password");

  r = cli(["--username", "gina", "--role", "operator"], STRONG + "-x2\n");
  ok(r.code === 0 && (await storage.findUserByUsername("gina"))?.role === "operator", "creates an operator when asked");
  ok(Number((await storage.findUserByUsername("gina"))?.can_force) === 0, "create-admin: a new operator does NOT hold the forced-announcement grant (can_force = 0)");

  // Reset: new password works, old does not, lockout cleared, audited, unknown user refused.
  const pol = { threshold: 5, baseMs: 30_000, maxMs: 900_000, resetAfterMs: 900_000 };
  for (let i = 0; i < 6; i++) await storage.recordLoginFailure("user:alice", Date.now(), pol);
  ok((await storage.loginLock("user:alice", Date.now())).locked_until > Date.now(), "(setup) alice is locked out");
  const NEW = "A-brand-new-passphrase-9";
  r = cli(["--username", "alice", "--reset-password"], NEW + "\n");
  u = await storage.findUserByUsername("alice");
  ok(r.code === 0 && verifyPassword(NEW, u!.password_hash) && !verifyPassword(STRONG, u!.password_hash), "--reset-password changes the password");
  ok((await storage.loginLock("user:alice", Date.now())).locked_until === 0, "--reset-password clears the lockout");
  ok((await logsOf("user_password_reset")).length === 1, "password reset is audited");
  r = cli(["--username", "nobody", "--reset-password"], NEW + "\n");
  ok(r.code === 1 && /does not exist/.test(r.out), "reset of an unknown user is refused");

  // The fix path: a production database that still holds a demo password must still be repairable with the CLI,
  // while the app itself refuses to start on it.
  const { hashPassword } = await import("../src/lib/crypto");
  await storage.createUser({ username: "admin", display_name: "Admin Priya", role: "admin", password_hash: hashPassword("admin123") });
  const probe = spawnSync(path.resolve("node_modules/.bin/tsx"), ["-e", `import("./src/lib/db").then(m=>m.getDb()).then(()=>{console.log("OPENED");process.exit(0)}).catch(e=>{console.log("REFUSED:"+e.message);process.exit(3)})`],
    { encoding: "utf8", env: { ...process.env, NODE_ENV: "production", SESSION_SECRET: "x".repeat(64) }, timeout: 60_000 });
  ok(probe.status === 3 && /still use the published demo password/.test(probe.stdout), "production start is refused while 'admin' still has admin123");
  r = cli(["--username", "admin", "--reset-password"], "Replacement-for-root-7\n", { NODE_ENV: "production", SESSION_SECRET: "" });
  ok(r.code === 0, "create-admin --reset-password works on that database even though production checks would refuse to start");
  const probe2 = spawnSync(path.resolve("node_modules/.bin/tsx"), ["-e", `import("./src/lib/db").then(m=>m.getDb()).then(()=>{console.log("OPENED");process.exit(0)}).catch(e=>{console.log("REFUSED:"+e.message);process.exit(3)})`],
    { encoding: "utf8", env: { ...process.env, NODE_ENV: "production", SESSION_SECRET: "x".repeat(64) }, timeout: 60_000 });
  ok(probe2.status === 0 && /OPENED/.test(probe2.stdout), "after the reset the production start check passes");
  await testDb.cleanup();

  // A brand-new database, nothing set that would suppress demo seeding: the tool must create only the account asked for.
  const fresh = await setupTestDb(fs.mkdtempSync(path.join(os.tmpdir(), "cr-admin-fresh-")));
  r = cli(["--username", "first"], STRONG + "\n", { SEED_DEMO_DATA: "", NODE_ENV: "" });
  const names = spawnSync(path.resolve("node_modules/.bin/tsx"), ["-e", `import("./src/lib/db").then(m=>m.getDb()).then(d=>d.all("SELECT username FROM users")).then(u=>{console.log("USERS:"+u.map(x=>x.username).join());process.exit(0)}).catch(e=>{console.log("REFUSED:"+e.message);process.exit(3)})`],
    { encoding: "utf8", env: { ...process.env, NODE_ENV: "production", SESSION_SECRET: "x".repeat(64), SEED_DEMO_DATA: "" }, timeout: 60_000 });
  ok(r.code === 0 && names.status === 0 && /USERS:first\s*$/.test(names.stdout), "on a fresh database no demo accounts are seeded and production can then open it");
  await fresh.cleanup();
  console.log(`\n${n} checks passed`);
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
