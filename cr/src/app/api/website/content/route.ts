import { NextResponse } from "next/server";
import { storage } from "@/lib/adapters/storage";
import { handle } from "@/lib/guard";
import { websiteAuth } from "@/lib/website";
import { parseSlots, parseSocial } from "@/lib/contentFormat";

export const dynamic = "force-dynamic";

/**
 * Read-only content for the public website's server. Auth: Authorization: Bearer <WEBSITE_READ_TOKEN>. Disabled (404) when unset.
 * Only PUBLISHED shows/RJs/podcasts. `schedule` lists upcoming announcements that are heard on the web stream (destination
 * WEB_ONLY or BOTH), title and time only; PA-only entries, creators and internal ids are never exposed.
 */
export async function GET(req: Request) {
  return handle(async () => {
    const denied = await websiteAuth(req, "read");
    if (denied) return denied;
    const [shows, rjs, podcasts, schedule] = await Promise.all([storage.listContent("shows", true), storage.listContent("rjs", true), storage.listContent("podcasts", true), storage.listSchedule()]);
    const nowIso = new Date().toISOString();
    return NextResponse.json({
      generatedAt: nowIso,
      // Fields beyond slug/title/description (session 11) are what the public website's pages need. Unreadable legacy text gives empty slots/links, never an error.
      shows: shows.map((s) => ({ slug: s.slug, title: s.title, description: s.description, scheduleText: s.schedule_text, slots: parseSlots(String(s.schedule_text)).slots,
        image: s.image || null, rjSlug: s.rj_slug, category: s.category, social: parseSocial(String(s.social)).links })),
      rjs: rjs.map((r) => ({ slug: r.slug, name: r.name, bio: r.bio, image: r.image || null, social: parseSocial(String(r.social)).links })),
      podcasts: podcasts.map((p) => ({ slug: p.slug, title: p.title, description: p.description, url: p.url, image: p.image || null, showSlug: p.show_slug, rjSlug: p.rj_slug,
        category: p.category, publishedOn: p.published_on, durationSec: p.duration_sec ? Number(p.duration_sec) : null })),
      schedule: schedule.filter((e) => e.status === "scheduled" && e.run_at > nowIso && e.destination !== "PA_ONLY")
        .sort((a, b) => a.run_at.localeCompare(b.run_at)).slice(0, 50).map((e) => ({ title: e.title, runAt: e.run_at, destination: e.destination })),
    }, { headers: { "Cache-Control": "no-store" } });
  });
}
