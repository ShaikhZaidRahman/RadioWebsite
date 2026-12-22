import Link from "next/link";
import { OnAirNow } from "@/components/OnAirNow";
import { RJCard } from "@/components/RJCard";
import { PodcastCard } from "@/components/PodcastCard";
import { MoreLink, Placeholder, SectionHeader, card, cx } from "@/components/ui";
import { config } from "@/lib/config";
import { days, type Programme } from "@/lib/data";
import { getSiteContent } from "@/lib/siteContent";
import { getProgrammes, sourceLabel } from "@/lib/scheduleSource";
import { Time } from "@/components/TimeFormat";

/** "8:00 PM · Mon, Wed" for a show's weekly slots. */
function when(slots: Programme[]) {
  if (!slots.length) return "";
  const d = [...new Set(slots.map(s => s.day))].sort();
  return <><Time value={slots[0].start} /> · {d.length === 7 ? "Daily" : d.map(i => days[i].slice(0, 3)).join(", ")}</>;
}

export default async function Home() {
  const { data } = await getSiteContent();
  const { rjs, episodes } = data;
  const { programmes: schedule, source } = await getProgrammes();
  const shows = [...new Map(data.programmes.map(p => [p.slug, p])).values()].slice(0, 3);
  const art = new Map(data.shows.filter(s => s.art).map(s => [s.slug, s.art as string]));
  return (<div className="space-y-section">
    <h1 className="sr-only">{config.name}: {config.tagline}</h1>
    <OnAirNow programmes={schedule} sourceNote={sourceLabel(source)} source={source} />
    <section><SectionHeader title="Latest podcasts" href="/podcasts" note="On demand" />
      <div className="grid gap-gutter-lg lg:grid-cols-2 xl:grid-cols-3">{episodes.length === 0 && <p className="font-body text-body-md text-on-surface-muted lg:col-span-2 xl:col-span-3">No podcasts yet.</p>}{episodes.slice(0, 3).map(e => <PodcastCard key={e.id} ep={e} />)}</div></section>
    <section><SectionHeader title="Featured shows" href="/schedule" />
      <div className="grid gap-gutter-md md:grid-cols-3">{shows.length === 0 && <p className="font-body text-body-md text-on-surface-muted md:col-span-3">No shows are listed yet.</p>}{shows.map(p => (
        <article key={p.id} className={cx(card, "flex flex-col p-gutter-lg")}>
          <div className="mb-gutter-md aspect-video overflow-hidden rounded-sm" data-testid="show-picture">{art.get(p.slug) ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={art.get(p.slug)} alt={`${p.name} cover artwork`} width={640} height={360} loading="lazy" className="h-full w-full object-cover" /> : <Placeholder label={p.name} index={p.hue} className="h-full w-full" />}</div>
          <p className="font-mono text-mono-sm uppercase text-secondary-soft">{when(data.programmes.filter(x => x.slug === p.slug))}</p>
          <h3 className="mt-gutter-xs font-title text-title-lg"><Link href={`/shows/${p.slug}`} className="hover:text-primary-soft">{p.name}</Link></h3>
          {p.rj && <p className="font-body text-body-sm text-on-surface-muted">with {p.rj}</p>}
          <p className="mb-gutter-md mt-gutter-sm line-clamp-2 font-body text-body-sm text-on-surface-muted">{p.description}</p>
          <div className="mt-auto"><MoreLink href={`/shows/${p.slug}`}>View show<span className="sr-only">: {p.name}</span></MoreLink></div>
        </article>))}</div></section>
    <section><SectionHeader title="Student RJs" href="/rjs" />
      <div className="grid grid-cols-2 gap-gutter-md lg:grid-cols-4">{rjs.length === 0 && <p className="col-span-2 font-body text-body-md text-on-surface-muted lg:col-span-4">No RJs are listed yet.</p>}{rjs.map((r, i) => <RJCard key={r.id} rj={r} index={i} compact />)}</div></section>
  </div>);
}
