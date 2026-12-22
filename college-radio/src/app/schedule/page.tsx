import type { Metadata } from "next";
import { ProgrammeSchedule } from "@/components/ProgrammeSchedule";
import { PageTitle } from "@/components/ui";
import { config } from "@/lib/config";
import { getProgrammes, sourceLabel } from "@/lib/scheduleSource";
export const metadata: Metadata = { title: "Schedule" };
export const dynamic = "force-dynamic";
export default async function Page() { const { programmes, source } = await getProgrammes(); return (
  <div><PageTitle kicker="Weekly lineup" aside={<p className="font-mono text-label-sm text-on-surface-muted">{config.timezone === "Asia/Kolkata" ? "Times are in India time" : `Times in ${config.timezone}`}</p>}>Show schedule</PageTitle>
    <ProgrammeSchedule programmes={programmes} />
    <p data-testid="schedule-source" data-source={source} className="mt-gutter-xl font-body text-body-sm text-on-surface-muted">{sourceLabel(source)}</p></div>); }
