import { Showcase } from "@/components/Showcase";
import { CtaBand } from "@/components/CtaBand";
import { PageHero } from "@/components/PageHero";
import type { Metadata } from "next";
import Link from "next/link";
import { Mail, MapPin, Phone } from "lucide-react";
import { config } from "@/lib/config";
import { SocialLink } from "@/components/SocialLink";
import { Kicker, btnSecondary, card, cx } from "@/components/ui";
export const metadata: Metadata = { title: "About" };
const P = ({ k, t, className, children }: { k: string; t: string; className?: string; children: React.ReactNode }) => (
  <section className={cx(card, "p-gutter-xl", className)}><Kicker tone="soft" className="mb-gutter-sm">{k}</Kicker><h2 className="font-headline text-headline-md">{t}</h2><div className="mt-gutter-sm font-body text-body-md">{children}</div></section>);
/** "About the college": only facts that are set. Nothing set = no section. Source of the defaults: the college's own website (see lib/config.ts). */
function College() {
  const c = config.college;
  const facts = [c.established && ["Established", c.established], c.affiliation && ["Affiliated to", c.affiliation]].filter(Boolean) as [string, string][];
  const socials = [["Instagram", c.instagram], ["Facebook", c.facebook], ["LinkedIn", c.linkedin]].filter(([, h]) => h) as [string, string][];
  if (!c.fullName && !c.summary && !facts.length && !c.phone && !c.email && !c.website && !socials.length) return null;
  const link = "text-secondary-soft hover:underline";
  return (
    <section className={cx(card, "p-gutter-xl md:col-span-3")} aria-labelledby="about-college" data-testid="about-college">
      <Kicker tone="soft" className="mb-gutter-sm">Our college</Kicker>
      <h2 id="about-college" className="font-headline text-headline-md">About the college</h2>
      <div className="mt-gutter-sm grid gap-gutter-lg font-body text-body-md md:grid-cols-2">
        <div className="space-y-gutter-md text-on-surface-muted">
          {c.fullName && <p className="text-on-surface">{c.fullName}</p>}
          {c.summary && <p>{c.summary}</p>}
          {facts.length > 0 && <dl className="space-y-1">{facts.map(([k, v]) => <div key={k} className="flex flex-wrap gap-x-gutter-md"><dt className="text-on-surface">{k}</dt><dd>{v}</dd></div>)}</dl>}
        </div>
        <div className="space-y-gutter-md">
          {c.phone && <p className="flex gap-gutter-md"><Phone className="h-5 w-5 shrink-0 text-primary-soft" aria-hidden /><span><a href={`tel:${c.phone.replace(/[^+\d]/g, "")}`} className={link}>{c.phone}</a><span className="text-on-surface-muted"> (admissions)</span></span></p>}
          {c.email && <p className="flex gap-gutter-md"><Mail className="h-5 w-5 shrink-0 text-primary-soft" aria-hidden /><a href={`mailto:${c.email}`} className={cx(link, "break-all")}>{c.email}</a></p>}
          {c.website && <p><a href={c.website} target="_blank" rel="noopener noreferrer" className={link}>Official website: {new URL(c.website).host}<span className="sr-only"> (opens in a new tab)</span></a></p>}
          {socials.length > 0 && <div className="flex flex-wrap gap-gutter-md">{socials.map(([l, h]) => <SocialLink key={l} label={l} href={h} />)}</div>}
        </div>
      </div>
      <p className="mt-gutter-md font-body text-body-sm text-on-surface-muted">Details as published on the college&apos;s own website.</p>
    </section>
  );
}
export default function Page() { return (
  <><PageHero tone="maroon" toy="about" title={`About ${config.name}`} lead={config.collegeName} /><section className="sheet tone-page">
    <div className="grid gap-gutter-lg md:grid-cols-3">
      <P k="The station" t="Who we are" className="text-on-surface-muted [&_h2]:text-on-surface">{config.aboutWho}</P>
      <P k="Looking ahead" t="Vision" className="border-secondary !bg-secondary">{config.about.vision}</P>
      <P k="Every day" t="Mission" className="text-on-surface-muted [&_h2]:text-on-surface">{config.about.mission}</P>
      <P k="Join in" t="Get involved" className="border-primary !bg-primary [&>p]:!text-white md:col-span-2">{config.about.involved}
        <div className="mt-gutter-lg flex flex-wrap gap-gutter-md"><Link href="/request" className="inline-flex min-h-11 items-center rounded-full bg-on-surface px-gutter-xl font-label text-label-lg text-surface hover:opacity-90">Request a song</Link><Link href="/rjs" className={btnSecondary}>Meet the RJs</Link></div></P>
      <P k="Find us" t="Contact">
        <p className="flex gap-gutter-md border-t border-outline-variant pt-gutter-md text-on-surface-muted"><MapPin className="h-5 w-5 shrink-0 text-primary-soft" aria-hidden />{config.address}</p>
        <p className="mt-gutter-md flex gap-gutter-md"><Mail className="h-5 w-5 shrink-0 text-primary-soft" aria-hidden /><a href={`mailto:${config.contactEmail}`} className="break-all text-secondary-soft hover:underline">{config.contactEmail}</a></p>
        {(config.social.instagram || config.social.youtube) && <div className="mt-gutter-lg flex flex-wrap gap-gutter-sm">{config.social.instagram && <SocialLink label="Instagram" href={config.social.instagram} compact />}{config.social.youtube && <SocialLink label="YouTube" href={config.social.youtube} compact />}</div>}
      </P>
      <College />
    </div>
  </section><Showcase only={["shows", "rjs", "episodes"]} /><CtaBand title="Come and be heard" text="Start with a song request." links={[["/request", "Send a request"], ["/schedule", "View the schedule"]]} />
    </>); }
