// Run: npm run test:live-mic:harbor (needs liquidsoap 2.4.x and ffmpeg). The desk microphone against Liquidsoap input.harbor, the server AzuraCast
// uses for its streamer (DJ) port. The audio is a generated 700 Hz tone in webm/opus, not a real microphone; NOT an AzuraCast installation.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const d = fs.mkdtempSync(path.join(os.tmpdir(), "cr-harbor-"));
const port = 18005;
Object.assign(process.env, { DATA_DIR: d, LIVE_SOURCE_HOST: "127.0.0.1", LIVE_SOURCE_PORT: String(port), LIVE_SOURCE_USER: "dj", LIVE_SOURCE_PASSWORD: "harbor-pw" });
delete process.env.DATABASE_URL;
let pass = 0, fail = 0;
const ok = (c: boolean, m: string, x?: unknown) => { if (c) { pass++; console.log("ok - " + m); } else { fail++; console.log("FAIL - " + m, x ?? ""); } };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const { startMic, writeChunk, stopMic, micStatus } = await import("../src/lib/liveMic");
  const liq = path.join(d, "h.liq"), out = path.join(d, "out.wav");
  fs.writeFileSync(liq, `settings.init.allow_root.set(true)
live = input.harbor("/", port=${port}, user="dj", password="harbor-pw", buffer=0.5)
output.file(%wav, "${out}", fallback(track_sensitive=false, [live, blank()]))
`);
  const srv = spawn("liquidsoap", [liq], { stdio: ["ignore", "pipe", "pipe"] });
  let log = ""; srv.stdout.on("data", (b) => { log += b; }); srv.stderr.on("data", (b) => { log += b; });
  try {
    await sleep(5000);
    const webm = path.join(d, "tone.webm");
    spawnSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=700:duration=8", "-c:a", "libopus", "-f", "webm", webm]);
    const audio = fs.readFileSync(webm), step = Math.ceil(audio.length / 32);

    process.env.LIVE_SOURCE_PASSWORD = "wrong-pw";
    const bad = await startMic({ id: 1, displayName: "T" }).then(() => "started", (e: Error) => e.message);
    ok(/refused the user name or password/.test(bad) && !micStatus().active, "a wrong password is refused", bad);
    process.env.LIVE_SOURCE_PASSWORD = "harbor-pw";

    const { id } = await startMic({ id: 1, displayName: "T" });
    ok(micStatus().active, "harbor accepts the source connection");
    for (let i = 0; i < audio.length; i += step) { writeChunk(id, 1, audio.subarray(i, i + step)); await sleep(250); }
    await sleep(2000);
    ok(micStatus().active, "the connection stays up while audio is sent");
    const r = await stopMic("T", "test");
    ok(!!r && !micStatus().active, "stop ends the session");
    await sleep(2000);
  } finally { srv.kill("SIGINT"); await sleep(3000); srv.kill("SIGKILL"); }

  // the only sound source is the tone, so what is not silent in the narrow band around 700 Hz is the tone
  const m = spawnSync("ffmpeg", ["-hide_banner", "-i", out, "-af", "bandpass=f=700:w=100,silencedetect=noise=-35dB:d=0.5", "-f", "null", "-"], { encoding: "utf8" }).stderr;
  const total = /Duration: (\d+):(\d+):([\d.]+)/.exec(m), length = total ? +total[1] * 3600 + +total[2] * 60 + +total[3] : 0;
  const silent = [...m.matchAll(/silence_duration: ([\d.]+)/g)].reduce((n, x) => n + Number(x[1]), 0), seconds = Math.max(0, length - silent);
  ok(seconds > 4, `the tone is in Liquidsoap's output (${seconds.toFixed(1)} s of 8 s sent)`, log.slice(-1500));
  fs.rmSync(d, { recursive: true, force: true });
  console.log(`\n${pass}/${pass + fail} checks passed`);
  process.exit(fail ? 1 : 0);
}
void main();
