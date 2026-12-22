import { config } from "./config";
export type Track = { title: string; artist: string; art?: string; playedAt?: number };
export type NowPlayingData = { online: boolean; live: boolean; rj?: string; current: Track; history: Track[] };
const t = (s: any, playedAt?: number): Track => ({ title: s?.title || "Unknown title", artist: s?.artist || "Unknown artist", art: s?.art || undefined, playedAt: typeof playedAt === "number" ? playedAt : undefined });
export const isConfigured = () => Boolean(config.baseUrl && config.stationId);
/** Pure: AzuraCast's now-playing JSON -> what the site shows. Used by the server route. */
export function parseNowPlaying(d: any): NowPlayingData {
  return { online: d?.is_online !== false, live: Boolean(d?.live?.is_live), rj: d?.live?.is_live ? d.live.streamer_name : undefined,
    current: t(d?.now_playing?.song), history: (Array.isArray(d?.song_history) ? d.song_history : []).slice(0, 20).map((h: any) => t(h?.song, h?.played_at)) };
}
/** Browser side: asks THIS site's /api/now-playing (cached on the server for a few seconds), never AzuraCast directly. */
export async function fetchNowPlaying(signal?: AbortSignal): Promise<NowPlayingData> {
  const res = await fetch("/api/now-playing", { signal, cache: "no-store" });
  if (!res.ok) throw new Error(`Now-playing responded ${res.status}`);
  return res.json();
}
