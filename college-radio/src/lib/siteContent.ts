import "server-only";
import { type Episode, type Programme, type RJ, type Show, type SiteData, sampleData } from "./data";

/**
 * Where the public pages get shows, RJs, podcasts and the weekly schedule.
 * - CONTROL_ROOM_API_URL + CONTROL_ROOM_READ_KEY set: read `<url>/content` (bearer = the control room's WEBSITE_READ_TOKEN), cached in this process.
 * - unset or unreachable: the built-in SAMPLE data, always reported as `source: "sample"` so the pages can say so.
 * Never throws. A failed refresh keeps serving the last good data (marked `stale`) for CONTENT_STALE_SECONDS, then falls back to the sample.
 */
export type ContentSource =
  | { source: "control-room"; stale: boolean; fetchedAt: number; data: SiteData }
  | { source: "sample"; reason: "not-configured" | "unreachable"; data: SiteData };

const secs = (v: string | undefined, d: number, min: number, max: number) => { const n = Number(v); return Number.isFinite(n) && n >= min && n <= max ? n : d; };
const ttlMs = () => secs(process.env.CONTENT_CACHE_SECONDS, 60, 0, 3600) * 1000;
const staleMs = () => secs(process.env.CONTENT_STALE_SECONDS, 3600, 0, 7 * 86400) * 1000;
const MAX_BYTES = 1_000_000;

type Good = { at: number; data: SiteData };
let good: Good | null = null;
let inflight: Promise<Good | null> | null = null;
let failedAt = 0; // after a failed refresh, do not retry for 10 s, so a dead control room does not slow every page by its timeout

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const slug = (v: unknown) => { const s = str(v, 60); return /^[a-z0-9][a-z0-9-]*$/.test(s) ? s : ""; };
const hueOf = (s: string) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
const links = (v: unknown) => (Array.isArray(v) ? v : []).slice(0, 8).flatMap((l: any) => {
  const label = str(l?.label, 30), href = str(l?.href, 300);
  try { const u = new URL(href); return label && (u.protocol === "https:" || u.protocol === "http:") ? [{ label, href: u.toString() }] : []; } catch { return []; }
});
const pic = (v: unknown) => (/^[0-9a-f]{32}\.(png|jpg|webp)$/.test(str(v, 40)) ? `/api/image/${v}` : undefined);
const arr = (v: unknown) => (Array.isArray(v) ? v.slice(0, 500) : []);
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Turns the control room's JSON into the shapes the pages use. Defensive: a bad item is skipped, it never breaks the page. */
export function mapContent(j: any): SiteData {
  const rjList = arr(j?.rjs).filter((r: any) => slug(r?.slug) && str(r?.name, 120));
  const showList = arr(j?.shows).filter((s: any) => slug(s?.slug) && str(s?.title, 120));
  const rjName = new Map<string, string>(rjList.map((r: any) => [r.slug, str(r.name, 120)]));
  const shows: Show[] = showList.map((s: any) => ({ slug: s.slug, name: str(s.title, 120), rjId: slug(s.rjSlug), category: str(s.category, 40) || "Show", hue: hueOf(s.slug), art: pic(s.image),
    description: str(s.description, 2000), social: links(s.social) }));
  const programmes: Programme[] = showList.flatMap((s: any) => arr(s.slots).filter((x: any) => Number.isInteger(x?.day) && x.day >= 0 && x.day <= 6 && HHMM.test(x?.start ?? "") && HHMM.test(x?.end ?? ""))
    .map((x: any): Programme => ({ id: `${s.slug}-${x.day}-${x.start}`, slug: s.slug, name: str(s.title, 120), rj: rjName.get(slug(s.rjSlug)) ?? "", day: x.day, start: x.start, end: x.end, description: str(s.description, 2000), hue: hueOf(s.slug), art: pic(s.image) })));
  const rjs: RJ[] = rjList.map((r: any) => { const sh = shows.find(x => x.rjId === r.slug);
    return { id: r.slug, name: str(r.name, 120), show: sh?.name ?? "", showSlug: sh?.slug, bio: str(r.bio, 2000), photo: pic(r.image), social: links(r.social) }; });
  const showName = new Map(shows.map(s => [s.slug, s.name]));
  const episodes: Episode[] = arr(j?.podcasts).filter((p: any) => slug(p?.slug) && str(p?.title, 120)).map((p: any): Episode => {
    let audioUrl: string | undefined; try { const u = new URL(str(p.url, 500)); if (u.protocol === "https:" || u.protocol === "http:") audioUrl = u.toString(); } catch { /* no audio */ }
    const d = str(p.publishedOn, 10);
    return { id: p.slug, art: pic(p.image), title: str(p.title, 120), description: str(p.description, 2000), host: rjName.get(slug(p.rjSlug)) ?? "", show: showName.get(slug(p.showSlug)) ?? "",
      category: str(p.category, 40) || "Podcast", date: /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : "", duration: Number.isFinite(p.durationSec) && p.durationSec > 0 ? Math.min(p.durationSec, 999999) : undefined, audioUrl };
  });
  return { programmes, rjs, shows, episodes };
}

