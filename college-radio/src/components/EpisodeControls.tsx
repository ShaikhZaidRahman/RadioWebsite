"use client";
import { Loader2, Pause, Play } from "lucide-react";
import { usePlayer, useProgress } from "./PlayerProvider";
import { Episode, fmtDuration } from "@/lib/data";
import { VolumeControl } from "./VolumeControl";
import { card, cx } from "./ui";
export function EpisodeControls({ ep }: { ep: Episode & { audioUrl: string } }) {
  const { time, dur } = useProgress();
  const { source, status, playEpisode, toggle, seek } = usePlayer();
  const cur = source.kind === "episode" && source.id === ep.id;
  const playing = cur && status === "playing", busy = cur && status === "loading", failed = cur && status === "error";
  const total = cur && dur > 0 ? dur : ep.duration ?? 0, pos = cur ? Math.min(time, total || time) : 0;
  return (
    <div role="group" aria-label={`Player for ${ep.title}`} className={cx(card, "p-gutter-lg")}>
      <input type="range" min={0} max={total || 1} step={1} value={pos} disabled={!cur || !total} onChange={e => seek(+e.target.value)} aria-label="Seek" aria-valuetext={`${fmtDuration(pos)} of ${fmtDuration(total)}`} className="h-8 w-full" />
      <div aria-hidden className="tabular flex justify-between border-b border-outline-variant pb-gutter-md font-mono text-mono-sm text-on-surface-muted"><span>{fmtDuration(pos)}</span><span>{fmtDuration(total)}</span></div>
      <div className="mt-gutter-md flex items-center gap-gutter-md">
        <button type="button" onClick={() => (cur ? toggle() : playEpisode({ id: ep.id, title: ep.title, url: ep.audioUrl }))} aria-label={playing ? "Pause episode" : "Play episode"} className="grid h-14 w-14 shrink-0 place-items-center rounded-full border-2 border-on-surface bg-primary text-on-primary hover:bg-live-signal">
          {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : playing ? <Pause className="h-5 w-5 fill-current" aria-hidden /> : <Play className="ml-0.5 h-5 w-5 fill-current" aria-hidden />}</button>
        <VolumeControl />
      </div>
      <p role="status" className={failed ? "mt-gutter-md font-body text-body-sm text-primary-soft" : "sr-only"}>{failed ? "This episode couldn't be loaded. Check your connection and press play to retry." : ""}</p>
    </div>
  );
}
