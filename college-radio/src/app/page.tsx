import { SampleNote } from "@/components/SampleNote";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { OnAirNow } from "@/components/OnAirNow";
import { RJCard } from "@/components/RJCard";
import { PodcastCard } from "@/components/PodcastCard";
import { HangingHero } from "@/components/three/HangingHero";
import { ScrollWords } from "@/components/ScrollWords";
import { SocialLink } from "@/components/SocialLink";
import { CtaBand } from "@/components/CtaBand";
import { Placeholder, SectionHeader } from "@/components/ui";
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
  const band = [config.name, config.tagline, config.collegeName].map(t => `${t}  ✺  `).join("");
  return (<>
    <h1 className="sr-only">{config.name}: {config.tagline}</h1>
    <HangingHero />
    <div id="tune-in" className="marquee scroll-mt-20 py-gutter-xs" aria-hidden="true"><div className="marquee-track"><span className="whitespace-pre">{band}</span><span className="whitespace-pre">{band}</span></div></div>

    <section className="tone-blush flex min-h-[100svh] flex-col justify-center px-page-margin pb-28 pt-20"><ScrollWords text="Fest nights and canteen laughs. Deadlines and exam jitters. And the song that gets you through. That’s iLEAD, on air." /></section>

    <OnAirNow programmes={schedule} sourceNote={sourceLabel(source)} source={source} />

    <section className="sheet tone-page">
      <SampleNote /><SectionHeader title="Featured shows" href="/schedule" />
      {shows.length === 0 && <p className="font-body text-body-md text-on-surface-muted">No shows are listed yet.</p>}
      <div>{shows.map(p => (
        <article key={p.id} className="row row-hover grid gap-gutter-md py-gutter-xl sm:grid-cols-[auto_1fr_auto] sm:items-center sm:gap-gutter-xl">
          <div className="aspect-video w-full overflow-hidden rounded-md sm:w-44" data-testid="show-picture">{art.get(p.slug) ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={art.get(p.slug)} alt={`${p.name} cover artwork`} width={640} height={360} loading="lazy" className="h-full w-full object-cover" /> : <Placeholder label={p.name} index={p.hue} className="h-full w-full" />}</div>
          <div className="min-w-0">
            <p className="font-mono text-mono-sm uppercase text-primary-soft">{when(data.programmes.filter(x => x.slug === p.slug))}</p>
            <h3 className="display mt-gutter-xs text-[clamp(1.6rem,4vw,3.2rem)]"><Link href={`/shows/${p.slug}`} className="hover:text-primary-soft">{p.name}</Link></h3>
            {p.rj && <p className="mt-gutter-xs font-body text-body-md">with {p.rj}</p>}
            <p className="mt-gutter-xs line-clamp-2 max-w-prose font-body text-body-md text-on-surface-muted">{p.description}</p>
          </div>
          <Link href={`/shows/${p.slug}`} className="inline-flex min-h-11 items-center gap-gutter-sm justify-self-start rounded-full border border-on-surface/30 px-gutter-lg font-label text-label-lg hover:bg-primary hover:text-on-primary sm:justify-self-end">View show<span className="sr-only">: {p.name}</span><ArrowRight className="h-4 w-4 -rotate-45" aria-hidden /></Link>
        </article>))}</div></section>

    <section className="sheet tone-ink"><SectionHeader title="Student RJs" href="/rjs" />
      <div className="grid grid-cols-2 gap-gutter-lg lg:grid-cols-4 lg:gap-gutter-xl">{rjs.length === 0 && <p className="col-span-2 font-body text-body-md text-on-surface-muted lg:col-span-4">No RJs are listed yet.</p>}{rjs.map((r, i) => <RJCard key={r.id} rj={r} index={i} compact />)}</div></section>

    <section className="sheet tone-butter"><SectionHeader title="Latest podcasts" href="/podcasts" note="On demand" />
      {episodes.length === 0 && <p className="font-body text-body-md text-on-surface-muted">No podcasts yet.</p>}<div>{episodes.slice(0, 3).map(e => <PodcastCard key={e.id} ep={e} />)}</div></section>

    {(config.social.instagram || config.social.youtube) && (
      <section className="sheet tone-maroon grid items-center gap-gutter-xl md:grid-cols-2">
        <div><h2 className="sheet-title">Follow {config.name}</h2><p className="mt-gutter-lg max-w-[36ch] text-lg text-on-surface-muted">Shorts from the studio on YouTube, daily moments on Instagram.</p></div>
        <div className="flex flex-wrap gap-gutter-md md:justify-self-end">{config.social.instagram && <SocialLink label="Instagram" href={config.social.instagram} />}{config.social.youtube && <SocialLink label="YouTube" href={config.social.youtube} />}</div>
      </section>)}

    <CtaBand title="Got a song for us?" text="Send a request. Station operators review every one before it goes on air." links={[["/request", "Request a song"], ["/listen", "Open the player"]]} />
  </>);
}
