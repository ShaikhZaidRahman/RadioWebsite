import { Showcase } from "@/components/Showcase";
import { SampleNote } from "@/components/SampleNote";
import { CtaBand } from "@/components/CtaBand";
import { PageHero } from "@/components/PageHero";
import type { Metadata } from "next";
import { RJCard } from "@/components/RJCard";
import { config } from "@/lib/config";
import { getSiteContent } from "@/lib/siteContent";
export const metadata: Metadata = { title: "Our RJs" };
export default async function Page() { const { data: { rjs } } = await getSiteContent(); return (
  <><PageHero tone="blush" toy="rjs" title="RJ profiles" lead={`The student voices of ${config.collegeName}.`} /><section className="sheet tone-page">
      <SampleNote />
    {rjs.length === 0 && <p className="font-body text-body-md text-on-surface-muted">No RJs are listed yet.</p>}
    <div className="grid grid-cols-2 gap-gutter-md lg:grid-cols-3">{rjs.map((r, i) => <RJCard key={r.id} rj={r} index={i} />)}</div></section><Showcase only={["shows", "episodes"]} /><CtaBand title="Find their shows" text="See who is on, and when." links={[["/schedule", "View the schedule"], ["/request", "Send a request"]]} />
    </>); }
