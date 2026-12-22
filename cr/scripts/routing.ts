// End-to-end audio test: real Liquidsoap + Icecast, distinct tones, Goertzel on recorded mounts.
import { execSync, spawn, ChildProcess } from "child_process";
import fs from "fs"; import os from "os"; import path from "path"; import crypto from "crypto";

const has = (b: string) => { try { execSync(`which ${b}`, { stdio: "ignore" }); return true; } catch { return false; } };
if (!["liquidsoap", "icecast2", "ffmpeg", "curl"].every(has)) { console.error("SKIPPED (not passed): needs liquidsoap, icecast2, ffmpeg, curl"); process.exit(2); }

const HARNESS = process.env.CR_HARNESS === "azuracast" ? "azuracast" : "standalone";
const d = fs.mkdtempSync(path.join(os.tmpdir(), "cr-")); fs.chmodSync(d, 0o755);
const sleep = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
const tone = (file: string, hz: number, sec: number) => execSync(`ffmpeg -loglevel error -f lavfi -i sine=frequency=${hz}:duration=${sec} -ac 2 -ar 44100 ${d}/${file}`);
const F = { fallback: 300, sched: 500, live: 700, normal: 1000, forced: 1500 };
const normal = `${crypto.randomUUID()}.mp3`, forced = `${crypto.randomUUID()}.wav`;
tone("fallback.wav", F.fallback, 120); tone("sched.wav", F.sched, 60); tone(normal, F.normal, 10); tone(forced, F.forced, 3);
const normalShort = `${crypto.randomUUID()}.mp3`; tone(normalShort, F.normal, 3);
fs.writeFileSync(`${d}/ice.xml`, `<icecast><limits><sources>4</sources></limits><authentication><source-password>testpw</source-password><admin-password>x</admin-password></authentication>
<listen-socket><port>8097</port><bind-address>127.0.0.1</bind-address></listen-socket><security><chroot>0</chroot><changeowner><user>nobody</user><group>nogroup</group></changeowner></security>
<mount><mount-name>/pa</mount-name><hidden>1</hidden><public>0</public><authentication type="htpasswd"><option name="filename" value="${d}/pa.htpasswd"/><option name="allow_duplicate_users" value="0"/></authentication></mount>
<paths><basedir>/usr/share/icecast2</basedir><logdir>${d}</logdir><webroot>/usr/share/icecast2/web</webroot><adminroot>/usr/share/icecast2/admin</adminroot></paths><logging><errorlog>error.log</errorlog></logging></icecast>`);
fs.writeFileSync(`${d}/pa.htpasswd`, `pa:${crypto.createHash("md5").update("papass").digest("hex")}\n`);
fs.chmodSync(d, 0o777);

