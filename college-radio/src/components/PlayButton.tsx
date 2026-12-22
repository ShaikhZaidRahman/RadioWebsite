"use client";
import { Loader2, Pause, Play } from "lucide-react";
import { usePlayer } from "./PlayerProvider";
export function PlayButton({ size = "lg" }: { size?: "lg" | "sm" }) {
  const { status, source, toggle, playLive } = usePlayer();
  const live = source.kind === "live";
  const busy = live && (status === "loading" || status === "reconnecting");
  const on = live && status === "playing";
  const dim = size === "lg" ? "h-16 w-16 border-2 border-on-surface" : "h-11 w-11";
  const icon = size === "lg" ? "h-6 w-6" : "h-5 w-5";
  return (
    <button type="button" onClick={live ? toggle : playLive} aria-label={on || busy ? "Stop live radio" : "Listen live"}
      className={`${dim} grid shrink-0 place-items-center rounded-full bg-primary text-on-primary transition-colors duration-state-change hover:bg-live-signal`}>
      {busy ? <Loader2 className={`${icon} animate-spin`} aria-hidden /> : on ? <Pause className={`${icon} fill-current`} aria-hidden /> : <Play className={`${icon} ml-0.5 fill-current`} aria-hidden />}
    </button>
  );
}
