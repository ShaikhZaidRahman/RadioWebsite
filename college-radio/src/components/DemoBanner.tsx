import { CloudOff, Info } from "lucide-react";
import { getSiteContent } from "@/lib/siteContent";
/** Says where the shows, RJs, schedule and podcasts on screen come from, whenever it is not the Control Room's current data. */
export async function DemoBanner() {
  const c = await getSiteContent();
  const cls = "flex items-center justify-center gap-gutter-md px-page-margin py-gutter-sm font-body text-body-sm";
  const icon = "h-4 w-4 shrink-0";
  if (c.source === "sample" && process.env.SHOW_SAMPLE_LABELS !== "1") return null;
  if (c.source === "sample") return <p role="note" data-content-source="sample" className={`${cls} tone-butter`}><Info className={`${icon} text-primary-soft`} aria-hidden />{c.reason === "unreachable"
    ? "Sample content: the control room can't be reached right now, so shows, RJs, schedule and podcasts below are placeholders. The live player and now-playing data still come from the station."
    : "Sample content: shows, RJs, schedule and podcasts are placeholders (no control room connected). Only the live player and now-playing data come from the station."}</p>;
  if (c.stale) return <p role="note" data-content-source="stale" className={`${cls} tone-maroon`}><CloudOff className={`${icon} text-primary-soft`} aria-hidden />Showing the last saved shows, RJs and schedule. The control room can&apos;t be reached, so they may be out of date.</p>;
  return null;
}
