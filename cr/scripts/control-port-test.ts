// Hostile requests against the Liquidsoap control port: a REAL local Liquidsoap (liquidsoap/test.liq) and Icecast, not AzuraCast.
// Needs liquidsoap, icecast2, ffmpeg and ports 8097-8099 free. Run: npm run test:control-port
import { execSync, spawn, ChildProcess } from "child_process";
import fs from "fs"; import net from "net"; import os from "os"; import path from "path"; import crypto from "crypto";

const has = (b: string) => { try { execSync(`which ${b}`, { stdio: "ignore" }); return true; } catch { return false; } };
if (!["liquidsoap", "icecast2", "ffmpeg"].every(has)) { console.error("SKIPPED (not passed): needs liquidsoap, icecast2, ffmpeg"); process.exit(2); }

const d = fs.mkdtempSync(path.join(os.tmpdir(), "cr-port-"));
const audio = `${d}/audio`; fs.mkdirSync(audio);
const TOKEN = crypto.randomBytes(24).toString("hex");
const inside = `${crypto.randomUUID()}.wav`, outside = `${crypto.randomUUID()}.wav`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let n = 0, failed = 0;
const ok = (c: unknown, m: string, info?: unknown) => { n++; if (c) console.log("ok -", m); else { failed++; console.log("FAIL -", m, info === undefined ? "" : JSON.stringify(info)); } };

execSync(`ffmpeg -loglevel error -f lavfi -i sine=frequency=300:duration=30 -ac 2 -ar 44100 ${d}/fallback.wav`);
execSync(`ffmpeg -loglevel error -f lavfi -i sine=frequency=900:duration=1 -ac 2 -ar 44100 ${audio}/${inside}`);
fs.copyFileSync(`${audio}/${inside}`, `${d}/${outside}`); // a real file one level ABOVE the audio folder: traversal would find it
fs.writeFileSync(`${d}/sched.wav`, fs.readFileSync(`${d}/fallback.wav`));
fs.writeFileSync(`${d}/ice.xml`, `<icecast><limits><sources>4</sources></limits><authentication><source-password>testpw</source-password><admin-password>x</admin-password></authentication>
<listen-socket><port>8097</port><bind-address>127.0.0.1</bind-address></listen-socket><security><chroot>0</chroot><changeowner><user>nobody</user><group>nogroup</group></changeowner></security>
<paths><basedir>/usr/share/icecast2</basedir><logdir>${d}</logdir><webroot>/usr/share/icecast2/web</webroot><adminroot>/usr/share/icecast2/admin</adminroot></paths><logging><errorlog>error.log</errorlog></logging></icecast>`);
fs.chmodSync(d, 0o777);

const procs: ChildProcess[] = [];
const start = (c: string, a: string[], env: Record<string, string> = {}) => { const log = fs.openSync(`${d}/${c}-${procs.length}.log`, "w"); const p = spawn(c, a, { env: { ...process.env, ...env }, stdio: ["ignore", log, log] }); procs.push(p); return p; };

/** Raw HTTP so that nothing re-encodes or normalises the hostile target. Returns status 0 when there is no valid reply. */
function raw(target: string, o: { method?: string; headers?: string[]; token?: string | null } = {}) {
  return new Promise<{ status: number; body: string }>((resolve) => {
    const s = net.connect(8099, "127.0.0.1"); let got = "";
    const done = () => { s.destroy(); const m = /^HTTP\/1\.\d (\d{3})/.exec(got); resolve({ status: m ? Number(m[1]) : 0, body: got.split("\r\n\r\n").slice(1).join("\r\n\r\n") }); };
    s.setTimeout(3000, done); s.on("data", (x) => (got += x)); s.on("end", done); s.on("error", done);
    const token = o.token === undefined ? TOKEN : o.token;
    s.write(`${o.method ?? "POST"} ${target} HTTP/1.1\r\nHost: 127.0.0.1\r\n${token === null ? "" : `x-cr-token: ${token}\r\n`}${(o.headers ?? []).map((h) => h + "\r\n").join("")}Content-Length: 0\r\nConnection: close\r\n\r\n`);
  });
}
const announce = (item: string, file: string, dest = "WEB_ONLY", priority = "normal") => `/announce?item=${item}&file=${file}&dest=${dest}&priority=${priority}`;
const status = async (item: string) => (await raw(`/status?item=${item}`, { method: "GET" })).body.trim();
async function up() { for (let i = 0; i < 100; i++) { if ((await raw("/status?item=1", { method: "GET" })).status) return true; await sleep(300); } return false; }
// The many deliberate bad calls below would trip the default failure lock (20 per 60 s), so the main instance raises it; a separate instance tests the lock itself.
const liq = (token: string, extra: Record<string, string> = { CR_AUTH_FAIL_MAX: "100000" }) => start("liquidsoap", [path.resolve("liquidsoap/test.liq")], { CR_TEST_DIR: d, CR_AUDIO_DIR: audio, CR_CONTROL_TOKEN: token, ...extra });

