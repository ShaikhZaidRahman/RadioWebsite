import { Showcase } from "@/components/Showcase";
import { SampleNote } from "@/components/SampleNote";
import { CtaBand } from "@/components/CtaBand";
import { PageHero } from "@/components/PageHero";
import { ShareButton } from "@/components/ShareButton";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, Clock } from "lucide-react";
import { days, pick } from "@/lib/data";
import { getSiteContent } from "@/lib/siteContent";
import { SocialLink } from "@/components/SocialLink";
import { BackLink, Kicker, Placeholder, card, cx } from "@/components/ui";
import { Slot } from "@/components/TimeFormat";
type P = { params: Promise<{ slug: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> {
  const s = pick.show((await getSiteContent()).data, (await params).slug); return { title: s ? s.name : "Show not found", description: s?.description, openGraph: { title: s?.name, description: s?.description } };
}
export default async function Page({ params }: P) {
  const { data } = await getSiteContent(); const show = pick.show(data, (await params).slug); if (!show) notFound();
  const rj = pick.rj(data, show.rjId); const slots = pick.slotsOf(data, show.slug);
  return (
    <>
      <PageHero tone="crimson" toy="show" back={<BackLink href="/schedule">Back to schedule</BackLink>} kicker={show.category} title={show.name} lead={show.description} />
      <section className="sheet tone-page">
      <SampleNote />
      <div className="grid items-start gap-gutter-xl md:grid-cols-[2fr_3fr]">
        <div className="space-y-gutter-lg">
          <div className="aspect-square overflow-hidden rounded-md border border-outline-variant">
            {show.art ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={show.art} alt={`${show.name} cover artwork`} width={600} height={600} className="h-full w-full object-cover" /> : <Placeholder label={show.name} index={1} className="h-full w-full !text-display-lg" />}
          </div>
          {show.social.length > 0 && <div className={cx(card, "p-gutter-md")}><h2 className="mb-gutter-sm font-mono text-label-sm uppercase text-on-surface-muted">Follow the show</h2><div className="flex flex-wrap gap-gutter-sm">{show.social.map(s => <SocialLink key={s.label} {...s} />)}</div></div>}
        </div>
        <div className="space-y-gutter-lg">
          
          
          
          <div className={cx(card, "flex gap-gutter-md p-gutter-md")}><Clock className="mt-0.5 h-5 w-5 shrink-0 text-primary-soft" aria-hidden />
            <div><h2 className="font-mono text-label-sm uppercase text-on-surface-muted">Broadcast times</h2>
              <ul className="font-label text-label-lg">{slots.map(s => <li key={s.id}>{days[s.day]}, <Slot start={s.start} end={s.end} /></li>)}</ul></div></div>
          {rj && (<div><Kicker tone="muted" className="mb-gutter-sm">Hosted by</Kicker>
            <Link href={`/rjs/${rj.id}`} className={cx(card, "flex items-center gap-gutter-md p-gutter-md hover:border-on-surface-muted")}>
              <span className="h-14 w-14 shrink-0 overflow-hidden rounded-sm">{rj.photo ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={rj.photo} alt="" width={56} height={56} loading="lazy" className="h-full w-full object-cover" /> : <Placeholder label={rj.name} className="h-full w-full !text-title-lg" />}</span>
              <span className="min-w-0 flex-1"><span className="block font-title text-title-md">{rj.name}</span><span className="line-clamp-2 font-body text-body-sm text-on-surface-muted">{rj.bio}</span></span><ArrowRight className="h-5 w-5 shrink-0" aria-hidden /></Link></div>)}
          <div className="border-t border-outline-variant pt-gutter-lg"><ShareButton title={show.name} label="Share show" /></div>
        </div>
      </div>
    </section>
    <Showcase only={["rjs", "episodes"]} /><CtaBand title="Got a dedication?" text="Send it to the studio." links={[["/request", "Send a request"], ["/schedule", "View the schedule"]]} />
    </>
  );
}
