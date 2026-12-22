"use client";
import Link from "next/link";
import { AlertCircle, Loader2, Pause, Play } from "lucide-react";
import { config } from "@/lib/config";
import { usePlayer } from "./PlayerProvider";
import { PlayButton } from "./PlayButton";
import { Badge, Wave } from "./ui";
export function MiniPlayer() {
  const { status, source, np, toggle } = usePlayer();
  if (status === "idle" && source.kind === "live") return null;
  const live = source.kind === "live";
  const active = status === "playing" || status === "loading" || status === "reconnecting";
  const title = live ? np?.current.title ?? `${config.name} live` : source.kind === "episode" ? source.title : "";
  const sub = !live ? "Podcast" : status === "reconnecting" ? "Reconnecting…" : status === "loading" ? "Connecting…" : status === "error" ? "Stream unavailable. Press play to retry." : np?.current.artist ?? "Live stream";
  return (
    <>
    <div className="fixed inset-x-0 bottom-0 z-50 border-t border-outline-variant bg-surface-container-low" role="region" aria-label="Mini player">
      <div className="mx-auto flex min-h-[64px] max-w-screen-2xl items-center gap-gutter-md px-page-margin py-gutter-sm">
        {!live ? <Badge tone="navy">Podcast</Badge> : status === "loading" || status === "reconnecting" ? <Loader2 className="h-5 w-5 shrink-0 animate-spin text-secondary-soft" aria-hidden /> : status === "error" ? <AlertCircle className="h-5 w-5 shrink-0 text-primary-soft" aria-hidden /> : np?.online ? <Badge tone="live"><Wave />LIVE</Badge> : <Badge tone="muted">{np ? "OFF AIR" : "LIVE STREAM"}</Badge>}
        <div className="min-w-0 flex-1 md:flex md:items-baseline md:gap-gutter-md"><p className="truncate font-title text-title-md">{title}</p><p className="truncate font-body text-body-sm text-on-surface-muted">{sub}</p></div>
        <Link href={live ? "/listen" : `/podcasts/${source.kind === "episode" ? source.id : ""}`} className="hidden font-mono text-label-sm uppercase text-primary-soft hover:text-on-surface sm:inline">Open player</Link>
        {live ? <PlayButton size="sm" /> : <button type="button" onClick={toggle} aria-label={active ? "Pause" : "Play"} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-primary text-on-primary hover:bg-live-signal">{active ? <Pause className="h-5 w-5 fill-current" aria-hidden /> : <Play className="ml-0.5 h-5 w-5 fill-current" aria-hidden />}</button>}
      </div>
    </div>
    {/* in-flow spacer: keeps the footer clear of the fixed bar; only exists while the bar is shown */}
    <div aria-hidden className="h-20 shrink-0" data-testid="miniplayer-spacer" />
    </>
  );
}
