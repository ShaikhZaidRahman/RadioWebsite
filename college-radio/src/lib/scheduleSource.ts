import "server-only";
import type { Programme } from "./data";
import { getAzuraCastSchedule } from "./azuracastSchedule";
import { getSiteContent } from "./siteContent";

/** Which source the public schedule, ON AIR and Up next come from. AzuraCast when configured and answering (or stale), else the Control Room content, else the sample. */
export type ScheduleSource = "azuracast" | "azuracast-stale" | "control-room" | "sample";
export async function getProgrammes(): Promise<{ programmes: Programme[]; source: ScheduleSource }> {
  const az = await getAzuraCastSchedule();
  if (az.ok && az.programmes.length > 0) return { programmes: az.programmes, source: az.stale ? "azuracast-stale" : "azuracast" };
  const c = await getSiteContent();
  return { programmes: c.data.programmes, source: c.source === "control-room" && !c.data.demo?.shows ? "control-room" : "sample" };
}
export const sourceLabel = (s: ScheduleSource) => s === "sample" && process.env.SHOW_SAMPLE_LABELS !== "1" ? "" : s === "azuracast" ? "Schedule source: station software (AzuraCast)." : s === "azuracast-stale" ? "Schedule source: station software (AzuraCast), last known copy; the station is not answering right now." : s === "control-room" ? "Schedule source: Control Room." : "Schedule source: built-in sample data.";
