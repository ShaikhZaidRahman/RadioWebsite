"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, ReactNode } from "react";
import { config } from "@/lib/config";
import { fetchNowPlaying, isConfigured, NowPlayingData } from "@/lib/azuracast";
import type Hls from "hls.js";

type Status = "idle" | "loading" | "playing" | "reconnecting" | "error";
export type Transport = "hls" | "icecast" | null;
type Source = { kind: "live" } | { kind: "episode"; id: string; title: string; url: string };
type Ctx = {
  status: Status; transport: Transport; source: Source; volume: number; muted: boolean;
  np: NowPlayingData | null; npError: boolean;
  playLive: () => void; playEpisode: (e: { id: string; title: string; url: string }) => void;
  seek: (t: number) => void;
  toggle: () => void; setVolume: (v: number) => void; toggleMute: () => void;
};
const PlayerCtx = createContext<Ctx | null>(null);
type Progress = { time: number; dur: number; subs: Set<() => void> };
const ProgressCtx = createContext<Progress | null>(null);
/** Playback position lives outside React state so 4 Hz timeupdates only re-render components that call this hook. */
export function useProgress() {
  const p = useContext(ProgressCtx)!;
  const sub = useCallback((cb: () => void) => { p.subs.add(cb); return () => { p.subs.delete(cb); }; }, [p]);
  return { time: useSyncExternalStore(sub, () => p.time, () => 0), dur: useSyncExternalStore(sub, () => p.dur, () => 0) };
}
export const usePlayer = () => { const c = useContext(PlayerCtx); if (!c) throw new Error("PlayerProvider missing"); return c; };

