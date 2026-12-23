"use client";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { usePlayer } from "./PlayerProvider";
import { days, type Programme } from "@/lib/data";
import { scheduleState, stationMinutes } from "@/lib/schedule";
import { config } from "@/lib/config";
import { Slot, Time } from "@/components/TimeFormat";
import { PlayButton } from "./PlayButton";
import { PlayerStatus } from "./PlayerStatus";
import { VolumeControl } from "./VolumeControl";
import { Badge, OnAirBadge, Placeholder, card, cx, hueIndex } from "./ui";

/** AzuraCast playlist rows have no show page of their own, so only Control Room and sample programmes are links. */
const Maybe = ({ p, className, children }: { p: Programme; className: string; children: ReactNode }) => p.id.startsWith("az-") ? <div className={className}>{children}</div> : <Link href={`/shows/${p.slug}`} className={className}>{children}</Link>;

/** The programmes that follow now, soonest first. */
function upcoming(list: Programme[], now: Date, skip: Programme | null, count: number) {
  const n = stationMinutes(now, config.timezone), week = 7 * 1440;
  const at = (p: Programme) => { const [h, m] = p.start.split(":").map(Number); return (((p.day * 1440 + h * 60 + m - n) % week) + week) % week; };
  return list.filter(p => p !== skip).map(p => ({ p, d: at(p) })).sort((a, b) => a.d - b.d).slice(0, count).map(x => x.p);
}

/** Home hero: what is scheduled now with the live player controls, and what comes next. */
export function OnAirNow({ programmes, sourceNote, source }: { programmes: Programme[]; sourceNote?: string; source?: string }) {
  const { np } = usePlayer(); const [now, setNow] = useState<Date | null>(null);
  useEffect(() => { setNow(new Date()); const id = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(id); }, []);
  const current = now ? scheduleState(programmes, now, config.timezone).current : null;
  const next = now ? upcoming(programmes, now, current, 3) : [];
  const today = now ? Math.floor(stationMinutes(now, config.timezone) / 1440) : -1;
  const onAir = np?.online === true; // badge only when the station confirms it is online
  return (
    <section aria-label="On air and up next" className="sheet tone-crimson grid gap-gutter-xl lg:grid-cols-[minmax(0,1.1fr)_minmax(0,.9fr)] lg:gap-16">
      <div className={cx(card, "flex flex-col overflow-hidden rounded-lg")}>
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm border-b border-outline-variant px-gutter-xl py-gutter-md font-mono text-label-sm uppercase"><span>{config.collegeName}</span>{current && <span className="text-secondary-soft"><Slot start={current.start} end={current.end} /></span>}</div>
        <div className="flex flex-1 flex-col p-gutter-xl md:p-8">
          <div className="mb-gutter-xl flex items-center justify-between gap-gutter-md">{onAir ? <OnAirBadge /> : <Badge tone="muted">{np ? "OFF AIR" : "STATUS UNKNOWN"}</Badge>}<span className="font-mono text-label-sm uppercase text-on-surface-muted">{now ? (current ? "Scheduled now" : "Music rotation") : "Live stream"}</span></div>
          {current ? <>
            {current.art ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={current.art} alt={`${current.name} picture`} width={96} height={96} className="mb-gutter-lg h-24 w-24 rounded-md object-cover" data-testid="onair-picture" /> : <div className="mb-gutter-lg h-24 w-24 overflow-hidden rounded-md" data-testid="onair-placeholder"><Placeholder label={current.name} index={hueIndex(current.hue)} className="h-full w-full" /></div>}
            <h2 className="sheet-title"><Maybe p={current} className="hover:text-primary-soft">{current.name}</Maybe></h2>
            {current.rj && <p className="mt-gutter-md font-title text-title-lg text-primary-soft">with {current.rj}</p>}
            {current.description && <p className="mt-gutter-sm max-w-md font-body text-base text-on-surface-muted">{current.description}</p>}
          </> : <>
            <h2 className="sheet-title">{now ? "No show scheduled" : "Live radio"}</h2>
            <p className="mt-gutter-lg max-w-md font-body text-base text-on-surface-muted">{config.heroText}</p>
          </>}
          {np && <p className="mt-gutter-lg font-body text-body-md" aria-live="polite"><span className="font-mono text-label-sm uppercase text-on-surface-muted">{np.online ? "Now playing " : "Last played "}</span>{np.current.title} <span className="text-on-surface-muted">by {np.current.artist}</span></p>}
          {np?.live && np.online && np.rj && <p className="mt-gutter-xs font-body text-body-sm text-secondary-soft">Live DJ on the station: {np.rj}</p>}
          {!np && <p className="mt-gutter-md font-body text-body-sm text-on-surface-muted">Station status unknown, so no on-air confirmation.</p>}
          {np && !np.online && <p className="mt-gutter-xs font-body text-body-sm text-on-surface-muted">The station is off air right now.</p>}
          <div className="mt-auto pt-gutter-xl">
            <div className="flex flex-wrap items-center justify-between gap-gutter-lg border-t border-outline-variant pt-gutter-xl">
              <div className="order-2 flex w-full sm:order-1 sm:w-auto sm:flex-1"><VolumeControl /></div>
              <div className="order-1 flex w-full items-center justify-between gap-gutter-md sm:order-2 sm:w-auto"><span aria-hidden className="font-label text-label-lg">Listen live</span><PlayButton /></div>
            </div>
            <PlayerStatus className="mt-gutter-sm" />
          </div>
        </div>
      </div>
      <div className="flex min-w-0 flex-col">
        <h2 className="sheet-title mb-gutter-xl">Up next</h2>
        {next.length ? <ul>{next.map(p => <li key={p.id}><Maybe p={p} className="row grid grid-cols-[1fr_auto] items-center gap-gutter-lg py-gutter-xl"><span className="min-w-0"><span className="display block text-[clamp(1.4rem,2.6vw,2.2rem)] !leading-[1.05]">{p.name}</span>{p.rj && <span className="mt-gutter-xs block font-body text-body-md text-on-surface-muted">with {p.rj}</span>}</span><span className="rounded-full bg-on-surface/15 px-gutter-lg py-gutter-sm text-right font-mono text-mono-sm"><Time value={p.start} />{p.day !== today && <span className="block text-on-surface-muted">{days[p.day].slice(0, 3)}</span>}</span></Maybe></li>)}</ul>
          : <p className="border-t border-outline-variant py-gutter-lg font-body text-body-md text-on-surface-muted">{now ? "Nothing else scheduled." : "Loading the schedule…"}</p>}
        <Link href="/schedule" className="mt-auto flex min-h-14 items-center justify-between border-t border-outline-variant pt-gutter-md font-mono text-label-sm uppercase hover:text-primary-soft">Full weekly schedule<ArrowRight className="h-5 w-5 -rotate-45" aria-hidden /></Link>
        <p className="mt-gutter-sm font-body text-body-sm text-on-surface-muted">Times in {config.timezone}.{now && sourceNote ? <> <span data-testid="onair-source" data-source={source}>{sourceNote}</span></> : null}</p>
      </div>
    </section>
  );
}
