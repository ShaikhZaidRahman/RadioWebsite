import { NextResponse } from "next/server";
import { getNowPlaying, upstreamCalls } from "@/lib/nowPlayingCache";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Cached now-playing + history for the player. Browsers call this, not AzuraCast, so N listeners cost one AzuraCast request per cache period. */
export async function GET() {
  const r = await getNowPlaying();
  if (!r.ok) return NextResponse.json({ error: r.reason }, { status: r.reason === "not-configured" ? 503 : 502, headers: { "Cache-Control": "no-store" } });
  return NextResponse.json(r.data, { headers: { "Cache-Control": "public, max-age=3, stale-while-revalidate=5", "X-NowPlaying-Age": String(Math.round(r.ageMs / 1000)), "X-NowPlaying-Stale": r.stale ? "1" : "0", "X-NowPlaying-Upstream-Calls": String(upstreamCalls.count) } });
}
