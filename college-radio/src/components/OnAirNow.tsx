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
    <section aria-label="On air and up next" className="grid gap-gutter-lg lg:grid-cols-[2fr_1fr]">
      <div className={cx(card, "flex flex-col overflow-hidden")}>
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm bg-secondary px-gutter-lg py-gutter-sm font-mono text-label-sm uppercase"><span>{config.collegeName}</span>{current && <span className="text-secondary-soft"><Slot start={current.start} end={current.end} /></span>}</div>
        <div className="flex flex-1 flex-col p-gutter-xl">
          <div className="mb-gutter-lg flex items-center justify-between gap-gutter-md">{onAir ? <OnAirBadge /> : <Badge tone="muted">{np ? "OFF AIR" : "STATUS UNKNOWN"}</Badge>}<span className="font-mono text-label-sm uppercase text-on-surface-muted">{now ? (current ? "Scheduled now" : "Music rotation") : "Live stream"}</span></div>
          {current ? <>
            {current.art ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={current.art} alt={`${current.name} picture`} width={96} height={96} className="mb-gutter-md h-24 w-24 rounded-sm object-cover" data-testid="onair-picture" /> : <div className="mb-gutter-md h-24 w-24 overflow-hidden rounded-sm" data-testid="onair-placeholder"><Placeholder label={current.name} index={hueIndex(current.hue)} className="h-full w-full" /></div>}
            <h2 className="[overflow-wrap:anywhere] font-display text-display-lg-mobile uppercase md:text-display-lg"><Maybe p={current} className="hover:text-primary-soft">{current.name}</Maybe></h2>
            {current.rj && <p className="mt-gutter-xs font-title text-title-lg text-primary-soft">with {current.rj}</p>}
            {current.description && <p className="mt-gutter-sm max-w-md font-body text-body-md text-on-surface-muted">{current.description}</p>}
          </> : <>
            <h2 className="font-display text-display-lg-mobile uppercase md:text-display-lg">{now ? "No show scheduled" : "Live radio"}</h2>
            <p className="mt-gutter-sm max-w-md font-body text-body-md text-on-surface-muted">{config.heroText}</p>
          </>}
          {np && <p className="mt-gutter-md font-body text-body-sm" aria-live="polite"><span className="font-mono text-label-sm uppercase text-on-surface-muted">{np.online ? "Now playing " : "Last played "}</span>{np.current.title} <span className="text-on-surface-muted">by {np.current.artist}</span></p>}
          {np?.live && np.online && np.rj && <p className="mt-gutter-xs font-body text-body-sm text-secondary-soft">Live DJ on the station: {np.rj}</p>}
          {!np && <p className="mt-gutter-md font-body text-body-sm text-on-surface-muted">Station status unknown, so no on-air confirmation.</p>}
          {np && !np.online && <p className="mt-gutter-xs font-body text-body-sm text-on-surface-muted">The station is off air right now.</p>}
          <div className="mt-auto pt-gutter-xl">
            <div className="flex flex-wrap items-center justify-between gap-gutter-lg border-t border-outline-variant pt-gutter-lg">
              <div className="order-2 flex w-full sm:order-1 sm:w-auto sm:flex-1"><VolumeControl /></div>
              <div className="order-1 flex w-full items-center justify-between gap-gutter-md sm:order-2 sm:w-auto"><span aria-hidden className="font-label text-label-lg">Listen live</span><PlayButton /></div>
            </div>
            <PlayerStatus className="mt-gutter-sm" />
          </div>
        </div>
      </div>
      <div className={cx(card, "flex flex-col p-gutter-lg")}>
        <h2 className="mb-gutter-md font-headline text-headline-md">Up next</h2>
        {next.length ? <ul>{next.map(p => <li key={p.id} className="border-t border-outline-variant"><Maybe p={p} className="grid grid-cols-[76px_1fr] items-center gap-gutter-md py-gutter-md hover:text-primary-soft"><span className="font-mono text-mono-sm text-primary-soft"><Time value={p.start} />{p.day !== today && <span className="block text-on-surface-muted">{days[p.day].slice(0, 3)}</span>}</span><span className="min-w-0"><span className="block font-title text-title-md">{p.name}</span>{p.rj && <span className="block font-body text-body-sm text-on-surface-muted">with {p.rj}</span>}</span></Maybe></li>)}</ul>
          : <p className="border-t border-outline-variant py-gutter-md font-body text-body-md text-on-surface-muted">{now ? "Nothing else scheduled." : "Loading the schedule…"}</p>}
        <Link href="/schedule" className="mt-auto flex min-h-11 items-center justify-between border-t border-outline-variant pt-gutter-sm font-mono text-label-sm uppercase text-primary-soft hover:text-on-surface">Full weekly schedule<ArrowRight className="h-4 w-4" aria-hidden /></Link>
        <p className="mt-gutter-sm font-body text-body-sm text-on-surface-muted">Times in {config.timezone}.{now && sourceNote ? <> <span data-testid="onair-source" data-source={source}>{sourceNote}</span></> : null}</p>
      </div>
    </section>
  );
}