export function PlayerProvider({ children }: { children: ReactNode }) {
  const audio = useRef<HTMLAudioElement>(null);
  const retries = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hls = useRef<Hls | null>(null);
  const gen = useRef(0);            // bumps on every (re)start and stop, so a late hls.js import cannot start a stale player
  const hlsFailed = useRef(false);  // HLS gave up: use the direct Icecast URL until the listener presses play again
  const hlsNet = useRef(0), hlsMedia = useRef(0), hlsTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [transport, setTransport] = useState<Transport>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [source, setSource] = useState<Source>({ kind: "live" });
  const [volume, setVol] = useState(0.8);
  const [muted, setMuted] = useState(false);
  const [np, setNp] = useState<NowPlayingData | null>(null);
  const [npError, setNpError] = useState(false);
  const progress = useRef({ time: 0, dur: 0, subs: new Set<() => void>() }).current;
  const emit = () => progress.subs.forEach(f => f());

  const teardownHls = useCallback(() => { clearTimeout(hlsTimer.current); if (hls.current) { hls.current.destroy(); hls.current = null; } }, []);

  /** Live stream: HLS first when NEXT_PUBLIC_RADIO_HLS_URL is set (native in Safari/iOS, hls.js elsewhere), else or on failure the direct Icecast URL. */
  const startLive = useCallback(async (bust: boolean) => {
    const a = audio.current; if (!a) return;
    const mine = ++gen.current;
    teardownHls();
    setStatus(bust ? "reconnecting" : "loading");
    const play = () => a.play().catch(() => { if (!bust) setStatus("error"); });
    if (config.hlsUrl && !hlsFailed.current) {
      if (a.canPlayType("application/vnd.apple.mpegurl")) { setTransport("hls"); a.src = config.hlsUrl; play(); return; }
      try {
        const { default: HlsJs } = await import("hls.js");
        if (mine !== gen.current) return; // stopped or restarted while the library loaded
        if (HlsJs.isSupported()) {
          const h = new HlsJs({ lowLatencyMode: false, liveSyncDurationCount: 3, manifestLoadingMaxRetry: 2, levelLoadingMaxRetry: 2, fragLoadingMaxRetry: 3, manifestLoadingRetryDelay: 1000 });
          hls.current = h; setTransport("hls");
          h.on(HlsJs.Events.ERROR, (_e, d) => {
            if (!d.fatal || hls.current !== h) return;
            if (d.type === HlsJs.ErrorTypes.NETWORK_ERROR && hlsNet.current < 4) {
              hlsNet.current += 1; setStatus("reconnecting");
              hlsTimer.current = setTimeout(() => { if (hls.current === h) h.startLoad(); }, Math.min(1000 * 2 ** hlsNet.current, 8000));
            } else if (d.type === HlsJs.ErrorTypes.MEDIA_ERROR && hlsMedia.current < 2) { hlsMedia.current += 1; h.recoverMediaError(); }
            else { hlsFailed.current = true; startLive(true); } // HLS cannot continue: switch to the direct stream
          });
          h.on(HlsJs.Events.MANIFEST_PARSED, play);
          h.loadSource(config.hlsUrl); h.attachMedia(a);
          return;
        }
      } catch { /* hls.js could not load: fall through to Icecast */ }
      hlsFailed.current = true;
    }
    setTransport("icecast");
    const base = config.streamUrl;
    a.src = bust ? `${base}${base.includes("?") ? "&" : "?"}t=${Date.now()}` : base;
    play();
  }, [teardownHls]);

  const load = useCallback((s: Source, bust = false) => {
    const a = audio.current; if (!a) return;
    progress.time = 0; progress.dur = 0; emit();
    if (s.kind === "live") { void startLive(bust); return; }
    gen.current++; teardownHls(); setTransport(null);
    a.src = s.url;
    setStatus("loading");
    a.play().catch(() => setStatus("error"));
  }, [startLive, teardownHls]);

  const playLive = useCallback(() => { retries.current = 0; hlsFailed.current = false; hlsNet.current = 0; hlsMedia.current = 0; const s: Source = { kind: "live" }; setSource(s); load(s); }, [load]);
  const playEpisode = useCallback((e: { id: string; title: string; url: string }) => {
    retries.current = 0; const s: Source = { kind: "episode", ...e }; setSource(s); load(s);
  }, [load]);
  const toggle = useCallback(() => {
    const a = audio.current; if (!a) return;
    if (status === "playing" || status === "loading" || status === "reconnecting") {
      clearTimeout(timer.current); gen.current++; teardownHls(); a.pause();
      if (source.kind === "live") a.removeAttribute("src"); // stop buffering a live stream
      setStatus("idle");
    } else if (source.kind === "live" || !a.src) playLive();
    else { a.play().catch(() => setStatus("error")); }
  }, [status, source, playLive, teardownHls]);

  const onFail = () => {
    if (source.kind === "live" && hls.current) { // hls.js is playing: let it recover; if the element itself failed, give up on HLS
      if (hlsMedia.current < 2) { hlsMedia.current += 1; hls.current.recoverMediaError(); return; }
      hlsFailed.current = true; void startLive(true); return;
    }
    if (source.kind !== "live" || status === "idle") return setStatus("error");
    if (transport === "hls" && retries.current >= 2) hlsFailed.current = true; // native HLS keeps failing: next attempt uses Icecast
    if (retries.current >= 5) return setStatus("error");
    retries.current += 1; setStatus("reconnecting");
    timer.current = setTimeout(() => load(source, true), Math.min(1000 * 2 ** retries.current, 15000));
  };

  useEffect(() => { if (audio.current) { audio.current.volume = volume; audio.current.muted = muted; } }, [volume, muted]);
  useEffect(() => () => { clearTimeout(timer.current); clearTimeout(hlsTimer.current); hls.current?.destroy(); }, []);

  useEffect(() => {
    if (!isConfigured()) { setNpError(true); return; }
    const ctl = new AbortController();
    const tick = () => fetchNowPlaying(ctl.signal).then(d => { setNp(d); setNpError(false); }).catch(e => { if (e.name !== "AbortError") setNpError(true); });
    tick(); const id = setInterval(() => { if (!document.hidden) tick(); }, 15000);
    return () => { ctl.abort(); clearInterval(id); };
  }, []);

  return (
    <ProgressCtx.Provider value={progress}><PlayerCtx.Provider value={{ transport, seek: (t: number) => { if (audio.current) audio.current.currentTime = t; }, status, source, volume, muted, np, npError, playLive, playEpisode, toggle, setVolume: v => { setVol(v); if (v > 0) setMuted(false); }, toggleMute: () => setMuted(m => !m) }}>
      {children}
      <audio ref={audio} preload="none" onPlaying={() => { retries.current = 0; hlsNet.current = 0; setStatus("playing"); }}
        onWaiting={() => setStatus(s => (s === "playing" ? "loading" : s))} onError={onFail} onStalled={() => source.kind === "live" && !hls.current && onFail()}
        onEnded={() => setStatus("idle")} onTimeUpdate={e => { progress.time = e.currentTarget.currentTime; emit(); }} onLoadedMetadata={e => { progress.dur = isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0; emit(); }} />
    </PlayerCtx.Provider></ProgressCtx.Provider>
  );
}
