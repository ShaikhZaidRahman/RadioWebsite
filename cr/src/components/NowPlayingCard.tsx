"use client";
import { useEffect, useRef, useState } from "react";
import { Headphones, Music, Square } from "lucide-react";
import { fmtClock } from "@/lib/client";
import { useStation } from "./StationProvider";
import { SkeletonRows, Spinner } from "./Spinner";

export function NowPlayingCard() {
  const { data, error } = useStation();
  const s = data?.station;
  const demo = s?.mode === "demo"; // template data: never shown as if it were real
  const np = demo ? null : s?.nowPlaying;
  const [extra, setExtra] = useState(0);
  const [monitoring, setMonitoring] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [problem, setProblem] = useState("");
  const audio = useRef<HTMLAudioElement | null>(null);
  const [artFailed, setArtFailed] = useState(false);
  useEffect(() => { setArtFailed(false); }, [np?.art]);

  useEffect(() => { setExtra(0); const t = setInterval(() => setExtra((x) => x + 1), 1000); return () => clearInterval(t); }, [np?.title, np?.elapsed]);
  useEffect(() => () => { audio.current?.pause(); }, []);

  const stop = () => { const a = audio.current; audio.current = null; a?.pause(); setMonitoring(false); setConnecting(false); };
  const toggleMonitor = () => {
    if (monitoring || connecting) { stop(); return; }
    if (!data) { setProblem(error ? `Could not load the station: ${error}` : "Still loading the station. Press the button again in a moment."); return; }
    if (!s?.streamUrl) { setProblem("There is no stream to monitor. Connect AzuraCast (AZURACAST_BASE_URL and AZURACAST_STATION_ID); demo mode has no stream."); return; }
    setProblem(""); setConnecting(true);
    const a = new Audio();
    let blocked = false;
    const onViolation = (e: SecurityPolicyViolationEvent) => { if (e.effectiveDirective === "media-src") blocked = true; };
    document.addEventListener("securitypolicyviolation", onViolation);
    const fail = (e?: unknown) => {
      if (audio.current !== a) return; // stopped or already reported
      // the violation event can arrive just after the media error
      setTimeout(() => {
        document.removeEventListener("securitypolicyviolation", onViolation);
        if (audio.current !== a) return;
        stop();
        setProblem(blocked ? "The browser blocked this stream. Its address does not match AZURACAST_BASE_URL."
          : (e as Error | undefined)?.name === "NotAllowedError" ? "The browser did not allow playback. Press the button again."
          : "Could not play the stream. It may be offline, missing or unreachable from this computer.");
      }, 100);
    };
    audio.current = a;
    a.onerror = () => fail();
    a.src = s.streamUrl;
    a.play().then(() => { if (audio.current === a) { setConnecting(false); setMonitoring(true); } }).catch(fail);
  };
  const elapsed = np ? Math.min(np.elapsed + extra, np.duration || np.elapsed + extra) : 0;
  const pct = np && np.duration ? (elapsed / np.duration) * 100 : 0;
  return (
    <section className="panel" aria-label="Now playing">
      <div className="panel-h"><span>Now playing</span></div>
      <div className="space-y-3 p-4">
        {!data ? <SkeletonRows rows={3} label="Loading now playing" /> : demo ? <p className="text-sm text-subtle" data-testid="np-not-connected">Not connected to AzuraCast. No now-playing information.</p> : !np ? <p className="text-sm text-subtle">No track information available.</p> : (
          <>
            <div className="flex items-start gap-3">
              {/* C1: fixed 64x64 box so nothing shifts; a placeholder shows when there is no artwork or it fails to load. */}
              <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-line bg-surface-mid text-subtle" data-testid="np-art">
                {np.art && !artFailed
                  ? <img src={np.art} alt={`Artwork for ${np.title}`} width={64} height={64} className="h-16 w-16 object-cover" referrerPolicy="no-referrer" onError={() => setArtFailed(true)} />
                  : <Music size={24} aria-label="No artwork" role="img" />}
              </div>
              <div className="min-w-0"><div className="break-words text-lg font-semibold leading-snug text-on-surface">{np.title}</div><div className="break-words text-sm text-muted">{np.artist}{np.album ? ` · ${np.album}` : ""}</div></div>
            </div>
            <div>
              <div className="h-2 overflow-hidden rounded-full bg-surface-high"><div className="h-full bg-primary" style={{ width: `${pct}%` }} /></div>
              <div className="mt-1 flex justify-between font-mono text-xs text-muted"><span>{fmtClock(elapsed)}</span><span>{np.duration ? fmtClock(np.duration) : "live"}</span></div>
            </div>
            <div className="text-xs text-muted">Playlist: <span className="text-on-surface">{np.playlist || "not reported"}</span></div>
          </>
        )}
        <button className="btn-primary w-full" onClick={toggleMonitor} aria-busy={connecting}>
          {connecting ? <><Spinner size={14} />Connecting… (press to cancel)</> : monitoring ? <><Square size={14} />Stop monitoring</> : <><Headphones size={14} />Monitor web stream</>}
        </button>
        {problem && <p role="alert" className="text-xs text-on-surface">{problem}</p>}
        {data && !s?.streamUrl && <p className="text-xs text-subtle">Stream monitor needs a connected AzuraCast station (no stream in demo mode).</p>}
      </div>
    </section>
  );
}
