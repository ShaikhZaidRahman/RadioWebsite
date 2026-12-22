/**
 * Microphone of the person at the Control Room desk -> AzuraCast streamer (DJ) port.
 *   browser (MediaRecorder, webm/opus, 250 ms slices) -> POST /api/live/chunk (in order) -> ffmpeg (decode, MP3 128k) -> a raw Icecast "PUT" source
 *   connection (the same protocol BUTT and Mixxx use) to LIVE_SOURCE_HOST:LIVE_SOURCE_PORT.
 * The streamer password is read from LIVE_SOURCE_PASSWORD (server-side only). It is NOT passed to ffmpeg (a command line is visible to other users
 * of the machine): ffmpeg only encodes, this module opens the source socket itself. One session at a time, held in memory of THIS process
 * (run one app process; a second process would not see the first one's session). A session ends on stop, after LIVE_MIC_IDLE_SEC (default 10)
 * without audio, after LIVE_MIC_MAX_MINUTES (default 240), or when ffmpeg or the connection dies; every end is written to the activity log.
 */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import crypto from "node:crypto";
import net from "node:net";
import tls from "node:tls";
import { storage } from "./adapters/storage";
import { HttpError } from "./http";
import { liveSourceInfo } from "./liveSource";

export interface MicConfig { ready: boolean; reason: string | null; host: string | null; port: number | null; mount: string; user: string | null; password: string | null; tls: boolean; idleSec: number; maxMinutes: number }

const intIn = (v: string | undefined, d: number, lo: number, hi: number) => { const n = Number(v); return Number.isInteger(n) && n >= lo && n <= hi ? n : d; };

export function micConfig(env: Record<string, string | undefined> = process.env): MicConfig {
  const i = liveSourceInfo(env);
  const user = (env.LIVE_SOURCE_USER ?? "").trim() || null, password = env.LIVE_SOURCE_PASSWORD ?? "";
  const missing = [i.host === null && "LIVE_SOURCE_HOST", i.port === null && "LIVE_SOURCE_PORT", !user && "LIVE_SOURCE_USER", !password && "LIVE_SOURCE_PASSWORD"].filter(Boolean) as string[];
  return {
    ready: missing.length === 0, reason: missing.length ? `Not set up: ${missing.join(", ")} in cr/.env.local (then restart).` : null,
    host: i.host, port: i.port, mount: i.mount ?? "/", user, password: password || null,
    tls: /^(1|true|yes)$/i.test((env.LIVE_SOURCE_TLS ?? "").trim()),
    idleSec: intIn(env.LIVE_MIC_IDLE_SEC, 10, 3, 120), maxMinutes: intIn(env.LIVE_MIC_MAX_MINUTES, 240, 1, 1440),
  };
}

interface Session { id: string; userId: number; name: string; startedAt: number; lastChunk: number; bytes: number; ff: ChildProcessWithoutNullStreams; sock: net.Socket; ending: boolean; timers: NodeJS.Timeout[] }
const G = globalThis as unknown as { __crLiveMic?: { s: Session | null } };
const state = (G.__crLiveMic ??= { s: null });

export const MAX_CHUNK_BYTES = 512 * 1024;

export function micStatus() {
  const s = state.s;
  return { active: !!s, by: s?.name ?? null, since: s ? new Date(s.startedAt).toISOString() : null, userId: s?.userId ?? null, sessionId: s?.id ?? null };
}

function sourceConnect(c: MicConfig): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const sock = (c.tls ? tls.connect({ host: c.host!, port: c.port!, servername: c.host! }) : net.connect({ host: c.host!, port: c.port! })) as net.Socket;
    let done = false, buf = "";
    const fail = (m: string) => { if (done) return; done = true; sock.destroy(); reject(new HttpError(502, m)); };
    const timer = setTimeout(() => fail("The streamer port did not answer in 8 seconds."), 8000);
    sock.setNoDelay(true);
    sock.once("error", (e) => fail(`Could not connect to the streamer port (${(e as NodeJS.ErrnoException).code ?? "error"}).`));
    sock.once("close", () => fail("The streamer port closed the connection."));
    sock.once(c.tls ? "secureConnect" : "connect", () => {
      const auth = Buffer.from(`${c.user}:${c.password}`).toString("base64");
      sock.write([`PUT ${c.mount} HTTP/1.1`, `Host: ${c.host}:${c.port}`, `Authorization: Basic ${auth}`, "User-Agent: ilead-control-room", "Content-Type: audio/mpeg",
        "ice-name: Control Room microphone", "ice-public: 0", "Expect: 100-continue", "", ""].join("\r\n"));
    });
    sock.on("data", (d) => {
      if (done) return;
      buf += d.toString("latin1"); const line = buf.split("\r\n")[0];
      if (!buf.includes("\r\n")) return;
      const m = /^HTTP\/1\.[01] (\d{3})/.exec(line);
      if (m && (m[1] === "100" || m[1] === "200")) { done = true; clearTimeout(timer); sock.removeAllListeners("close"); sock.removeAllListeners("error"); sock.removeAllListeners("data"); resolve(sock); }
      else fail(m && (m[1] === "401" || m[1] === "403") ? "The streamer port refused the user name or password." : `The streamer port answered ${m ? m[1] : "something unexpected"}.`);
    });
  });
}

