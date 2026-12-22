"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { days, type Programme } from "@/lib/data";
import { scheduleState, stationMinutes } from "@/lib/schedule";
import { config } from "@/lib/config";
import { Slot } from "@/components/TimeFormat";
import { usePlayer } from "./PlayerProvider";
import { OnAirBadge, Placeholder, card, chip, cx, hueIndex } from "./ui";
const Wrap = ({ p, className, children }: { p: Programme; className: string; children: ReactNode }) => p.id.startsWith("az-") ? <div className={className}>{children}</div> : <Link href={`/shows/${p.slug}`} className={className}>{children}</Link>;
export function ProgrammeSchedule({ programmes }: { programmes: Programme[] }) {
  // opens on the STATION's weekday (not the visitor's): the ON AIR mark compares against it, and a visitor in another time zone could otherwise open yesterday's or tomorrow's list
  const [day, setDay] = useState(() => Math.floor(stationMinutes(new Date(), config.timezone) / 1440));
  const { np } = usePlayer(); const strip = useRef<HTMLDivElement>(null);
  // on a phone the day strip scrolls sideways: keep the selected day visible (without moving the page)
  useEffect(() => { const el = strip.current, b = el?.querySelector<HTMLElement>('[aria-pressed="true"]'); if (el && b) el.scrollLeft = b.offsetLeft - (el.clientWidth - b.clientWidth) / 2; }, [day]); const [now, setNow] = useState<Date | null>(null);
  useEffect(() => { setNow(new Date()); const id = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(id); }, []);
  // the ON AIR mark needs both: the station says it is online, and the slot covers the present station time
  const live = now && np?.online ? scheduleState(programmes, now, config.timezone).current : null;
  const today = now ? Math.floor(stationMinutes(now, config.timezone) / 1440) : -1;
  const list = programmes.filter(p => p.day === day).sort((a, b) => a.start.localeCompare(b.start));
  return (
    <div>
      <div ref={strip} aria-label="Day of week" role="group" className="relative -mx-page-margin mb-gutter-xl flex gap-gutter-sm overflow-x-auto border-b border-outline-variant px-page-margin pb-gutter-lg pt-1 md:mx-0 md:flex-wrap md:px-0">
        {days.map((d, i) => <button type="button" key={d} aria-pressed={day === i} onClick={() => setDay(i)} className={cx(chip, "shrink-0")}>{d}</button>)}
      </div>
      {list.length === 0 ? <div className={cx(card, "bg-secondary p-gutter-xl")}><p className="font-body text-body-md">Music rotation all day. No scheduled shows on {days[day]}.</p></div> : (
        <ul className="grid gap-gutter-md lg:grid-cols-2">{list.map(p => { const on = p === live && day === today; return (
          <li key={p.id} className="flex">
            <Wrap p={p} className={cx(card, "flex w-full items-start gap-gutter-md p-gutter-lg hover:border-on-surface-muted", on && "border-primary")}>
              {p.art ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={p.art} alt={`${p.name} picture`} width={64} height={64} loading="lazy" className="h-16 w-16 shrink-0 rounded-sm object-cover" /> : <div className="h-16 w-16 shrink-0 overflow-hidden rounded-sm" data-testid="schedule-placeholder"><Placeholder label={p.name} index={hueIndex(p.hue)} className="h-full w-full !text-title-md" /></div>}
              <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-x-gutter-md gap-y-gutter-xs"><p className="font-mono text-mono-sm text-on-surface-muted"><Slot start={p.start} end={p.end} /></p>{on && <OnAirBadge />}</div>
              <h2 className={cx("mt-gutter-xs", on ? "font-display text-headline-md uppercase" : "font-title text-title-lg")}>{p.name}</h2>
              {p.rj && <p className="font-body text-body-sm text-primary-soft">with {p.rj}</p>}
              <p className="mt-gutter-xs font-body text-body-sm text-on-surface-muted">{p.description}</p>
              </div>
            </Wrap>
          </li>); })}</ul>)}
    </div>
  );
}
