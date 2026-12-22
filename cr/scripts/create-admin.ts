// First-admin / user provisioning CLI. Usage:
//   npm run create-admin -- --username alice [--role admin|operator|rj] [--display-name "Alice K"] [--reset-password]
// The password is read from the terminal (hidden, asked twice) or, when stdin is not a terminal, from the first line of stdin:
//   printf '%s\n' "$PW" | npm run create-admin -- --username alice
// Never pass a password as an argument or environment variable (both show up in process listings). Minimum 12 characters.
// Every use is written to the audit log. Works on SQLite and PostgreSQL (DATABASE_URL), also when the production safety checks would
// refuse to start the app (that is exactly when you need it: to replace demo passwords).
import "./load-env";
import os from "os";
import readline from "readline";

process.env.CR_ADMIN_TOOL = "1"; // tells src/lib/startup.ts not to refuse to open the database for this one-shot tool
process.env.SEED_DEMO_DATA = "false"; // provisioning never creates demo accounts: on a fresh database they would make production refuse to start

const ROLES = ["admin", "operator", "rj"] as const;
const MIN_PASSWORD = 12;

function parseArgs(argv: string[]) {
  const o: { username?: string; role: string; displayName?: string; reset: boolean } = { role: "admin", reset: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--username") o.username = argv[++i];
    else if (a === "--role") o.role = argv[++i];
    else if (a === "--display-name") o.displayName = argv[++i];
    else if (a === "--reset-password") o.reset = true;
    else if (a.startsWith("--password")) throw new Error("Do not pass the password as an argument. Type it at the prompt or pipe it on stdin.");
    else throw new Error(`Unknown argument: ${a}`);
  }
  return o;
}

function readHidden(prompt: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stderr, terminal: true });
    (rl as any)._writeToOutput = (s: string) => { if (s.includes(prompt)) process.stderr.write(s); }; // echo the prompt, not the typing
    rl.question(prompt, (a) => { rl.close(); process.stderr.write("\n"); resolve(a); });
  });
}
async function readStdinLine(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) { chunks.push(c as Buffer); if (Buffer.concat(chunks).includes(10)) break; }
  return Buffer.concat(chunks).toString("utf8").split(/\r?\n/)[0];
}

export function passwordProblem(pw: string, username: string, demo: readonly string[]): string | null {
  if (pw.length < MIN_PASSWORD) return `Password must be at least ${MIN_PASSWORD} characters (got ${pw.length}).`;
  if (pw.toLowerCase().includes(username.toLowerCase())) return "Password must not contain the username.";
  if (demo.includes(pw)) return "That is one of the published demo passwords.";
  if (/^(.)\1+$/.test(pw)) return "Password is a single repeated character.";
  return null;
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  if (!o.username || !/^[a-z0-9._-]{1,64}$/.test(o.username)) throw new Error("--username is required: 1-64 characters, lowercase letters, digits, . _ -");
  if (!(ROLES as readonly string[]).includes(o.role)) throw new Error(`--role must be one of ${ROLES.join(", ")}`);

  let pw: string;
  if (process.stdin.isTTY) {
    pw = await readHidden("New password: ");
    if (pw !== await readHidden("Repeat password: ")) throw new Error("Passwords do not match.");
  } else pw = await readStdinLine();

  const { DEMO_USERS } = await import("../src/lib/seed");
  const bad = passwordProblem(pw, o.username, DEMO_USERS.map((d) => d.password));
  if (bad) throw new Error(bad);

  const { storage } = await import("../src/lib/adapters/storage");
  const { hashPassword } = await import("../src/lib/crypto");
  const { closeDb } = await import("../src/lib/db");
  const who = `CLI (${os.userInfo().username}@${os.hostname()})`;
  const existing = await storage.findUserByUsername(o.username);
  if (o.reset) {
    if (!existing) throw new Error(`User '${o.username}' does not exist, so there is no password to reset.`);
    await storage.updateUserPassword(existing.id, hashPassword(pw));
    await storage.clearLoginFailures(`user:${o.username}`);
    await storage.addLog({ operator: who, action: "user_password_reset", title: o.username, status: "success", detail: `Password reset for '${o.username}' (role ${existing.role}); lockout cleared. Existing sessions of that user are invalidated.` });
    console.log(`Password reset for '${o.username}'.`);
  } else {
    if (existing) throw new Error(`User '${o.username}' already exists. Use --reset-password to change its password.`);
    const u = await storage.createUser({ username: o.username, display_name: o.displayName?.trim() || o.username, role: o.role as (typeof ROLES)[number], password_hash: hashPassword(pw) });
    await storage.addLog({ operator: who, action: "user_create", title: o.username, status: "success", detail: `Created '${u.username}' with role ${u.role}` });
    console.log(`Created ${u.role} '${u.username}'.`);
  }
  await closeDb();
}
main().then(() => process.exit(0)).catch((e) => { console.error("create-admin: " + (e as Error).message); process.exit(1); });