export async function startMic(user: { id: number; displayName: string }): Promise<{ id: string }> {
  const c = micConfig();
  if (!c.ready) throw new HttpError(503, c.reason ?? "The microphone is not set up.");
  if (state.s) throw new HttpError(409, `The microphone is already in use by ${state.s.name}.`);
  const reservation = {} as Session; state.s = reservation; // blocks a second start while the connection is being opened
  let sock: net.Socket;
  try { sock = await sourceConnect(c); } catch (e) { state.s = null; throw e; }
  const ff = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-fflags", "nobuffer", "-probesize", "32768", "-analyzeduration", "0", "-i", "pipe:0",
    "-vn", "-ac", "2", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "128k", "-write_xing", "0", "-flush_packets", "1", "-f", "mp3", "pipe:1"], { stdio: ["pipe", "pipe", "pipe"] });
  const now = Date.now();
  const s: Session = { id: crypto.randomBytes(16).toString("hex"), userId: user.id, name: user.displayName, startedAt: now, lastChunk: now, bytes: 0, ff, sock, ending: false, timers: [] };
  state.s = s;
  ff.stdout.on("data", (d: Buffer) => { if (!sock.destroyed) sock.write(d); });
  ff.stdin.on("error", () => { /* ffmpeg gone: handled by the close event */ });
  let err = ""; ff.stderr.on("data", (d: Buffer) => { err = (err + d.toString()).slice(-400); });
  ff.once("error", (e) => { void endSession(s, "failed", `ffmpeg could not start (${(e as NodeJS.ErrnoException).code ?? "error"}). Is ffmpeg installed on the Control Room machine?`); });
  ff.once("close", () => { void endSession(s, "failed", `the audio encoder stopped${err ? `: ${err.replace(/\s+/g, " ").slice(0, 160)}` : ""}`); });
  sock.once("close", () => { void endSession(s, "failed", "the connection to the streamer port was lost"); });
  sock.on("error", () => { /* followed by close */ });
  s.timers.push(setInterval(() => { if (Date.now() - s.lastChunk > c.idleSec * 1000) void endSession(s, "success", `no audio received for ${c.idleSec} s, so the microphone was switched off`); }, 1000));
  s.timers.push(setTimeout(() => { void endSession(s, "success", `the ${c.maxMinutes} minute limit was reached`); }, c.maxMinutes * 60_000));
  s.timers.forEach((t) => t.unref());
  return { id: s.id };
}

export function writeChunk(sessionId: string, userId: number, data: Buffer): void {
  const s = state.s;
  if (!s || !s.id || s.id !== sessionId) throw new HttpError(409, "The microphone is not on.");
  if (s.userId !== userId) throw new HttpError(403, "This microphone session belongs to someone else.");
  if (data.length === 0 || data.length > MAX_CHUNK_BYTES) throw new HttpError(400, "Bad audio chunk size.");
  s.lastChunk = Date.now(); s.bytes += data.length;
  if (!s.ff.stdin.destroyed) s.ff.stdin.write(data);
}

async function endSession(s: Session, status: "success" | "failed", why: string, who?: string): Promise<{ seconds: number; bytes: number } | null> {
  if (s.ending || state.s !== s) return null;
  s.ending = true; state.s = null;
  s.timers.forEach((t) => { clearInterval(t); clearTimeout(t); });
  try { s.ff.stdin.end(); } catch { /* closed */ }
  setTimeout(() => { try { s.ff.kill("SIGKILL"); } catch { /* gone */ } }, 1500).unref();
  try { s.sock.end(); setTimeout(() => s.sock.destroy(), 1000).unref(); } catch { /* closed */ }
  const seconds = Math.round((Date.now() - s.startedAt) / 1000);
  try { await storage.addLog({ operator: who ?? s.name, action: "live_mic_stop", title: "Microphone", status, detail: `${why} | on air ${seconds} s, ${Math.round(s.bytes / 1024)} KB received from the browser` }); } catch (e) { console.error("live mic log failed", e); }
  return { seconds, bytes: s.bytes };
}

/** Normal stop by the person (or an administrator taking over). Returns null when nothing was on. */
export async function stopMic(by: string, why = "switched off"): Promise<{ seconds: number; bytes: number } | null> {
  const s = state.s; if (!s || !s.id) return null;
  return endSession(s, "success", why, by);
}
