"use client";
import { Volume2, VolumeX } from "lucide-react";
import { usePlayer } from "./PlayerProvider";
import { iconBtn } from "./ui";
export function VolumeControl() {
  const { volume, muted, setVolume, toggleMute } = usePlayer();
  return (
    <div className="flex min-w-0 flex-1 items-center gap-gutter-md">
      <button type="button" onClick={toggleMute} aria-label={muted ? "Unmute" : "Mute"} className={`${iconBtn} shrink-0`}>{muted || volume === 0 ? <VolumeX className="h-5 w-5" aria-hidden /> : <Volume2 className="h-5 w-5" aria-hidden />}</button>
      <input type="range" min={0} max={1} step={0.01} value={muted ? 0 : volume} onChange={e => setVolume(+e.target.value)} aria-label="Volume" className="h-11 w-full min-w-0" />
      <span aria-hidden className="tabular w-10 shrink-0 text-right font-mono text-mono-sm text-on-surface-muted">{Math.round((muted ? 0 : volume) * 100)}%</span>
    </div>
  );
}
