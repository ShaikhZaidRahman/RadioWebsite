/**
 * Connection details a presenter types into BUTT or Mixxx to speak live. The audio goes from that program straight to AzuraCast's own
 * streamer (DJ) port; it does NOT pass through the Control Room. Nothing secret is here: the streamer password lives in AzuraCast only.
 * Settings (all optional, none secret): LIVE_SOURCE_HOST, LIVE_SOURCE_PORT, LIVE_SOURCE_MOUNT. A value that is missing or malformed is
 * returned as null and the page tells the person to copy it from AzuraCast (Station > Streamers / DJs), never a guessed number.
 */
export interface LiveSourceInfo { host: string | null; port: number | null; mount: string | null; hostFrom: "LIVE_SOURCE_HOST" | "AZURACAST_BASE_URL" | null }

const HOST_RE = /^[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/;
const MOUNT_RE = /^\/[A-Za-z0-9._~/-]{0,100}$/;

export function liveSourceInfo(env: Record<string, string | undefined> = process.env): LiveSourceInfo {
  const set = (env.LIVE_SOURCE_HOST ?? "").trim();
  let host: string | null = null, hostFrom: LiveSourceInfo["hostFrom"] = null;
  if (set) { if (HOST_RE.test(set)) { host = set; hostFrom = "LIVE_SOURCE_HOST"; } }
  else {
    try { const h = new URL((env.AZURACAST_BASE_URL ?? "").trim()).hostname; if (h && HOST_RE.test(h)) { host = h; hostFrom = "AZURACAST_BASE_URL"; } } catch { /* not configured */ }
  }
  const p = Number((env.LIVE_SOURCE_PORT ?? "").trim());
  const port = Number.isInteger(p) && p >= 1 && p <= 65535 ? p : null;
  const m = (env.LIVE_SOURCE_MOUNT ?? "").trim();
  const mount = m === "" ? null : MOUNT_RE.test(m) ? m : null;
  return { host, port, mount, hostFrom };
}
