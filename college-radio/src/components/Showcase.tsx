import Link from "next/link";
import { getSiteContent } from "@/lib/siteContent";
import { RJCard } from "./RJCard";
import { SampleNote } from "./SampleNote";
import { Placeholder, SectionHeader } from "./ui";

type Kind = "shows" | "rjs" | "episodes";
const tile = "group block min-w-0";
const pic = "h-full w-full object-cover transition-transform duration-500 group-hover:scale-105";
function Tile({ href, art, name, sub, shape }: { href: string; art?: string; name: string; sub: string; shape: string }) {
  return (
    <Link href={href} className={tile}>
      <div className={`${shape} mb-gutter-md overflow-hidden rounded-lg border border-outline-variant`}>{art ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={art} alt="" loading="lazy" className={pic} /> : <Placeholder label={name} className="h-full w-full" />}</div>
      <h3 className="display text-[clamp(1.2rem,2.4vw,1.9rem)] !leading-[1.05]">{name}</h3>
      <p className="mt-gutter-xs line-clamp-2 font-body text-body-md text-on-surface-muted">{sub}</p>
    </Link>
  );
}

/** Full-screen picture sections of shows, student RJs and podcasts. `only` lists the ones the page does not already show itself. */
export async function Showcase({ only }: { only: Kind[] }) {
  const { data: { shows, rjs, episodes } } = await getSiteContent();
  return (<>
    {only.includes("shows") && shows.length > 0 && <section className="sheet tone-ink" data-testid="showcase-shows"><SampleNote /><SectionHeader title="Shows" href="/schedule" />
      <div className="grid gap-gutter-xl sm:grid-cols-2 lg:grid-cols-3">{shows.slice(0, 3).map(s => <Tile key={s.slug} href={`/shows/${s.slug}`} art={s.art} name={s.name} sub={s.description} shape="aspect-video" />)}</div></section>}
    {only.includes("rjs") && rjs.length > 0 && <section className="sheet tone-blush" data-testid="showcase-rjs"><SectionHeader title="Student RJs" href="/rjs" />
      <div className="grid grid-cols-2 gap-gutter-lg lg:grid-cols-4 lg:gap-gutter-xl">{rjs.slice(0, 4).map((r, i) => <RJCard key={r.id} rj={r} index={i} compact />)}</div></section>}
    {only.includes("episodes") && episodes.length > 0 && <section className="sheet tone-butter" data-testid="showcase-episodes"><SectionHeader title="Podcasts" href="/podcasts" />
      <div className="grid grid-cols-2 gap-gutter-xl lg:grid-cols-3">{episodes.slice(0, 3).map(e => <Tile key={e.id} href={`/podcasts/${e.id}`} art={e.art} name={e.title} sub={e.description} shape="aspect-square max-h-[45svh] w-full" />)}</div></section>}
  </>);
}
