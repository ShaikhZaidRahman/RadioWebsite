// Piper TTS through the REAL adapter and a REAL `next start` process (needs `npm run build` first).
// Needs: PIPER_BIN (the `piper` command from `pip install piper-tts`) and PIPER_MODEL_DIR (folder with <name>.onnx AND <name>.onnx.json).
// Exit 2 = SKIPPED (not passed) when either is missing. CR_TEST_DB=sqlite (default) | postgres. Run: npm run test:piper
// What it proves: adapter status/synthesize with every voice in the folder, error paths, a signal check that the audio is speech-like and the demo
// tone is not, then through the app: preview -> operator cannot approve -> administrator approves -> operator announces (SIMULATED backend).
// What it does NOT prove: that the words are intelligible or correct (no speech recogniser was available: a person must listen), anything on
// AzuraCast, a real PA or a venue. The signal check is a heuristic (share of frames with sound and how much the loudness varies; thresholds calibrated on 2 Piper voices vs the demo tone, 0.8/0.65), not a transcript.
import fs from "fs"; import os from "os"; import path from "path"; import crypto from "crypto";
import { spawn, ChildProcess } from "child_process";
import { setupTestDb } from "./testdb";

const BIN = process.env.PIPER_BIN || "", DIR = process.env.PIPER_MODEL_DIR || "";
if (!BIN || !DIR || !fs.existsSync(BIN) || !fs.existsSync(DIR) || !fs.readdirSync(DIR).some((f) => f.endsWith(".onnx"))) {
  console.error("SKIPPED (not passed): set PIPER_BIN and PIPER_MODEL_DIR (a folder with .onnx + .onnx.json voices)"); process.exit(2);
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-piper-"));
process.env.DATA_DIR = tmp; process.env.SEED_DEMO_DATA = "false"; process.env.TTS_ENGINE = "piper";
const SECRET = crypto.randomBytes(32).toString("hex"), PW = "Correct-horse-battery-1";
let n = 0;
const ok = (c: unknown, m: string, extra = "") => { if (!c) throw new Error("FAIL: " + m + (extra ? "  -> " + extra : "")); n++; console.log("ok -", m); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const kids: ChildProcess[] = [];
const kill = () => kids.forEach((k) => { try { process.kill(-k.pid!, "SIGKILL"); } catch { /* gone */ } });

const HI_LONG = "नमस्ते, यह कॉलेज रेडियो है। कृपया ध्यान दें, कार्यक्रम पाँच मिनट में शुरू होगा।";
const HI_SHORT = "नमस्ते।";

/** Frame statistics of a 16-bit PCM mono WAV. voiced = frames with at least 10% of the peak frame energy. */
function analyse(wav: Buffer) {
  const sr = wav.readUInt32LE(24); const ch = wav.readUInt16LE(22); const bits = wav.readUInt16LE(34);
  let off = 12, dataAt = -1, dataLen = 0;
  while (off + 8 <= wav.length) { const id = wav.toString("ascii", off, off + 4), len = wav.readUInt32LE(off + 4); if (id === "data") { dataAt = off + 8; dataLen = Math.min(len, wav.length - dataAt); break; } off += 8 + len + (len % 2); }
  const samples = new Int16Array(wav.buffer.slice(wav.byteOffset + dataAt, wav.byteOffset + dataAt + dataLen - (dataLen % 2)));
  const fr = Math.floor(sr * 0.025); const rms: number[] = [], zcr: number[] = [];
  for (let i = 0; i + fr <= samples.length; i += fr) {
    let e = 0, z = 0; for (let k = 0; k < fr; k++) { const s = samples[i + k]; e += s * s; if (k && (s < 0) !== (samples[i + k - 1] < 0)) z++; }
    rms.push(Math.sqrt(e / fr)); zcr.push(z / fr);
  }
  let mx = 0; for (const r of rms) if (r > mx) mx = r; const voicedIdx = rms.map((r, i) => (r > mx * 0.1 ? i : -1)).filter((i) => i >= 0);
  const z = voicedIdx.map((i) => zcr[i]).sort((a, b) => a - b);
  const mean = rms.reduce((a, b) => a + b, 0) / rms.length; const sd = Math.sqrt(rms.reduce((a, b) => a + (b - mean) ** 2, 0) / rms.length);
  return { sr, ch, bits, dur: samples.length / sr, voicedPct: voicedIdx.length / rms.length, rmsCv: sd / mean, zcrSpread: z.length ? z[Math.floor(z.length * 0.9)] - z[Math.floor(z.length * 0.1)] : 0 };
}
const speechLike = (a: ReturnType<typeof analyse>) => a.voicedPct > 0.35 && a.voicedPct < 0.8 && a.rmsCv > 0.65;

function serve(port: number, extra: Record<string, string>) {
  const log = path.join(tmp, `next-${port}.log`);
  const c = spawn(path.resolve("node_modules/.bin/next"), ["start", "-p", String(port)], {
    env: { ...process.env, NODE_ENV: "production", SESSION_SECRET: SECRET, WORKER_TICK_MS: "300", ...extra }, detached: true, stdio: ["ignore", fs.openSync(log, "w"), fs.openSync(log, "a")] });
  kids.push(c); return { c, log, url: `http://127.0.0.1:${port}` };
}
async function ready(url: string, ms = 30_000) { const t = Date.now(); while (Date.now() - t < ms) { try { if ((await fetch(url + "/login")).status === 200) return true; } catch { /* not up */ } await sleep(300); } return false; }
async function call(base: string, method: string, p: string, body?: unknown, cookie = "") {
  const r = await fetch(base + p, { method, redirect: "manual", headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}), ...(method !== "GET" ? { origin: base } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const buf = Buffer.from(await r.arrayBuffer()); let json: any = null; try { json = JSON.parse(buf.toString("utf8")); } catch { /* not json */ }
  return { status: r.status, json, buf, type: r.headers.get("content-type") ?? "", cookie: (r.headers.get("set-cookie") ?? "").split(";")[0] };
}

async function main() {
  const testDb = await setupTestDb(tmp);
  const voices = fs.readdirSync(DIR).filter((f) => f.endsWith(".onnx"));
  console.log(`Piper test, database ${testDb.kind}, voices: ${voices.join(", ")}`);

  // ---------- A. the real adapter, in this process ----------
  const { tts } = await import("../src/lib/adapters/tts");
  const { HttpError } = await import("../src/lib/http");
  const st = tts.status();
  ok(st.available && st.engine === "piper" && !st.simulated && st.voices.length === voices.length, "status(): Piper available, not simulated, one entry per .onnx in the folder", JSON.stringify(st));
  const wavs: Record<string, Buffer> = {};
  for (const v of st.voices) {
    const t0 = Date.now(); const r = await tts.synthesize(HI_LONG, v.id); wavs[v.id] = r.audio; const a = analyse(r.audio);
    ok(r.audio.toString("ascii", 0, 4) === "RIFF" && r.audio.toString("ascii", 8, 12) === "WAVE" && a.sr === 22050 && a.ch === 1 && a.bits === 16, `${v.label}: real WAV, 22050 Hz mono 16-bit (${Date.now() - t0} ms)`);
    ok(r.simulated === false && r.durationSec! > 3 && r.durationSec! < 15 && Math.abs(r.durationSec! - a.dur) < 0.1, `${v.label}: duration ${r.durationSec?.toFixed(2)} s is plausible for the Hindi sentence and matches the samples`);
    ok(speechLike(a), `${v.label}: audio looks like speech (voiced ${(a.voicedPct * 100).toFixed(0)}%, loudness variation ${a.rmsCv.toFixed(2)})`, JSON.stringify(a));
    const s = await tts.synthesize(HI_SHORT, v.id);
    ok(s.durationSec! > 0.3 && s.durationSec! < r.durationSec! / 2, `${v.label}: a shorter text gives a clearly shorter clip (${s.durationSec?.toFixed(2)} s vs ${r.durationSec?.toFixed(2)} s)`);
    const en = await tts.synthesize("Welcome to college radio. The next programme starts in five minutes.", v.id);
    ok(en.durationSec! > 1.5, `${v.label}: English text also synthesises (${en.durationSec?.toFixed(2)} s; pronunciation by a Hindi voice is not judged)`);
  }
  if (st.voices.length > 1) { const ids = st.voices.map((v) => v.id); ok(!wavs[ids[0]].equals(wavs[ids[1]]), "two voices give different audio for the same text"); }
  // control: the demo tone engine must NOT pass the same speech check
  const { toneSequence, textToNotes } = await import("../src/lib/wav");
  ok(!speechLike(analyse(toneSequence(textToNotes(HI_LONG)))), "control: the demo tone melody does NOT pass the speech check (so the check can tell them apart)");
  // error paths
  const bad = async (fn: () => Promise<unknown>) => { try { await fn(); return 0; } catch (e) { return e instanceof HttpError ? e.status : -1; } };
  ok(await bad(() => tts.synthesize(HI_SHORT, "no-such-voice.onnx")) === 400, "unknown voice -> HTTP 400");
  ok(await bad(() => tts.synthesize(HI_SHORT, "../../etc/passwd")) === 400, "voice name that is a path -> 400 (only names from the folder are accepted)");
  const noJson = fs.mkdtempSync(path.join(tmp, "nojson-")); fs.symlinkSync(path.join(DIR, voices[0]), path.join(noJson, "x.onnx"));
  const cfg = await import("../src/lib/config"); const keep = cfg.config.piperModelDir; (cfg.config as any).piperModelDir = noJson;
  ok(await bad(() => tts.synthesize(HI_SHORT, "x.onnx")) === 500, "voice without its .onnx.json -> HTTP 500 'Piper failed' (the setup mistake is reported, not hidden)");
  (cfg.config as any).piperModelDir = fs.mkdtempSync(path.join(tmp, "empty-"));
  ok(await bad(() => tts.synthesize(HI_SHORT, voices[0])) === 503 && !tts.status().available, "empty model folder -> status unavailable, synthesize 503");
  (cfg.config as any).piperModelDir = keep;
  const tmpLeft = fs.readdirSync(os.tmpdir()).filter((f) => /^piper-.*\.wav$/.test(f));
  ok(tmpLeft.length === 0, "no temporary piper-*.wav files are left behind", tmpLeft.join(","));

  // ---------- B. through the app (production server, SIMULATED backend) ----------
  const { storage } = await import("../src/lib/adapters/storage"); const { hashPassword } = await import("../src/lib/crypto");
  for (const [u, role] of [["pipadmin", "admin"], ["pipop", "operator"]] as const) await storage.createUser({ username: u, display_name: u, role, password_hash: hashPassword(PW) });
  const { closeDb } = await import("../src/lib/db"); await closeDb();
  const A = serve(4600 + Math.floor(Math.random() * 300), { WORKER_MODE: "embedded", TTS_ENGINE: "piper", PIPER_BIN: BIN, PIPER_MODEL_DIR: DIR });
  ok(await ready(A.url), "production server started with TTS_ENGINE=piper");
  const adm = await call(A.url, "POST", "/api/auth/login", { username: "pipadmin", password: PW });
  const op = await call(A.url, "POST", "/api/auth/login", { username: "pipop", password: PW });
  ok(adm.status === 200 && op.status === 200, "administrator and operator sign in");
  const ts = await call(A.url, "GET", "/api/tts", undefined, op.cookie);
  ok(ts.status === 200 && ts.json.status.engine === "piper" && ts.json.status.available && ts.json.status.simulated === false, "GET /api/tts: engine piper, available, not simulated");
  const voice = ts.json.status.voices[0].id;
  const pv = await call(A.url, "POST", "/api/tts", { text: HI_LONG, voice }, op.cookie);
  ok(pv.status === 200 && pv.json.simulated === false && pv.json.durationSec > 3 && !!pv.json.previewId, "operator preview: 200, simulated false, duration > 3 s", JSON.stringify(pv.json));
  const au = await call(A.url, "GET", `/api/tts/${pv.json.previewId}`, undefined, op.cookie);
  ok(au.status === 200 && /audio\/wav/.test(au.type) && speechLike(analyse(au.buf)), "preview audio is served as audio/wav and is speech-like");
  ok((await call(A.url, "POST", "/api/tts", { text: HI_LONG, voice: "nope.onnx" }, op.cookie)).status === 400, "preview with an unknown voice -> 400");
  ok((await call(A.url, "POST", `/api/tts/${pv.json.previewId}`, { title: "Programme notice", category: "General", text: HI_LONG }, op.cookie)).status === 403, "operator cannot approve (403)");
  ok((await call(A.url, "POST", `/api/tts/${pv.json.previewId}`, { title: "Programme notice", category: "General", text: HI_LONG })).status === 401, "no session cannot approve (401)");
  const ap = await call(A.url, "POST", `/api/tts/${pv.json.previewId}`, { title: "Programme notice", category: "General", text: HI_LONG }, adm.cookie);
  ok(ap.status === 201 && ap.json.announcement.status === "active" && ap.json.announcement.source === "tts" && ap.json.announcement.mime === "audio/wav", "administrator approves: 201, ACTIVE library announcement, source tts, audio/wav");
  ok((await call(A.url, "POST", `/api/tts/${pv.json.previewId}`, { title: "again", category: "General" }, adm.cookie)).status === 404, "the preview is consumed: approving it again -> 404");
  const annId = ap.json.announcement.id;
  const tr = await call(A.url, "POST", "/api/queue", { announcementId: annId, destination: "WEB_ONLY", priority: "normal" }, op.cookie);
  ok(tr.status === 201, "operator announces the approved clip (201)");
  let item: any = null; for (let i = 0; i < 40; i++) { await sleep(250); item = await call(A.url, "GET", "/api/queue", undefined, op.cookie); const it = (item.json?.items ?? item.json?.queue ?? []).find((x: any) => x.id === tr.json.item.id); if (it?.status === "completed") { item = it; break; } }
  ok(item?.status === "completed" && /Simulated/.test(item.result ?? "") && /Nothing was broadcast/.test(item.result ?? ""), "the worker completes it; the result says SIMULATED / nothing was broadcast (no real engine was involved)", JSON.stringify(item).slice(0, 300));
  const lg = await call(A.url, "GET", "/api/logs", undefined, adm.cookie);
  const acts = (lg.json.logs as any[]).map((l) => `${l.action}:${l.status}`);
  ok(acts.includes("tts_preview:success") && acts.includes("tts_approve:success") && acts.includes("trigger:queued"), "audit log has tts_preview, tts_approve and the trigger");
  ok((lg.json.logs as any[]).some((l) => l.action === "tts_preview" && l.detail === "Piper preview") && !(lg.json.logs as any[]).some((l) => /not speech/.test(l.detail ?? "")), "the log says 'Piper preview' (not the demo-tone wording)");
  const lib = await storage.getAnnouncement(annId); const p = lib && storage.audioPath(lib.filename);
  ok(!!p && fs.existsSync(p) && speechLike(analyse(fs.readFileSync(p))), "the library file on disk is the Piper speech");
  await closeDb();
  console.log(`\nall ${n} Piper checks passed (${testDb.kind}; real Piper, SIMULATED announcement backend; intelligibility NOT judged by this test)`);
  return testDb;
}
let cleanup: (() => Promise<void>) | null = null;
main().then(async (t) => { cleanup = t.cleanup; kill(); await t.cleanup(); process.exit(0); }).catch(async (e) => { console.error(e.message ?? e); kill(); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* */ } process.exit(1); });
