#!/usr/bin/env node
// Part 15 (third attempt): measure the music ducking in dB on a REAL mount, with scripts/mount-probe.mjs, on standalone Liquidsoap 2.4.5 + Icecast
// (liquidsoap/test.liq: a stand-in for AzuraCast's composed source; NOT AzuraCast). Also estimates the delay between the Liquidsoap output and what a
// web listener's player receives (Icecast burst buffer): the announcement tone is timestamped when the control port accepted it and when the probe
// first hears it on the web mount.
// Usage: node scripts/ducking-measure.mjs            (needs liquidsoap, icecast2, ffmpeg on PATH; takes about 70 s)
// Prints one JSON-ish summary at the end and exits 0 when the measured ducked level is within 3..8 percent of the full level.
import { spawn, execSync } from "node:child_process";
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import crypto from "node:crypto";
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
const d = fs.mkdtempSync(path.join(os.tmpdir(), "cr-duck-")); fs.chmodSync(d, 0o777);
const procs = [];
const run = (c, a, env = {}) => { const p = spawn(c, a, { env: { ...process.env, ...env }, stdio: ["ignore", fs.openSync(`${d}/${c}${procs.length}.log`, "w"), "inherit"] }); procs.push(p); return p; };
const stop = () => procs.forEach((p) => { try { p.kill("SIGKILL"); } catch { /* gone */ } });
const F = { music: 440, ann: 1000 };
const tone = (file, hz, sec) => execSync(`ffmpeg -loglevel error -f lavfi -i sine=frequency=${hz}:duration=${sec} -ac 2 -ar 44100 ${d}/${file}`);
tone("fallback.wav", F.music, 120); // the "music": a steady 440 Hz tone
const clip = `${crypto.randomUUID()}.wav`; tone(clip, F.ann, 4); fs.mkdirSync(`${d}/audio`); fs.copyFileSync(`${d}/${clip}`, `${d}/audio/${clip}`);
fs.writeFileSync(`${d}/ice.xml`, `<icecast><limits><sources>4</sources></limits><authentication><source-password>testpw</source-password><admin-password>x</admin-password></authentication>
<listen-socket><port>8097</port><bind-address>127.0.0.1</bind-address></listen-socket><security><chroot>0</chroot><changeowner><user>nobody</user><group>nogroup</group></changeowner></security>
<mount><mount-name>/pa</mount-name><hidden>1</hidden><public>0</public><authentication type="htpasswd"><option name="filename" value="${d}/pa.htpasswd"/></authentication></mount>
<paths><basedir>/usr/share/icecast2</basedir><logdir>${d}</logdir><webroot>/usr/share/icecast2/web</webroot><adminroot>/usr/share/icecast2/admin</adminroot></paths><logging><errorlog>error.log</errorlog></logging></icecast>`);
fs.writeFileSync(`${d}/pa.htpasswd`, `pa:${crypto.createHash("md5").update("papass").digest("hex")}\n`);
const TOKEN = "t0ken-for-tests-0123456789";
try {
  run("icecast2", ["-c", `${d}/ice.xml`]); await sleep(1);
  run("liquidsoap", [path.resolve("liquidsoap/test.liq")], { CR_TEST_DIR: d, CR_AUDIO_DIR: `${d}/audio`, CR_CONTROL_TOKEN: TOKEN });
  await sleep(12);
  const DUR = 26, announceAt = 8; // seconds into the recording
  const probe = spawn("node", ["scripts/mount-probe.mjs", "http://127.0.0.1:8097/web", "--seconds", String(DUR), "--win", "0.25", "--tones", `music=${F.music},ann=${F.ann}`], { stdio: ["ignore", "pipe", "inherit"] });
  let out = ""; const t0 = Date.now(); probe.stdout.on("data", (c) => { out += c; });
  await sleep(announceAt);
  const sentAt = Date.now();
  const r = await fetch(`http://127.0.0.1:8099/announce?${new URLSearchParams({ item: "9001", file: clip, dest: "WEB_ONLY", priority: "normal", duck: "5", down: "1", up: "2" })}`, { method: "POST", headers: { "x-cr-token": TOKEN, connection: "close" } });
  console.log("control port answered", r.status, (await r.text()).trim().slice(0, 60));
  await new Promise((res) => probe.on("close", res));
  // parse: "  12.25   -20.3   -25.1  -80.0  music" style rows: t, rms, per-tone dB..., present
  const rows = out.split("\n").map((l) => l.trim().split(/\s+/)).filter((c) => c.length >= 4 && /^[\d.]+$/.test(c[0])).map((c) => ({ t: Number(c[0]), rms: Number(c[1]), music: Number(c[2]), ann: Number(c[3]) }));
  if (rows.length < 20) throw new Error("probe produced too few rows:\n" + out.slice(0, 600));
  const base = rows.filter((r) => r.t < announceAt - 2).map((r) => r.music); const baseDb = base.reduce((a, b) => a + b, 0) / base.length;
  const annRows = rows.filter((r) => r.ann > -50 && r.ann > r.music - 6);                       // windows where the announcement tone is clearly present
  const annStart = annRows[0]?.t, annEnd = annRows[annRows.length - 1]?.t;
  const during = rows.filter((r) => annStart !== undefined && r.t >= annStart + 0.5 && r.t <= annEnd - 0.25).map((r) => r.music);
  const duckDb = during.length ? Math.min(...during) : NaN, duckAvg = during.length ? during.reduce((a, b) => a + b, 0) / during.length : NaN;
  const after = rows.filter((r) => annEnd !== undefined && r.t >= annEnd + 4).map((r) => r.music); const afterDb = after.length ? after.reduce((a, b) => a + b, 0) / after.length : NaN;
  const before = rows.filter((r) => annStart !== undefined && r.t < annStart && r.t > announceAt - 1);
  const fallStart = before.find((r) => r.music < baseDb - 3)?.t;                               // first window clearly below the full level
  const rise = rows.filter((r) => annEnd !== undefined && r.t > annEnd).find((r) => r.music > baseDb - 3)?.t;
  const percent = (db) => 100 * Math.pow(10, (db - baseDb) / 20);
  const sum = { fullLevelDb: +baseDb.toFixed(1), duckedDb: +duckAvg.toFixed(1), duckedPercentOfFull: +percent(duckAvg).toFixed(1), duckedRelativeDb: +(duckAvg - baseDb).toFixed(1), afterPercentOfFull: +percent(afterDb).toFixed(1),
    announcementHeardAtS: annStart, announcementEndsAtS: annEnd, musicStartsFallingAtS: fallStart ?? null, musicBackWithin3dBAtS: rise ?? null,
    // delay a web listener sees: control port accepted at (sentAt - probe start); the web mount carried the first announcement window at annStart
    controlSentAtS: +((sentAt - t0) / 1000).toFixed(2), webMountDelayAfterSendS: annStart !== undefined ? +(annStart - (sentAt - t0) / 1000).toFixed(2) : null };
  console.log(JSON.stringify(sum, null, 1));
  const ok = Number.isFinite(sum.duckedPercentOfFull) && sum.duckedPercentOfFull >= 3 && sum.duckedPercentOfFull <= 8 && sum.afterPercentOfFull > 90 && sum.afterPercentOfFull < 110;
  console.log(ok ? "OK: ducked level 3..8 percent of full, back to 90..110 percent afterwards" : "NOT OK: outside the expected range");
  fs.writeFileSync("/tmp/ducking-probe.txt", out);
  stop(); process.exit(ok ? 0 : 1);
} catch (e) { console.error(String(e.message ?? e)); stop(); process.exit(1); }
