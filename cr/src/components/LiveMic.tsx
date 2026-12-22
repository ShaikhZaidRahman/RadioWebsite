"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { api, usePoll } from "@/lib/client";
import { ConfirmationDialog } from "./ConfirmationDialog";
import { Spinner } from "./Spinner";
import { useNotify } from "./NotificationSystem";

interface MicStatus { ready: boolean; reason: string | null; active: boolean; by: string | null; since: string | null; mine: boolean; allowed: boolean; canGrant: boolean }
const MIME = "audio/webm;codecs=opus";
const OFF_BY_SERVER = "The microphone was switched off by the server. See the Activity log for the reason.";

/** The desk microphone. Audio goes browser -> Control Room server (ffmpeg) -> AzuraCast streamer port. Needs https or localhost for the browser to allow the microphone. */
export function LiveMic() {
  const notify = useNotify();
  const { data: st, reload } = usePoll<MicStatus>("/api/live/status", 3000);
  const [confirm, setConfirm] = useState(false), [busy, setBusy] = useState(false), [on, setOn] = useState(false), [err, setErr] = useState<string | null>(null);
  const [level, setLevel] = useState(0), [secs, setSecs] = useState(0);
  const run = useRef<{ rec: MediaRecorder; stream: MediaStream; ctx: AudioContext; session: string; chain: Promise<void>; dead: boolean; timer: number; t0: number } | null>(null);
  const supported = typeof window !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(MIME);
  const secure = typeof window === "undefined" || window.isSecureContext;

  const cleanup = useCallback(() => {
    const r = run.current; if (!r) return; run.current = null; r.dead = true; window.clearInterval(r.timer);
    try { if (r.rec.state !== "inactive") r.rec.stop(); } catch { /* stopped */ }
    r.stream.getTracks().forEach((t) => t.stop()); void r.ctx.close().catch(() => {});
    setOn(false); setLevel(0); setSecs(0);
  }, []);
  useEffect(() => () => cleanup(), [cleanup]);
  // The server switched it off (idle, limit, connection lost): stop recording here too and say so. Only after a status has shown our session as on:
  // the status held at the moment of starting was fetched before it and still says "off". (An end before that first answer is caught by the upload's 409.)
  const seenOn = useRef(false);
  useEffect(() => {
    if (!on || !st) return;
    if (st.active && st.mine) seenOn.current = true;
    else if (seenOn.current) { cleanup(); setErr(OFF_BY_SERVER); }
  }, [st, on, cleanup]);

  const start = async () => {
    setConfirm(false); setBusy(true); setErr(null);
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false }, video: false });
      const { sessionId } = await api<{ sessionId: string }>("/api/live/start", { method: "POST" });
      const ctx = new AudioContext(), an = ctx.createAnalyser(); an.fftSize = 1024; ctx.createMediaStreamSource(stream).connect(an);
      const rec = new MediaRecorder(stream, { mimeType: MIME, audioBitsPerSecond: 64000 });
      const r = { rec, stream, ctx, session: sessionId, chain: Promise.resolve(), dead: false, timer: 0, t0: Date.now() };
      run.current = r; seenOn.current = false;
      rec.ondataavailable = (e) => {
        if (!e.data.size || r.dead) return;
        // strictly in order: one request at a time, so the server receives one unbroken recording
        r.chain = r.chain.then(async () => {
          if (r.dead) return;
          const res = await fetch(`/api/live/chunk?session=${sessionId}`, { method: "POST", body: e.data, headers: { "Content-Type": "application/octet-stream" }, cache: "no-store" });
          if (res.status === 409) throw new Error(OFF_BY_SERVER);
          if (!res.ok) { const j = await res.json().catch(() => null); throw new Error(j?.error ?? `Upload failed (${res.status})`); }
        }).catch((x) => { if (r.dead) return; cleanup(); const m = x instanceof Error ? x.message : "upload failed"; setErr(m === OFF_BY_SERVER ? m : `The microphone stopped: ${m}`); if (m !== OFF_BY_SERVER) void api("/api/live/stop", { method: "POST" }).catch(() => {}); });
      };
      const buf = new Float32Array(an.fftSize);
      r.timer = window.setInterval(() => { an.getFloatTimeDomainData(buf); let m = 0; for (const v of buf) m += v * v; setLevel(Math.min(1, Math.sqrt(m / buf.length) * 4)); setSecs(Math.round((Date.now() - r.t0) / 1000)); }, 200);
      rec.start(250); setOn(true); reload();
      notify("success", "Microphone is ON AIR");
    } catch (e) {
      stream?.getTracks().forEach((t) => t.stop());
      const m = e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "SecurityError") ? "The browser did not allow the microphone. Allow it in the address bar and try again."
        : e instanceof DOMException && e.name === "NotFoundError" ? "No microphone was found on this computer." : e instanceof Error ? e.message : "Could not start the microphone";
      setErr(m);
    } finally { setBusy(false); }
  };
  const stop = async () => { setBusy(true); cleanup(); try { await api("/api/live/stop", { method: "POST" }); notify("success", "Microphone is off"); } catch (e) { setErr(e instanceof Error ? e.message : "Could not stop"); } finally { setBusy(false); reload(); } };

  const stopOthers = async () => { setBusy(true); try { await api("/api/live/stop", { method: "POST" }); } catch (e) { setErr(e instanceof Error ? e.message : "Could not stop"); } finally { setBusy(false); reload(); } };
  const mm = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
  return (
    <section className="panel" aria-labelledby="live-mic-h" data-testid="live-mic">
      <div className="panel-h" id="live-mic-h">Speak from this device</div>
      <div className="space-y-3 px-4 py-3 text-sm">
        {!st ? <p className="text-subtle">Checking…</p>
          : <>
          {st.active && !on && <div className="flex flex-wrap items-center gap-3" data-testid="live-mic-busy">
            <span>The microphone is in use by {st.by}.</span>
            {(st.canGrant || st.mine) && <button className="btn-ghost" onClick={stopOthers} disabled={busy}>Switch it off</button>}
          </div>}
          {!st.allowed ? <p className="text-subtle" data-testid="live-mic-denied">{st.canGrant ? "Operators do not use the microphone. Choose below which RJs may." : "You have not been given microphone access. Ask an operator or administrator."}</p>
          : !st.ready ? <p className="text-muted" data-testid="live-mic-notready">The microphone button is not set up yet. {st.reason} Until then use BUTT or Mixxx below.</p>
          : !secure ? <p className="text-muted" data-testid="live-mic-insecure">The browser only allows a microphone on https (or on this computer at localhost). Open the Control Room over https, or use BUTT or Mixxx.</p>
          : !supported ? <p className="text-muted" data-testid="live-mic-unsupported">This browser cannot stream its microphone. Use an up-to-date Chrome, Edge, Firefox or Safari.</p>
          : <>
            {on ? (
              <div className="flex flex-wrap items-center gap-3" data-testid="live-mic-on">
                <span className="kicker text-red-text" role="status">ON AIR</span><span className="font-mono text-xs">{mm}</span>
                <meter min={0} max={1} low={0.05} value={level} className="h-3 w-40" aria-label="Microphone level" data-testid="live-mic-level" />
                <button className="btn-danger" onClick={stop} disabled={busy} data-testid="live-mic-stop"><Square size={16} />Stop microphone</button>
              </div>
            ) : st.active ? null : (
              <button className="btn-primary" onClick={() => setConfirm(true)} disabled={busy} data-testid="live-mic-start">{busy ? <><Spinner size={16} />Starting…</> : <><Mic size={16} />Start microphone</>}</button>
            )}
            <p className="text-xs text-subtle">Your voice goes live on the station as soon as you start, replacing the AutoDJ. Use headphones (not speakers) so the broadcast does not echo back. Closing this page or losing the connection switches the microphone off within about 10 seconds.</p>
          </>}
          </>}
        {err && <p className="text-red-text" role="alert" data-testid="live-mic-error">{err}</p>}
      </div>
      <ConfirmationDialog open={confirm} title="Go on air with your microphone?" confirmLabel="Start, ON AIR" tone="warn" onConfirm={start} onCancel={() => setConfirm(false)}>
        Everything you say will be broadcast live to listeners straight away. Check that you are wearing headphones.
      </ConfirmationDialog>
    </section>
  );
}
