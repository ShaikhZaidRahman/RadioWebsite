"use client";
import { usePlayer } from "./PlayerProvider";
import { PlayButton } from "./PlayButton";
import { NowPlaying } from "./NowPlaying";
import { PlayerStatus } from "./PlayerStatus";
import { VolumeControl } from "./VolumeControl";
import { Wave, card, cx } from "./ui";
export function LivePlayer() {
  const { np } = usePlayer();
  const state = !np ? "unknown" : !np.online ? "off" : np.live ? "rj" : "on";
  const states = [["on", "On air"], ["rj", "Live with an RJ"], ["off", "Off air"]] as const;
  return (
    <section aria-label="Live radio player" className={cx(card, "p-gutter-xl")}>
      <div className="mb-gutter-lg flex flex-wrap gap-gutter-xs">
        {state === "unknown" ? <span className="rounded-sm border border-outline-variant bg-surface-container px-gutter-md py-gutter-sm font-mono text-label-sm uppercase text-on-surface-muted">Status unknown</span>
          : states.map(([k, l]) => <span key={k} aria-hidden={k !== state} className={cx("inline-flex items-center gap-gutter-sm rounded-sm border px-gutter-md py-gutter-sm font-mono text-label-sm uppercase", k !== state ? "border-outline-variant bg-surface-container text-on-surface-muted" : k === "off" ? "border-outline bg-surface-container-high text-on-surface" : "border-live-signal bg-live-signal text-on-live-signal")}>{k === state && k !== "off" && <Wave />}{l}</span>)}
      </div>
      <NowPlaying history={false} />
      <div className="mt-gutter-xl flex items-center gap-gutter-lg border-t border-outline-variant pt-gutter-lg"><PlayButton /><VolumeControl /></div>
      <PlayerStatus className="mt-gutter-md" />
    </section>
  );
}
