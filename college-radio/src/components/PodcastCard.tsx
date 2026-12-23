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
    <article className="row row-hover flex flex-col gap-gutter-md py-gutter-xl sm:flex-row sm:items-center sm:gap-gutter-xl">
      <div className="flex min-w-0 flex-1 items-start gap-gutter-lg sm:items-center">
        {ep.art ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={ep.art} alt={`${ep.title} artwork`} width={80} height={80} loading="lazy" className="h-16 w-16 shrink-0 rounded-md object-cover sm:h-20 sm:w-20" /> : <div className="h-16 w-16 shrink-0 overflow-hidden rounded-md sm:h-20 sm:w-20" data-testid="podcast-placeholder"><Placeholder label={ep.show || ep.title} className="h-full w-full !text-title-lg" /></div>}
        <div className="min-w-0 flex-1">
          <h3 className="display text-[clamp(1.35rem,2.8vw,2.1rem)] !leading-[1.05]"><Link href={`/podcasts/${ep.id}`} className="hover:text-primary-soft">{ep.title}</Link></h3>
          <p className="mt-gutter-sm font-body text-body-sm font-semibold text-primary-soft">{[ep.show, ep.host && `Hosted by ${ep.host}`].filter(Boolean).join(" · ")}</p>
          <p className="mt-gutter-xs line-clamp-2 max-w-prose font-body text-body-md text-on-surface-muted">{ep.description}</p>
          {!ep.audioUrl && <p className="mt-gutter-sm font-mono text-label-sm uppercase text-on-surface-muted">Audio isn&apos;t uploaded yet.</p>}
        </div>
      </div>
      <div className="flex shrink-0 items-center justify-between gap-gutter-lg sm:flex-col sm:items-end sm:gap-gutter-sm">
        <div className="flex flex-wrap items-center gap-gutter-sm sm:justify-end"><Badge>{ep.category}</Badge><span className="font-mono text-mono-sm text-on-surface-muted">{ep.date && <time dateTime={ep.date}>{shortDate(ep.date)}</time>}{ep.date && ep.duration ? " · " : ""}{ep.duration ? fmtDuration(ep.duration) : ""}</span></div>
        {ep.audioUrl && <button type="button" onClick={() => (current ? toggle() : playEpisode({ id: ep.id, title: ep.title, url: ep.audioUrl! }))} aria-label={playing ? "Pause" : "Play episode"} className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-primary text-on-primary shadow-lg shadow-black/20 hover:scale-110">{playing ? <Pause className="h-5 w-5 fill-current" aria-hidden /> : <Play className="ml-0.5 h-5 w-5 fill-current" aria-hidden />}</button>}
      </div>
    </article>
  );
}
