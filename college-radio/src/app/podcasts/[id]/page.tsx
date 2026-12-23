import { Showcase } from "@/components/Showcase";
import { CtaBand } from "@/components/CtaBand";
import { PageHero } from "@/components/PageHero";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { fmtDuration, pick } from "@/lib/data";
import { getSiteContent } from "@/lib/siteContent";
import { EpisodeControls } from "@/components/EpisodeControls";
import { ShareButton } from "@/components/ShareButton";
import { BackLink, Badge, Kicker, Placeholder, card, cx } from "@/components/ui";
type P = { params: Promise<{ id: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> {
  const e = pick.episode((await getSiteContent()).data, (await params).id); return { title: e ? e.title : "Episode not found", description: e?.description, openGraph: { title: e?.title, description: e?.description, type: "article" }, twitter: { card: "summary" } };
}
export default async function Page({ params }: P) {
  const ep = pick.episode((await getSiteContent()).data, (await params).id); if (!ep) notFound();
  return (
    <>
      <PageHero tone="ink" toy="episode" back={<BackLink href="/podcasts">All podcasts</BackLink>} kicker={ep.category} title={ep.title} lead={ep.description} />
      <section className="sheet tone-page">
      <div className="grid items-start gap-gutter-xl md:grid-cols-[2fr_3fr]">
        <div className="aspect-video overflow-hidden rounded-md border border-outline-variant md:aspect-square">{ep.art ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={ep.art} alt={`${ep.title} artwork`} width={600} height={600} className="h-full w-full object-cover" /> : <Placeholder label={ep.show || ep.title} index={1} className="h-full w-full !text-display-lg" />}</div>
        <div className="space-y-gutter-lg">
          <div className="flex items-center justify-between gap-gutter-md md:justify-start"><Badge>{ep.category}</Badge><span className="font-mono text-mono-sm text-primary-soft">{ep.date && <time dateTime={ep.date}>{new Date(ep.date).toLocaleDateString("en-IN", { dateStyle: "long" })}</time>}{ep.duration ? `${ep.date ? " · " : ""}${fmtDuration(ep.duration)}` : ""}</span></div>
          
          <p className="font-title text-title-md text-primary-soft">{[ep.show, ep.host && `hosted by ${ep.host}`].filter(Boolean).join(" · ")}</p>
          
          <div><Kicker tone="muted" className="mb-gutter-sm">Episode audio</Kicker>
            {ep.audioUrl ? <EpisodeControls ep={{ ...ep, audioUrl: ep.audioUrl }} /> : <p role="note" className={cx(card, "p-gutter-lg font-body text-body-md text-on-surface-muted")}>Audio isn&apos;t available for this episode yet.</p>}</div>
          <ShareButton title={ep.title} label="Share episode" />
        </div>
      </div>
    </section>
    <Showcase only={["shows", "rjs"]} /><CtaBand title="Keep listening" text="More episodes on demand." links={[["/podcasts", "Browse podcasts"], ["/request", "Send a request"]]} />
    </>
  );
}