const procs: ChildProcess[] = [];
const run = (c: string, a: string[], env = {}) => { const p = spawn(c, a, { env: { ...process.env, ...env }, stdio: ["ignore", fs.openSync(`${d}/${c}${procs.length}.log`, "w"), "inherit"] }); procs.push(p); return p; };
Object.assign(process.env, { ANNOUNCEMENT_BACKEND: "liquidsoap", LIQUIDSOAP_CONTROL_URL: "http://127.0.0.1:8099", LIQUIDSOAP_CONTROL_TOKEN: "t0ken-for-tests-0123456789", DATA_DIR: d });
let failures = 0;
const check = (name: string, ok: boolean, info = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name} ${ok ? "" : info}`); if (!ok) failures++; };

// amplitude of each tone in a 0.5 s window starting `at` seconds before the end of the live capture
function levels(mount: string) {
  const raw = execSync(`ffmpeg -loglevel error -sseof -0.7 -i ${d}/${mount}.snap.mp3 -t 0.5 -ac 1 -ar 8000 -f s16le -`);
  const n = raw.length / 2;
  return Object.fromEntries(Object.entries(F).map(([k, hz]) => {
    let re = 0, im = 0;
    for (let i = 0; i < n; i++) { const v = raw.readInt16LE(i * 2) / 32768, w = (2 * Math.PI * hz * i) / 8000; re += v * Math.cos(w); im += v * Math.sin(w); }
    return [k, (2 * Math.hypot(re, im)) / n];
  })) as Record<keyof typeof F, number>;
}
// A fresh short listen, skipping Icecast's burst buffer, reflects what is on air now.
async function listen() {
  await sleep(1.5);
  for (const m of ["web", "pa"]) fs.copyFileSync(`${d}/${m}.mp3`, `${d}/${m}.snap.mp3`);
  return { web: levels("web"), pa: levels("pa") };
}
// Amplitude of one tone per window over the last `seconds` of a mount recording (window 0.25 s): the music level curve.
function curve(mount: string, hz: number, seconds: number, win = 0.25) {
  fs.copyFileSync(`${d}/${mount}.mp3`, `${d}/${mount}.trace.mp3`);
  const raw = execSync(`ffmpeg -loglevel error -sseof -${seconds} -i ${d}/${mount}.trace.mp3 -ac 1 -ar 8000 -f s16le -`, { maxBuffer: 1 << 27 });
  const w = Math.round(8000 * win), out: number[] = [];
  for (let o = 0; o + w <= raw.length / 2; o += w) {
    let re = 0, im = 0;
    for (let i = 0; i < w; i++) { const v = raw.readInt16LE((o + i) * 2) / 32768, ph = (2 * Math.PI * hz * (o + i)) / 8000; re += v * Math.cos(ph); im += v * Math.sin(ph); }
    out.push((2 * Math.hypot(re, im)) / w);
  }
  return out;
}
const on = (x: number) => x > 0.04, off = (x: number) => x < 0.008;

async function main() {
  run("icecast2", ["-c", `${d}/ice.xml`]); await sleep(1);
  let script = path.resolve("liquidsoap/test.liq"), extra: Record<string, string> = {};
  if (HARNESS === "azuracast") {
    // Real AzuraCast 0.23.7 runtime library (fetched, not vendored: AGPL) + the generated-config shape, see liquidsoap/test-azuracast.liq
    const rt = `${d}/az-runtime`; fs.mkdirSync(rt);
    for (const f of ["azuracast", "utilities", "crossfade"]) execSync(`curl -fsSL -o ${rt}/${f}.liq https://raw.githubusercontent.com/AzuraCast/AzuraCast/0.23.7/util/docker/stations/liquidsoap/${f}.liq`);
    script = `${d}/harness.liq`; fs.writeFileSync(script, fs.readFileSync("liquidsoap/test-azuracast.liq", "utf8").replace("__CR_AZ_RUNTIME__", rt).replace("__CR_ROUTING__", path.resolve("liquidsoap/cr-routing.liq")).replace("__CR_EMERGENCY__", path.resolve("liquidsoap/cr-emergency.liq"))); extra = { CR_AZ_RUNTIME: rt };
  }
  console.log(`harness: ${HARNESS}`);
  run("liquidsoap", [script], { CR_TEST_DIR: d, CR_AUDIO_DIR: `${d}/audio`, CR_CONTROL_TOKEN: "t0ken-for-tests-0123456789", ...extra });
  await sleep(12);
  const anon = await fetch("http://127.0.0.1:8097/pa").then((r) => r.status).catch(() => 0);
  check("PA mount refuses anonymous listeners", anon === 401, String(anon));
  run("curl", ["-sN", "-o", `${d}/web.mp3`, "http://127.0.0.1:8097/web"]);
  run("curl", ["-sN", "-u", "pa:papass", "-o", `${d}/pa.mp3`, "http://127.0.0.1:8097/pa"]);
  fs.mkdirSync(`${d}/audio`, { recursive: true });
  fs.copyFileSync(`${d}/${normal}`, `${d}/audio/${normal}`); fs.copyFileSync(`${d}/${normalShort}`, `${d}/audio/${normalShort}`); fs.copyFileSync(`${d}/${forced}`, `${d}/audio/${forced}`);
  const { backend } = await import("../src/lib/adapters/announcement");
  let id = 0;
  const send = async (file: string, destination: any, priority: any) => {
    const item = { id: ++id, created_at: new Date().toISOString(), destination, priority } as any;
    const r = await backend.dispatch(item, { filename: file } as any);
    check(`accepted ${priority} ${destination}`, r.accepted, r.message);
    return item;
  };

  let l = await listen();
  check("fallback on web, PA silent", on(l.web.fallback) && off(l.pa.fallback), JSON.stringify(l));
  const bad = await fetch("http://127.0.0.1:8099/status?item=1");
  check("no token rejected", bad.status === 401, String(bad.status));


  fs.writeFileSync(`${d}/sched.on`, "");
  await sleep(4); l = await listen();
  check("scheduled beats fallback", on(l.web.sched) && off(l.web.fallback), JSON.stringify(l.web));

  const dj = run("ffmpeg", ["-loglevel", "error", "-re", "-f", "lavfi", "-i", `sine=frequency=${F.live}`, "-ac", "2", "-f", "mp3", "-content_type", "audio/mpeg", "icecast://source:live@127.0.0.1:8098/live"]);
  await sleep(5); l = await listen();
  check("live beats scheduled", on(l.web.live) && off(l.web.sched), JSON.stringify(l.web));

  const liveBase = l.web.live; // the live (music) tone level on the web mount with no announcement playing
  const a = await send(normal, "WEB_ONLY", "normal");
  await sleep(3); l = await listen(); // the clip is held back 1 s (fade down), then plays
  // REPLACED assertion (was: on(normal) && live > 0.008 && live < normal/2 && off(pa.normal)). The old lower bound 0.008 assumed the
  // 20 percent ducking (0.2 x 0.125 = 0.025); at 5 percent the music tone is 0.006, below it. "Less than half" is kept and the
  // "still audible, not muted" part is now the separate, relative check below.
  check("normal ducks live on web only", on(l.web.normal) && l.web.live < l.web.normal / 2 && off(l.pa.normal), JSON.stringify(l));
  const ratio = l.web.live / liveBase;
  // Tolerance stated: 5 percent target, accepted 3.5..7 percent (about -29..-23 dB; mp3 coding and the 0.5 s window account for the spread).
  check(`ducked music is about 5 percent of normal (measured ${(ratio * 100).toFixed(1)} percent = ${(20 * Math.log10(ratio)).toFixed(1)} dB, accepted 3.5..7 percent)`, ratio > 0.035 && ratio < 0.07, JSON.stringify({ liveBase, live: l.web.live }));
  check("ducked music is still audible (not muted)", l.web.live > 0.002, String(l.web.live));
  check("not completed while playing", (await backend.poll!(a)).state === "waiting");

  const b = await send(forced, "BOTH", "priority");
  await sleep(0.5); l = await listen();
  check("forced replaces everything on web and PA", on(l.web.forced) && on(l.pa.forced) && off(l.web.normal) && off(l.web.live), JSON.stringify(l));
  await sleep(14); l = await listen();
  check("live restored", on(l.web.live) && off(l.web.forced) && off(l.pa.forced), JSON.stringify(l));
  check("forced completion confirmed", (await backend.poll!(b)).state === "done");
  check("interrupted normal completion confirmed", (await backend.poll!(a)).state === "done");

  // Fade down BEFORE the clip, fade up AFTER it, measured as a level curve of the music tone on the web mount (0.25 s windows).
  const baseLive = on(l.web.live) ? l.web.live : liveBase;
  const t0 = Date.now();
  const e = await send(normalShort, "WEB_ONLY", "normal");
  await sleep(14);
  const secs = Math.ceil((Date.now() - t0) / 1000) + 2;
  const mus = curve("web", F.live, secs).map((x) => x / baseLive), ann = curve("web", F.normal, secs);
  const start = ann.findIndex((x) => x > 0.04);
  const lo = Math.min(...mus.slice(start >= 0 ? start : 0));
  const iLow = mus.findIndex((x, i) => i >= Math.max(0, start - 8) && x < 0.1);
  check("announcement became audible in the recording", start >= 0, JSON.stringify(ann.map((x) => +x.toFixed(2))));
  check(`curve: music reaches about 5 percent during the clip (min ${(lo * 100).toFixed(1)} percent, accepted 3..8)`, lo > 0.03 && lo < 0.08, JSON.stringify(mus.map((x) => +x.toFixed(2))));
  // The first clip window can begin up to 0.25 s before the clip itself (window edge), so: music <= 20 percent there, and the fall began
  // at least 3 windows (0.75 s) before it (target: 1 s).
  const iFall = mus.findIndex((x, i) => i >= Math.max(0, start - 10) && x < 0.9);
  check(`curve: the fall starts BEFORE the clip is audible (music ${(mus[start] * 100).toFixed(0)} percent, accepted <= 20, fall began ${(start - iFall) * 0.25} s earlier, accepted >= 0.75)`, start >= 0 && mus[start] <= 0.2 && start - iFall >= 3, JSON.stringify(mus.map((x) => +x.toFixed(2))));
  const down = mus.slice(Math.max(0, start - 8), start + 1).filter((x) => x > 0.15 && x < 0.85).length;
  check(`curve: the fall is a fade, not a jump (${down} intermediate 0.25 s windows, at least 1)`, down >= 1, JSON.stringify(mus.map((x) => +x.toFixed(2))));
  const iEnd = ann.length - 1 - [...ann].reverse().findIndex((x) => x > 0.04); // last window with the clip
  const up = mus.slice(iEnd).filter((x) => x > 0.15 && x < 0.85).length;
  check(`curve: the rise is a fade, not a jump (${up} intermediate windows, at least 3 of the 2 s fade)`, up >= 3, JSON.stringify(mus.map((x) => +x.toFixed(2))));
  check(`curve: music is back to normal after the announcement (last window ${(mus[mus.length - 1] * 100).toFixed(0)} percent, accepted 90..110)`, mus[mus.length - 1] > 0.9 && mus[mus.length - 1] < 1.1, JSON.stringify(mus.map((x) => +x.toFixed(2))));
  console.log("music level curve (fraction of normal, 0.25 s windows):", mus.map((x) => x.toFixed(2)).join(" "), "| first window with the clip:", start, "| clip last window:", iEnd, "| fastest low:", iLow);
  check("short normal completion confirmed", (await backend.poll!(e)).state === "done");

  const c = await send(normal, "PA_ONLY", "normal");
  await sleep(2); l = await listen();
  check("PA_ONLY stays off web", on(l.pa.normal) && off(l.web.normal), JSON.stringify(l));
  await sleep(12);
  check("PA completion confirmed", (await backend.poll!(c)).state === "done");
  dj.kill();

  // Failure path against the real process: stop Liquidsoap, expect a clear refusal (nothing queued, nothing "broadcast").
  procs.find((p) => p.spawnfile === "liquidsoap")!.kill("SIGKILL");
  await sleep(1);
  const dead = { id: ++id, created_at: new Date().toISOString(), destination: "BOTH", priority: "normal" } as any;
  const r = await backend.dispatch(dead, { filename: normal } as any);
  check("dispatch refused with clear message when Liquidsoap is down", !r.accepted && /unreachable/.test(r.message) && /Not broadcast/.test(r.message), r.message);
  check("probe reports unreachable", (await backend.probe!()).reachable === false);
}
main().catch((e) => { console.error(e); failures++; }).finally(() => {
  procs.forEach((p) => p.kill("SIGKILL"));
  console.log(failures ? `${failures} FAILED, logs in ${d}` : "all routing checks passed");
  process.exit(failures ? 1 : 0);
});
