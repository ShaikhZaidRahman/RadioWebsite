import { azuraConfigured, config } from "../config";
import type { StationSnapshot } from "../types";

/** AzuraCastAdapter: read-only station information via documented AzuraCast endpoints. */
export interface AzuraCastAdapter { getSnapshot(): Promise<StationSnapshot> }

const DEMO_TRACKS = [
  { artist: "Campus Collective", title: "Morning Quad", album: "Open Mic Vol. 2", duration: 214 },
  { artist: "The Lecture Hall", title: "Late Submission", album: "Deadlines", duration: 187 },
  { artist: "Ananya Rao", title: "Monsoon Bus Ride", album: "City Lines", duration: 241 },
  { artist: "Neon Library", title: "Quiet Zone", album: "Stacks", duration: 198 },
  { artist: "Hostel Band", title: "Mess Hall Blues", album: "Third Floor", duration: 226 },
];

export function demoSnapshot(reason: string | null): StationSnapshot {
  const total = DEMO_TRACKS.reduce((n, t) => n + t.duration, 0);
  let t = Math.floor(Date.now() / 1000) % total, idx = 0;
  while (t >= DEMO_TRACKS[idx].duration) { t -= DEMO_TRACKS[idx].duration; idx++; }
  const cur = DEMO_TRACKS[idx];
  return {
    mode: "demo", reason, online: true, stationName: "iLEAD Radio (demo)",
    nowPlaying: { ...cur, playlist: "Campus Rotation", elapsed: t },
    history: [1, 2, 3].map((n) => {
      const tr = DEMO_TRACKS[(idx - n + DEMO_TRACKS.length * 2) % DEMO_TRACKS.length];
      return { artist: tr.artist, title: tr.title, playedAt: new Date(Date.now() - (t + n * 200) * 1000).toISOString() };
    }),
    isLiveDj: false, djName: null, listeners: 18 + (Math.floor(Date.now() / 60000) % 9),
    streamUrl: null, streamOk: null, uptime: null, fallbackActive: false, fetchedAt: new Date().toISOString(),
  };
}

/** AzuraCast may return an absolute or a root-relative artwork address. Returns an absolute http(s) URL on the configured AzuraCast origin, or null. */
function artUrl(raw: unknown, base: string): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try { const u = new URL(raw.trim(), base + "/"); return /^https?:$/.test(u.protocol) ? u.toString() : null; } catch { return null; }
}

async function checkStream(url: string): Promise<boolean> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 4000);
  try {
    const res = await fetch(url, { signal: ctl.signal, cache: "no-store" });
    ctl.abort(); // headers are enough; do not download the stream
    return res.ok;
  } catch { return false; } finally { clearTimeout(timer); }
}

class HttpAzuraCast implements AzuraCastAdapter {
  private cache: { at: number; snap: StationSnapshot } | null = null;

  async getSnapshot(): Promise<StationSnapshot> {
    if (!azuraConfigured()) return demoSnapshot("AzuraCast is not configured (AZURACAST_BASE_URL / AZURACAST_STATION_ID missing).");
    if (this.cache && Date.now() - this.cache.at < 4000) return this.cache.snap;
    try {
      const { baseUrl, stationId, apiKey } = config.azura;
      const res = await fetch(`${baseUrl}/api/nowplaying/${encodeURIComponent(stationId)}`, {
        headers: apiKey ? { "X-API-Key": apiKey } : {}, cache: "no-store", signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) throw new Error(`AzuraCast responded with HTTP ${res.status}`);
      const d = await res.json();
      const np = d.now_playing;
      const listenUrl: string | null = d.station?.listen_url ?? null;
      const snap: StationSnapshot = {
        mode: "live", reason: null, online: Boolean(d.is_online), stationName: d.station?.name ?? "Station",
        nowPlaying: np?.song ? {
          artist: np.song.artist ?? "", title: np.song.title ?? np.song.text ?? "", album: np.song.album ?? "",
          playlist: np.playlist ?? "", elapsed: np.elapsed ?? 0, duration: np.duration ?? 0,
          art: artUrl(np.song.art, baseUrl),
        } : null,
        history: (d.song_history ?? []).slice(0, 5).map((h: any) => ({
          artist: h.song?.artist ?? "", title: h.song?.title ?? h.song?.text ?? "", playedAt: new Date((h.played_at ?? 0) * 1000).toISOString(),
        })),
        isLiveDj: Boolean(d.live?.is_live), djName: d.live?.is_live ? d.live?.streamer_name || "Live DJ" : null,
        listeners: typeof d.listeners?.current === "number" ? d.listeners.current : null,
        streamUrl: listenUrl, streamOk: listenUrl ? await checkStream(listenUrl) : null,
        uptime: null, // not provided by the now-playing endpoint
        fallbackActive: null, // not reported by the now-playing endpoint
        fetchedAt: new Date().toISOString(),
      };
      this.cache = { at: Date.now(), snap };
      return snap;
    } catch (e) {
      return demoSnapshot(`Could not reach AzuraCast: ${e instanceof Error ? e.message : "unknown error"}`);
    }
  }
}

export const azuracast: AzuraCastAdapter = new HttpAzuraCast();
