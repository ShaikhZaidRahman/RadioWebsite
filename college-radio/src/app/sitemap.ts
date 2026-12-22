import type { MetadataRoute } from "next";
import { getSiteContent } from "@/lib/siteContent";
export const dynamic = "force-dynamic"; // built per request: uses the live content and the runtime NEXT_PUBLIC_SITE_URL
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const site = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
  const { data: { episodes, rjs, shows } } = await getSiteContent();
  const paths = ["", "/listen", "/request", "/schedule", "/rjs", "/podcasts", "/about", ...rjs.map(r => `/rjs/${r.id}`), ...episodes.map(e => `/podcasts/${e.id}`), ...shows.map(s => `/shows/${s.slug}`)];
  return paths.map(p => ({ url: site + p }));
}
