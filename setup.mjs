// One-time setup for LOCAL MANUAL TESTING (not for a real server). Run from this folder:  node setup.mjs
// Installs both apps, writes their .env.local files with fresh random keys, builds them and creates three test accounts.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const root = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const here = decodeURIComponent(root), cr = path.join(here, "cr"), web = path.join(here, "college-radio");
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 13)) { console.error(`Node 22.13 or newer is needed (you have ${process.versions.node}). Install it from nodejs.org, then run this again.`); process.exit(1); }

const npm = (cwd, args, opts = {}) => spawnSync("npm", args, { cwd, shell: process.platform === "win32", encoding: "utf8", stdio: "inherit", ...opts });
const must = (label, r) => { if (r.status !== 0) { console.error(`\nSetup stopped: ${label} failed. Fix the message above and run  node setup.mjs  again.`); process.exit(1); } };
const writeOnce = (file, lines) => { if (fs.existsSync(file)) return console.log(`Keeping existing ${path.relative(here, file)} (delete it to make a new one).`); fs.writeFileSync(file, lines.join("\n") + "\n", { mode: 0o600 }); console.log(`Wrote ${path.relative(here, file)}`); };
const key = () => randomBytes(32).toString("hex");
const readEnv = (file, name) => new RegExp(`^${name}=(.*)$`, "m").exec(fs.readFileSync(file, "utf8"))?.[1].trim() ?? "";

const crEnv = path.join(cr, ".env.local");
writeOnce(crEnv, ["# Local manual testing only", `SESSION_SECRET=${key()}`, "SEED_DEMO_DATA=false", "DATABASE_URL=file:./data/control-room.db",
  "NEXT_PUBLIC_APP_URL=http://localhost:3000", "ANNOUNCEMENT_BACKEND=simulated", "TTS_ENGINE=demo", "WORKER_MODE=embedded",
  `WEBSITE_REQUESTS_TOKEN=${key()}`, `WEBSITE_READ_TOKEN=${key()}`]);
writeOnce(path.join(web, ".env.local"), ["# Local manual testing only. No AzuraCast here, so live audio and now-playing are unavailable.",
  "NEXT_PUBLIC_SITE_URL=http://localhost:3001", "NEXT_PUBLIC_STATION_TIMEZONE=Asia/Kolkata", "NEXT_PUBLIC_AZURACAST_BASE_URL=", "NEXT_PUBLIC_AZURACAST_STATION_ID=",
  "CONTROL_ROOM_API_URL=http://127.0.0.1:3000/api/website", `CONTROL_ROOM_API_KEY=${readEnv(crEnv, "WEBSITE_REQUESTS_TOKEN")}`, `CONTROL_ROOM_READ_KEY=${readEnv(crEnv, "WEBSITE_READ_TOKEN")}`, "CONTENT_CACHE_SECONDS=0",
  "# Fill these in to replace the placeholders, then run  node setup.mjs  again", "NEXT_PUBLIC_STATION_NAME=", "NEXT_PUBLIC_COLLEGE_NAME=", "NEXT_PUBLIC_CONTACT_EMAIL=", "NEXT_PUBLIC_STATION_ADDRESS="]);

for (const [label, dir] of [["Control Room", cr], ["website", web]]) {
  console.log(`\n== ${label}: installing (needs internet) ==`); must(`${label} npm ci`, npm(dir, ["ci"]));
  console.log(`\n== ${label}: building ==`); must(`${label} build`, npm(dir, ["run", "build"]));
}

console.log("\n== Test accounts ==");
const logins = [];
for (const [user, role] of [["admin", "admin"], ["operator", "operator"], ["rj", "rj"]]) {
  const password = "Test-" + randomBytes(9).toString("base64url");
  const run = (extra) => npm(cr, ["run", "create-admin", "--", "--username", user, "--role", role, ...extra], { input: password + "\n", stdio: ["pipe", "pipe", "pipe"] });
  let r = run([]);
  if (r.status !== 0 && /already exists/.test(r.stderr + r.stdout)) r = run(["--reset-password"]);
  if (r.status !== 0) console.error(r.stdout, r.stderr);
  must(`creating the ${role} account`, r);
  logins.push(`${role.padEnd(9)} username: ${user.padEnd(9)} password: ${password}`);
}
fs.writeFileSync(path.join(here, "TEST_LOGINS.txt"), logins.join("\n") + "\n", { mode: 0o600 });
console.log(logins.join("\n") + "\n(also saved in TEST_LOGINS.txt)\n\nSetup finished. Now run:  node start.mjs");