async function fetchGood(): Promise<Good | null> {
  const base = (process.env.CONTROL_ROOM_API_URL || "").replace(/\/+$/, "");
  const key = process.env.CONTROL_ROOM_READ_KEY || "";
  try {
    const res = await fetch(`${base}/content`, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(4000), headers: { Authorization: `Bearer ${key}`, Accept: "application/json" } });
    if (!res.ok) throw new Error(`Control Room responded ${res.status}`);
    const text = await res.text();
    if (text.length > MAX_BYTES) throw new Error("Control Room reply too large");
    return { at: Date.now(), data: mapContent(JSON.parse(text)) };
  } catch (e) {
    console.error("website content not refreshed:", e instanceof Error ? e.message : e); // never logs the key
    return null;
  }
}

/** A list the Control Room has nothing for is filled with the demo one, so no page is bare before the station adds its own.
 *  SHOW_DEMO_CONTENT=0 turns this off. */
export function withDemo(d: SiteData): SiteData {
  if (process.env.SHOW_DEMO_CONTENT === "0") return d;
  const demo = { shows: !d.shows.length, rjs: !d.rjs.length, episodes: !d.episodes.length };
  if (!demo.shows && !demo.rjs && !demo.episodes) return d;
  // demo RJs must not link to a demo show that is not on the site
  const rjs = !demo.rjs ? d.rjs : demo.shows ? sampleData.rjs : sampleData.rjs.map(r => ({ ...r, show: "", showSlug: undefined }));
  return { demo, rjs, shows: demo.shows ? sampleData.shows : d.shows, programmes: demo.shows ? sampleData.programmes : d.programmes, episodes: demo.episodes ? sampleData.episodes : d.episodes };
}

export async function getSiteContent(): Promise<ContentSource> {
  if (!process.env.CONTROL_ROOM_API_URL || !process.env.CONTROL_ROOM_READ_KEY) return { source: "sample", reason: "not-configured", data: sampleData };
  const now = Date.now();
  if ((!good || now - good.at >= ttlMs()) && now - failedAt >= 10_000) {
    // One refresh at a time: parallel page renders share it.
    inflight ??= fetchGood().then(g => { if (g) { good = g; failedAt = 0; } else failedAt = Date.now(); return g; }).finally(() => { inflight = null; });
    await inflight;
  }
  if (!good || Date.now() - good.at > ttlMs() + staleMs()) return { source: "sample", reason: "unreachable", data: sampleData };
  const cur = good!;
  return { source: "control-room", stale: Date.now() - cur.at >= ttlMs() + 1, fetchedAt: cur.at, data: withDemo(cur.data) };
}

