import { config, DEFAULT_SESSION_SECRET } from "./config";
import { verifyPassword } from "./crypto";
import { DEMO_USERS } from "./seed";
import type { Db } from "./db";

/**
 * Production safety checks. Called when the database is first opened (every server and worker process does that),
 * so a misconfigured deployment fails at boot with a clear message instead of running with known credentials.
 * Skipped during `next build` (NODE_ENV is production there but nothing is serving).
 */
export function productionConfigProblems(): string[] {
  const p: string[] = [];
  if (config.seedFlagRaw !== "" && config.seedDemo) p.push("SEED_DEMO_DATA is enabled. Demo users have published passwords (admin/admin123 ...). Set SEED_DEMO_DATA=false (or unset it) and create your first admin with `npm run create-admin`.");
  if (config.sessionSecret === DEFAULT_SESSION_SECRET || config.sessionSecret === "change-me-to-a-long-random-string") p.push("SESSION_SECRET is unset or is the published default. Anyone could forge a login cookie. Generate one: `openssl rand -hex 32`.");
  else if (config.sessionSecret.length < 32) p.push("SESSION_SECRET is shorter than 32 characters. Use `openssl rand -hex 32`.");
  if (config.announcementBackend === "liquidsoap" && config.liquidsoap.token && config.liquidsoap.token.length < 16) p.push("LIQUIDSOAP_CONTROL_TOKEN is shorter than 16 characters; the Liquidsoap script would refuse every request.");
  const { emergencyToken: et, token: ct } = config.liquidsoap;
  if (et && et.length < 16) p.push("LIQUIDSOAP_EMERGENCY_TOKEN is shorter than 16 characters; the Liquidsoap emergency script would refuse every request (or unset it to disable the emergency path).");
  if (et && et === ct) p.push("LIQUIDSOAP_EMERGENCY_TOKEN equals LIQUIDSOAP_CONTROL_TOKEN. Use a different token: the announcement token must not be able to start an emergency broadcast.");
  const { requestsToken: rq, readToken: rd } = config.website;
  for (const [name, v] of [["WEBSITE_REQUESTS_TOKEN", rq], ["WEBSITE_READ_TOKEN", rd]] as const)
    if (v && v.length < 32) p.push(`${name} is shorter than 32 characters. Use \`openssl rand -hex 32\` (or unset it to disable that website endpoint).`);
  if (rq && rd && rq === rd) p.push("WEBSITE_REQUESTS_TOKEN and WEBSITE_READ_TOKEN are identical. Use two different tokens (a leaked read token must not be able to post requests).");
  return p;
}

export function assertProductionConfig() {
  if (!config.isProd || process.env.NEXT_PHASE === "phase-production-build" || process.env.CR_ADMIN_TOOL === "1") return;
  const problems = productionConfigProblems();
  if (problems.length) throw new Error("Refusing to start in production:\n - " + problems.join("\n - "));
}

/** Production only: a database that still contains a demo account with its published password is refused too (e.g. a dev database copied over). */
export async function assertNoDemoCredentials(db: Db) {
  if (!config.isProd || process.env.NEXT_PHASE === "phase-production-build" || process.env.CR_ADMIN_TOOL === "1") return; // CR_ADMIN_TOOL: scripts/create-admin.ts, the way to FIX this
  const rows = await db.all<{ username: string; password_hash: string }>("SELECT username, password_hash FROM users WHERE username IN ('admin','operator','rj')");
  const bad = rows.filter((r) => DEMO_USERS.some((d) => d.username === r.username && verifyPassword(d.password, r.password_hash))).map((r) => r.username);
  if (bad.length) throw new Error(`Refusing to start in production: account(s) ${bad.join(", ")} still use the published demo password. Change them (npm run create-admin -- --username <name> --reset-password).`);
}
