import { Showcase } from "@/components/Showcase";
import { SampleNote } from "@/components/SampleNote";
import { CtaBand } from "@/components/CtaBand";
import { PageHero } from "@/components/PageHero";
import { ShareButton } from "@/components/ShareButton";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { days, pick } from "@/lib/data";
import { getSiteContent } from "@/lib/siteContent";
import { SocialLink } from "@/components/SocialLink";
import { BackLink, Kicker, Placeholder } from "@/components/ui";
import { Slot } from "@/components/TimeFormat";
type P = { params: Promise<{ id: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> { const r = pick.rj((await getSiteContent()).data, (await params).id); return { title: r ? r.name : "RJ not found", description: r?.bio, openGraph: { title: r?.name, description: r?.bio, type: "profile" } }; }
export default async function Page({ params }: P) {
  const { data } = await getSiteContent(); const rj = pick.rj(data, (await params).id); if (!rj) notFound();
  const slots = pick.showsOfRj(data, rj.name);
  return (
    <>
      <PageHero tone="maroon" toy="rj" back={<BackLink href="/rjs">All RJs</BackLink>} kicker="Student RJ" title={rj.name} lead={rj.bio} />
      <section className="sheet tone-page">
      <SampleNote />
      <div className="grid items-start gap-gutter-xl md:grid-cols-[2fr_3fr]">
        <div className="space-y-gutter-lg">
          <div className="aspect-square overflow-hidden rounded-md border border-outline-variant">{rj.photo ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={rj.photo} alt={`Photo of ${rj.name}`} width={600} height={600} className="h-full w-full object-cover" /> : <Placeholder label={rj.name} className="h-full w-full !text-display-lg" />}</div>
          {rj.social.length > 0 && <div className="flex flex-wrap gap-gutter-sm">{rj.social.map(s => <SocialLink key={s.label} {...s} />)}</div>}
          <ShareButton title={rj.name} label="Share profile" />
        </div>
        <div>
          
          {rj.show && rj.showSlug && <Link href={`/shows/${rj.showSlug}`} className="mt-gutter-md flex items-center justify-between gap-gutter-md rounded-sm bg-secondary p-gutter-lg hover:opacity-90"><span><span className="block font-mono text-label-sm uppercase text-secondary-soft">Hosting</span><span className="font-title text-title-md">{rj.show}</span></span><ArrowRight className="h-5 w-5" aria-hidden /></Link>}
          
          <h2 className="mt-section border-t border-outline-variant pt-gutter-xl font-headline text-headline-md">When to tune in</h2>
          {slots.length ? <ul className="mt-gutter-md">{slots.map(s => <li key={s.id} className="flex flex-wrap items-baseline justify-between gap-x-gutter-md border-t border-outline-variant py-gutter-md"><span><span className="font-title text-title-md">{days[s.day]}</span> <Link href={`/shows/${s.slug}`} className="ml-gutter-sm font-body text-body-sm text-on-surface-muted hover:underline">{s.name}</Link></span><span className="font-mono text-mono-sm text-primary-soft"><Slot start={s.start} end={s.end} /></span></li>)}</ul> : <p className="mt-gutter-md font-body text-body-md text-on-surface-muted">No regular slot this week.</p>}
        </div>
      </div>
    </section>
    <Showcase only={["shows", "episodes"]} /><CtaBand title="Meet the rest of the crew" text="More student voices." links={[["/rjs", "Meet the RJs"], ["/schedule", "View the schedule"]]} />
    </>
  );
}
