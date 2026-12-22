"use client";
import { Radio } from "lucide-react";
import { usePlayer } from "./PlayerProvider";
import { ErrorState } from "./States";
import { config } from "@/lib/config";
import { Artwork } from "./Artwork";
import { Kicker } from "./ui";
export function NowPlaying({ history = true }: { history?: boolean }) {
  const { np, npError } = usePlayer();
  if (npError && !np) return (<div className="space-y-gutter-md">
    <ErrorState title="Station status unavailable" hint="The radio server can't be reached. Showing sample info; this is not a live broadcast." />
    <div className="opacity-70"><Kicker tone="muted">Sample</Kicker><p className="font-display text-headline-md uppercase">Sample Track</p><p className="font-body text-body-md text-on-surface-muted">Sample Artist</p></div></div>);
  if (!np) return <p role="status" className="font-body text-body-md text-on-surface-muted">Checking what&apos;s on air…</p>;
  return (
    <div className="space-y-gutter-lg" aria-live="polite">
      <div className="flex flex-col gap-gutter-lg sm:flex-row sm:items-center">
        <div className="grid aspect-square w-full shrink-0 place-items-center overflow-hidden rounded-md border border-outline-variant bg-surface-container sm:h-32 sm:w-32">
          {np.current.art ? <Artwork src={np.current.art} size={320} /> : <Radio className="h-10 w-10 text-on-surface-muted" aria-hidden />}
        </div>
        <div className="min-w-0">
          <Kicker>{!np.online ? "Off air" : np.live ? `${np.rj ?? "Live DJ"} is live` : `Playing on ${config.name}`}</Kicker>
          <p className="mt-gutter-xs [overflow-wrap:anywhere] font-display text-display-lg-mobile uppercase">{np.current.title}</p>
          <p className="[overflow-wrap:anywhere] font-title text-title-lg text-primary-soft">{np.current.artist}</p>
          <p className="mt-gutter-sm font-body text-body-sm text-on-surface-muted">The stream keeps playing as you browse. If it drops, the player retries automatically.</p>
        </div>
      </div>
      {history && np.history.length > 0 && (<div><Kicker tone="muted" className="mb-gutter-xs">Recently played</Kicker>
        <ul className="space-y-gutter-xs font-body text-body-md">{np.history.map((h, i) => <li key={i} className="truncate">{h.title} <span className="text-on-surface-muted">by {h.artist}</span></li>)}</ul></div>)}
    </div>
  );
}
