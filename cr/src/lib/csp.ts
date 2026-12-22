/** Content-Security-Policy for the control room's PAGES, built per request with a fresh nonce (src/proxy.ts). Edge-safe: no Node imports.
 *  Scripts: only Next's own, tagged with this request's nonce ('strict-dynamic' lets them load their chunks); no unsafe-inline, no unsafe-eval in production.
 *  Styles keep 'unsafe-inline' (React style="" attributes; styles cannot run script). Audio previews come from this origin (/api/announcements/:id/audio, /api/tts/:id). */
/** Origin (scheme, host, port) of the configured AzuraCast, or "" when unset or not http(s). The only outside source pages may play from. */
function stationOrigin(base = process.env.AZURACAST_BASE_URL): string {
  try { const u = new URL((base || "").trim()); return /^https?:$/.test(u.protocol) ? ` ${u.origin}` : ""; } catch { return ""; }
}
function streamOrigin(): string { return stationOrigin(process.env.AZURACAST_STREAM_ORIGIN); }
export function buildCsp(nonce: string, dev = process.env.NODE_ENV !== "production"): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob:${stationOrigin()}`,
    "font-src 'self'",
    `media-src 'self' blob:${stationOrigin()}${streamOrigin()}`,
    "connect-src 'self'",
    "worker-src 'self' blob:",
    "object-src 'none'", "base-uri 'self'", "frame-ancestors 'none'", "form-action 'self'",
  ].join("; ");
}
/** Fixed policy for /api/* responses (JSON, audio) and for redirects: nothing may load or run from them. next.config.mjs repeats this exact string for /api/*. */
export const FIXED_CSP = "default-src 'none'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'";