async function main() {
  start("icecast2", ["-c", `${d}/ice.xml`]); await sleep(1000);
  let proc = liq(TOKEN);
  ok(await up(), "Liquidsoap control port is up");

  // ---- token ----
  const bad: [string, string | null, string[]?][] = [["no token", null], ["empty token", ""], ["wrong token", "x".repeat(48)], ["a prefix of the token", TOKEN.slice(0, -1)], ["the token plus one character", TOKEN + "0"],
    ["the token in another case", TOKEN.toUpperCase()], ["the token as a bearer header", null, [`Authorization: Bearer ${TOKEN}`]]];
  for (const [name, token, headers] of bad) {
    const a = await raw(announce("100", inside), { token, headers }), s = await raw("/status?item=100", { method: "GET", token, headers });
    ok(a.status === 401 && s.status === 401, `${name}: /announce and /status give 401`, [a.status, s.status]);
  }
  const q = await raw(`${announce("100", inside)}&x-cr-token=${TOKEN}&token=${TOKEN}`, { token: null });
  ok(q.status === 401, "a token in the query string is not accepted", q.status);
  ok((await status("100")) === "unknown unknown", "nothing was queued by unauthorised calls");

  // ---- path traversal and parameter injection (WITH a valid token: defence in depth) ----
  const files = [`../${outside}`, `..%2F${outside}`, `%2e%2e%2f${outside}`, `%252e%252e%252f${outside}`, `..\\${outside}`, `${d}/${outside}`, encodeURIComponent(`${d}/${outside}`),
    `${inside}/../../${outside}`, `./${inside}`, `${inside}%00.wav`, `${inside}%0A..%2F${outside}`, `${inside}%0A`, "..%2F..%2F..%2Fetc%2Fpasswd", `${inside.toUpperCase()}`, "-".repeat(36) + ".wav", ""];
  let item = 200;
  for (const f of files) {
    const id = String(item++);
    const r = await raw(announce(id, f));
    ok(r.status !== 200 && (await status(id)) === "unknown unknown", `file '${f.replace(d, "<dir>").replace(outside, "<outside>").replace(inside, "<inside>").slice(0, 50)}' is refused (${r.status})`, [r.status, r.body]);
  }
  const items = ["1%22%3A%2Fetc%2Fpasswd", "1%0A2", "1%0A%22%2Cfoo%3D%22", "1%20OR%201", "-1", "1.5", ""];
  for (const i of items) { const r = await raw(announce(i, inside)); ok(r.status === 400, `item '${i}' is refused (${r.status})`, r.body); }
  for (const [dest, pr] of [["EVERYWHERE", "normal"], ["web_only", "normal"], ["WEB_ONLY%0APA_ONLY", "normal"], ["WEB_ONLY", "urgent"], ["WEB_ONLY", "forced%0A"]])
    ok((await raw(announce("300", inside, dest, pr))).status === 400, `dest '${dest}' priority '${pr}' is refused`);
  for (const [method, target] of [["GET", announce("301", inside)], ["POST", "/status?item=1"], ["PUT", announce("301", inside)], ["DELETE", "/announce"], ["GET", "/"], ["GET", "/../../etc/passwd"], ["GET", `/audio/${inside}`], ["POST", "/announce/extra"], ["GET", "/admin/metadata?mount=/web&mode=updinfo&song=x"]]) {
    const r = await raw(target, { method });
    ok(r.status !== 200 && !/root:|RIFF/.test(r.body), `${method} ${target.split("?")[0]} serves nothing (${r.status})`, r.body.slice(0, 80));
  }
  await raw("/announce?item=" + "9".repeat(20_000));
  await raw(announce("302", "a".repeat(60_000)));
  ok((await status("301")) === "unknown unknown" && proc.exitCode === null, "very long requests do not stop Liquidsoap or queue anything");
  const flood = await Promise.all(Array.from({ length: 100 }, () => raw(announce("303", inside), { token: "wrong-token-wrong-token" })));
  ok(flood.every((r) => r.status === 401 || r.status === 0) && (await status("303")) === "unknown unknown", "100 parallel bad calls: none accepted");
  const good = await raw(announce("400", inside));
  ok(good.status === 200 && good.body.includes("queued"), "control: a valid request is still accepted afterwards", good);

  // ---- constant-time compare: wrong in one byte at any position, or with non-ASCII bytes, is still refused ----
  const flip = (i: number) => TOKEN.slice(0, i) + (TOKEN[i] === "0" ? "1" : "0") + TOKEN.slice(i + 1);
  for (const [name, tok] of [["first byte wrong", flip(0)], ["middle byte wrong", flip(24)], ["last byte wrong", flip(TOKEN.length - 1)], ["non-ASCII bytes", "\u00e9".repeat(TOKEN.length)], ["a very long value", TOKEN.repeat(200)]] as const) {
    const r = await raw(announce("600", inside), { token: tok });
    ok(r.status === 401, `compare: ${name} gives 401`, r.status);
  }
  ok((await raw(announce("601", inside))).status === 200, "compare: the exact token is still accepted");
  // Informational only (not asserted: network noise and interpreted code): median latency of a wrong first byte vs a wrong last byte.
  // Samples are interleaved (A,B,A,B...) so that warm-up and drift hit both equally.
  const A = flip(0), B = flip(TOKEN.length - 1), tA: number[] = [], tB: number[] = [];
  const one = async (tok: string, into: number[]) => { const a = process.hrtime.bigint(); await raw("/status?item=1", { method: "GET", token: tok }); into.push(Number(process.hrtime.bigint() - a) / 1e3); };
  for (let i = 0; i < 20; i++) { await one(A, []); await one(B, []); } // warm-up, discarded
  for (let i = 0; i < 300; i++) { await one(A, tA); await one(B, tB); }
  const med = (x: number[]) => x.sort((p, q) => p - q)[x.length >> 1];
  const mFirst = med(tA), mLast = med(tB);
  console.log(`info - median latency (interleaved, 300 each): wrong first byte ${mFirst.toFixed(0)} us, wrong last byte ${mLast.toFixed(0)} us, ratio ${(mLast / mFirst).toFixed(2)} (not a timing proof)`);

  // ---- failure lock (default limit 20 failures, here with a 3 s lock) ----
  proc.kill("SIGKILL"); await sleep(800);
  proc = liq(TOKEN, { CR_AUTH_LOCK_SEC: "3" }); await up();
  for (let i = 0; i < 40; i++) await raw("/status?item=1", { method: "GET" }); // valid calls never count as failures
  ok((await raw("/status?item=1", { method: "GET" })).status === 200, "lock: 40 valid calls in a row do not lock");
  const first: number[] = [];
  for (let i = 0; i < 19; i++) first.push((await raw("/status?item=1", { method: "GET", token: "x".repeat(40) })).status);
  ok(first.every((s) => s === 401), "lock: failures 1-19 still answer 401", first);
  const trip = (await raw("/status?item=1", { method: "GET", token: "x".repeat(40) })).status;
  ok(trip === 401, "lock: the 20th failure answers 401 and starts the lock", trip);
  const lockedA = await raw(announce("700", inside)), lockedS = await raw("/status?item=700", { method: "GET" }), lockedBad = await raw("/status?item=700", { method: "GET", token: "x".repeat(40) });
  ok(lockedA.status === 429 && lockedS.status === 429 && lockedBad.status === 429, "lock: while locked every call answers 429, even with the right token", [lockedA.status, lockedS.status, lockedBad.status]);
  await sleep(3500);
  ok((await status("700")) === "unknown unknown", "lock: the announce sent while locked queued nothing, and the lock ends by itself");
  const after = await raw(announce("701", inside));
  ok(after.status === 200 && after.body.includes("queued"), "lock: a valid request is accepted again after the lock ends", after);
  ok(proc.exitCode === null, "lock: Liquidsoap is still running");

  // ---- weak or missing configuration refuses everything ----
  for (const weak of ["", "short-token"]) {
    proc.kill("SIGKILL"); await sleep(800);
    proc = liq(weak); await up();
    const a = await raw(announce("500", inside), { token: weak }), b = await raw(announce("500", inside), { token: weak === "" ? null : weak });
    ok(a.status === 401 && b.status === 401, `configured token '${weak || "(unset)"}': every call is refused, even a matching one`, [a.status, b.status]);
  }
}
main().catch((e) => { console.error(e); failed++; }).finally(() => {
  procs.forEach((p) => p.kill("SIGKILL"));
  console.log(failed ? `${failed} of ${n} control port checks FAILED, logs in ${d}` : `all ${n} control port checks passed`);
  if (!failed) fs.rmSync(d, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
});
