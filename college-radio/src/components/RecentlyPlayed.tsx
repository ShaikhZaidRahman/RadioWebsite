"use client";
import { Music } from "lucide-react";
import { usePlayer } from "./PlayerProvider";
import { sampleHistory } from "@/lib/data";
import { config } from "@/lib/config";
import { Artwork } from "./Artwork";
import { LoadingState } from "./States";
import { card, cx } from "./ui";
export function RecentlyPlayed() {
  const { np, npError } = usePlayer();
  const demo = !np && npError;
  const items = np ? np.history : demo ? sampleHistory.map(s => ({ ...s, art: undefined as string | undefined, playedAt: undefined as number | undefined })) : null;
  return (
    <section aria-labelledby="rp" className={cx(card, "p-gutter-lg")}><h2 id="rp" className="mb-gutter-md font-headline text-headline-md">Recently played</h2>
      {demo && <p role="note" className="mb-gutter-md rounded-sm bg-secondary p-gutter-md font-body text-body-sm">Demo content: the station isn&apos;t connected, so these tracks are samples, not real playback history.</p>}
      {!items ? <LoadingState label="Loading track history" /> : items.length === 0 ? <p className="font-body text-body-md text-on-surface-muted">No tracks played yet.</p> : (
        <ol>{items.map((t, i) => (
          <li key={i} className="flex items-center gap-gutter-md border-t border-outline-variant py-gutter-md">
            <div className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-sm border border-outline-variant bg-surface-container">{t.art ? <Artwork src={t.art} size={48} /> : <Music className="h-5 w-5 text-on-surface-muted" aria-hidden />}</div>
            <div className="min-w-0 flex-1"><p className="truncate font-title text-title-md">{t.title}</p><p className="truncate font-body text-body-sm text-on-surface-muted">{t.artist}</p></div>
            {t.playedAt && <time className="shrink-0 font-mono text-mono-sm text-primary-soft" dateTime={new Date(t.playedAt * 1000).toISOString()}>{new Date(t.playedAt * 1000).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true })}</time>}
          </li>))}</ol>)}
    </section>
  );
}
