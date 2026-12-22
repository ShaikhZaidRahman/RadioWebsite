#!/usr/bin/env node
// Records a stream with ffmpeg and prints, per window, the level (RMS, dBFS) and which test tones are present.
// Used by docs/FIRST_DEPLOY_RUNBOOK.md to measure ducking / forced replace / live restore on a real mount.
// Usage: node scripts/mount-probe.mjs <stream-url> [--seconds 30] [--win 0.5] [--tones base=440,dj=220,ann=1000]
// A tone counts as "present" when its Goertzel energy is within 20 dB of the strongest tone seen in that window and above -60 dBFS.
// Output: one line per window, then (with --json) nothing else. Needs ffmpeg on PATH. Does not need anything from the app.
import { spawn } from "node:child_process";
const a = process.argv.slice(2);
const url = a.find((x) => !x.startsWith("--"));
const opt = (k, d) => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : d; };
if (!url) { console.error("usage: node scripts/mount-probe.mjs <stream-url> [--seconds 30] [--win 0.5] [--tones base=440,dj=220,ann=1000]"); process.exit(2); }
const seconds = Number(opt("seconds", "30")), win = Number(opt("win", "0.5"));
const tones = Object.fromEntries(opt("tones", "base=440,dj=220,ann=1000").split(",").map((p) => { const [n, f] = p.split("="); return [n, Number(f)]; }));
const SR = 44100, N = Math.round(SR * win);
if (!(seconds > 0 && win > 0.05) || Object.values(tones).some((f) => !(f > 20 && f < 20000))) { console.error("bad --seconds/--win/--tones"); process.exit(2); }

const goertzel = (x, f) => { const w = 2 * Math.PI * f / SR, c = 2 * Math.cos(w); let s1 = 0, s2 = 0; for (let i = 0; i < x.length; i++) { const s = x[i] + c * s1 - s2; s2 = s1; s1 = s; } const p = (s1 * s1 + s2 * s2 - c * s1 * s2) / (x.length * x.length) * 4 / 2; return p; }; // mean-square power of that tone
const db = (p) => (p > 1e-12 ? 10 * Math.log10(p) : -120);

const ff = spawn("ffmpeg", ["-loglevel", "error", "-t", String(seconds), "-i", url, "-ac", "1", "-ar", String(SR), "-f", "s16le", "-"], { stdio: ["ignore", "pipe", "inherit"] });
let buf = Buffer.alloc(0), idx = 0, bytes = 0;
console.log(`probing ${url.replace(/\/\/[^@/]*@/, "//***@")} for ${seconds}s, window ${win}s, tones ${JSON.stringify(tones)}`);
console.log("   t(s)   rms(dBFS)  " + Object.keys(tones).map((n) => n.padEnd(9)).join("") + " present");
ff.stdout.on("data", (d) => {
  bytes += d.length; buf = Buffer.concat([buf, d]);
  while (buf.length >= N * 2) {
    const x = new Float64Array(N); for (let i = 0; i < N; i++) x[i] = buf.readInt16LE(i * 2) / 32768; buf = buf.subarray(N * 2);
    const rms = db(x.reduce((s, v) => s + v * v, 0) / N);
    const per = Object.entries(tones).map(([n, f]) => [n, db(goertzel(x, f))]);
    const top = Math.max(...per.map(([, v]) => v));
    const present = per.filter(([, v]) => v > -60 && v > top - 20).map(([n]) => n).join("+") || (rms < -70 ? "silence" : "other");
    console.log(`${(idx++ * win).toFixed(1).padStart(7)} ${rms.toFixed(1).padStart(10)}  ` + per.map(([, v]) => v.toFixed(1).padEnd(9)).join("") + " " + present);
  }
});
ff.on("close", (code) => { if (!bytes) { console.error("no audio received: wrong URL, mount offline, or authentication needed"); process.exit(1); } process.exit(code === 0 || code === null ? 0 : 1); });
