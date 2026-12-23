import { Showcase } from "@/components/Showcase";
import { SampleNote } from "@/components/SampleNote";
import { CtaBand } from "@/components/CtaBand";
import { PageHero } from "@/components/PageHero";
import type { Metadata } from "next";
import { ProgrammeSchedule } from "@/components/ProgrammeSchedule";
import { config } from "@/lib/config";
import { getProgrammes, sourceLabel } from "@/lib/scheduleSource";
export const metadata: Metadata = { title: "Schedule" };
export const dynamic = "force-dynamic";
export default async function Page() { const { programmes, source } = await getProgrammes(); return (
  <><PageHero tone="ink" toy="schedule" counts={[0, 1, 2, 3, 4, 5, 6].map((d) => programmes.filter((p) => p.day === d).length)} title="Show schedule" lead={config.timezone === "Asia/Kolkata" ? "Times are in India time." : `Times in ${config.timezone}.`} />
    <section className="sheet tone-page">
      <SampleNote /><ProgrammeSchedule programmes={programmes} />
    <p data-testid="schedule-source" data-source={source} className="mt-gutter-xl font-body text-body-sm text-on-surface-muted">{sourceLabel(source)}</p></section><Showcase only={["rjs", "episodes"]} /><CtaBand title="Meet the voices" text="The students behind the shows." links={[["/rjs", "Meet the RJs"], ["/request", "Send a request"]]} />
    </>); }
