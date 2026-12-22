"use client";
import Link from "next/link";
import { fmtDuration, Episode } from "@/lib/data";
import { Pause, Play } from "lucide-react";
import { usePlayer } from "./PlayerProvider";
import { Badge, Placeholder, card, cx } from "./ui";
export const shortDate = (d: string) => new Date(d).toLocaleDateString("en-IN", { dateStyle: "medium" });
export function PodcastCard({ ep }: { ep: Episode }) {
  const { source, status, playEpisode, toggle } = usePlayer();
  const current = source.kind === "episode" && source.id === ep.id;
  const playing = current && status !== "idle" && status !== "error";
  return (
    <article className={cx(card, "flex flex-col p-gutter-lg")}>
      <div className="mb-gutter-md flex items-center justify-between gap-gutter-md"><Badge>{ep.category}</Badge><span className="font-mono text-mono-sm text-on-surface-muted">{ep.date && <time dateTime={ep.date}>{shortDate(ep.date)}</time>}{ep.date && ep.duration ? " · " : ""}{ep.duration ? fmtDuration(ep.duration) : ""}</span></div>
      <div className="flex flex-1 items-end gap-gutter-md">
        {ep.art ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={ep.art} alt={`${ep.title} artwork`} width={64} height={64} loading="lazy" className="h-16 w-16 shrink-0 self-start rounded-sm object-cover" /> : <div className="h-16 w-16 shrink-0 self-start overflow-hidden rounded-sm" data-testid="podcast-placeholder"><Placeholder label={ep.show || ep.title} className="h-full w-full !text-title-md" /></div>}
        <div className="min-w-0 flex-1">
          <h3 className="font-title text-title-lg"><Link href={`/podcasts/${ep.id}`} className="hover:text-primary-soft">{ep.title}</Link></h3>
          <p className="mt-gutter-xs font-body text-body-sm text-primary-soft">{[ep.show, ep.host && `Hosted by ${ep.host}`].filter(Boolean).join(" · ")}</p>
          <p className="mt-gutter-sm line-clamp-2 font-body text-body-sm text-on-surface-muted">{ep.description}</p>
          {!ep.audioUrl && <p className="mt-gutter-sm font-mono text-label-sm uppercase text-on-surface-muted">Audio isn&apos;t uploaded yet.</p>}
        </div>
        {ep.audioUrl && <button type="button" onClick={() => (current ? toggle() : playEpisode({ id: ep.id, title: ep.title, url: ep.audioUrl! }))} aria-label={playing ? "Pause" : "Play episode"} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-primary text-on-primary hover:bg-live-signal">{playing ? <Pause className="h-5 w-5 fill-current" aria-hidden /> : <Play className="ml-0.5 h-5 w-5 fill-current" aria-hidden />}</button>}
      </div>
    </article>
  );
}
