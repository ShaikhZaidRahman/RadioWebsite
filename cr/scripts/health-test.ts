// /api/health and the standalone worker, against a real `next start` with WORKER_MODE=external (needs `npm run build`).
// CR_TEST_DB=sqlite|postgres. CR_APP_DIR=<dir> runs server and worker from another directory, e.g. a copy holding only the
// files and production dependencies that the Dockerfile puts in the image. Run: npm run test:health / test:health:pg
import fs from "fs"; import os from "os"; import path from "path"; import crypto from "crypto";
import { spawn, ChildProcess } from "child_process";
import { setupTestDb } from "./testdb";

const APP = path.resolve(process.env.CR_APP_DIR || ".");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-health-"));
process.env.DATA_DIR = tmp; process.env.SEED_DEMO_DATA = "false";
let n = 0;
const ok = (c: unknown, m: string) => { if (!c) throw new Error("FAIL: " + m); n++; console.log("ok -", m); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const kids: ChildProcess[] = [];
const kill = () => kids.forEach((k) => { try { process.kill(-k.pid!, "SIGKILL"); } catch { /* gone */ } });

function run(name: string, bin: string, args: string[], extra: Record<string, string> = {}) {
  const log = path.join(tmp, `${name}.log`);
  const c = spawn(path.join(APP, "node_modules/.bin", bin), args, { cwd: APP, detached: true,
    env: { ...process.env, NODE_ENV: "production", SESSION_SECRET: crypto.randomBytes(32).toString("hex"), WORKER_MODE: "external", ...extra },
    stdio: ["ignore", fs.openSync(log, "w"), fs.openSync(log, "a")] });
  kids.push(c);
  return { c, out: () => fs.readFileSync(log, "utf8") };
}
async function until(what: string, f: () => Promise<boolean> | boolean, ms = 30_000) {
  const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return; } catch { /* not yet */ } await sleep(300); }
  throw new Error("timeout: " + what);
}

async function main() {
  const testDb = await setupTestDb(tmp);
  const port = 4950 + Math.floor(Math.random() * 40), url = `http://127.0.0.1:${port}`;
  const health = async (q = "") => { const r = await fetch(`${url}/api/health${q}`, { redirect: "manual" }); return { status: r.status, json: (await r.json()) as any }; };
  try {
    const server = run("next", "next", ["start", "-p", String(port)]);
    await until("server", async () => (await fetch(url + "/login")).status === 200);

    let h = await health();
    ok(h.status === 200 && h.json.status === "degraded" && h.json.database === "ok" && h.json.worker.running === false, "no cookie needed; with no worker: 200 'degraded', database ok");
    ok((await health("?require=worker")).status === 503, "?require=worker is 503 while no worker is running");
    ok(Object.keys(h.json).sort().join() === "database,status,worker" && Object.keys(h.json.worker).sort().join() === "lastBeatAt,mode,running", "health exposes only status, database and worker mode/running/lastBeatAt");

    const w = run("worker", "tsx", ["scripts/worker.ts"]);
    await until("heartbeat", async () => (await health("?require=worker")).status === 200);
    h = await health();
    ok(h.json.status === "ok" && h.json.worker.running === true && h.json.worker.mode === "external", "standalone worker's heartbeat turns health 'ok'");

    process.kill(-w.c.pid!, "SIGTERM");
    await until("worker gone", async () => (await health("?require=worker")).status === 503, 20_000);
    ok(true, "after SIGTERM the worker check goes back to 503");

    const bad = run("bad-worker", "tsx", ["scripts/worker.ts"], { SESSION_SECRET: "" });
    await until("refusal", () => bad.c.exitCode !== null, 20_000);
    ok(bad.c.exitCode !== 0 && /Refusing to start in production/.test(bad.out()), "worker with unsafe production config exits non-zero instead of retrying for ever");

    if (testDb.kind === "postgres") {
      const { Client } = await import("pg");
      const name = new URL(testDb.url).pathname.slice(1);
      const admin = new Client({ connectionString: process.env.CR_TEST_PG_URL || "postgres://cr:crtest@127.0.0.1:5432/postgres" }); await admin.connect();
      await admin.query(`ALTER DATABASE ${name} ALLOW_CONNECTIONS false`);
      await admin.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1", [name]);
      await sleep(500);
      h = await health();
      ok(h.status === 503 && h.json.database === "unreachable" && server.c.exitCode === null, "database down: 503 'unreachable' and the server stays up");
      await admin.query(`ALTER DATABASE ${name} ALLOW_CONNECTIONS true`); await admin.end();
      await until("recovery", async () => (await health()).status === 200);
      ok(true, "database back: health recovers without a restart");
    }
  } finally { kill(); await sleep(500); }
  await testDb.cleanup();
  console.log(`\n${n} checks passed${APP !== process.cwd() ? ` (app dir ${APP})` : ""}`);
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); kill(); for (const f of fs.readdirSync(tmp).filter((x) => x.endsWith(".log"))) console.error(`--- ${f}\n` + fs.readFileSync(path.join(tmp, f), "utf8").slice(-800)); process.exit(1); });
