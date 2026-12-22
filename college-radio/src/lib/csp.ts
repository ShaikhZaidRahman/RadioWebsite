/** Content-Security-Policy for page responses, built per request with a fresh nonce (src/proxy.ts). Edge-safe: no Node imports. */
const origin = (u: string | undefined) => { try { return u ? new URL(u).origin : ""; } catch { return ""; } };
export function buildCsp(nonce: string, dev = process.env.NODE_ENV !== "production"): string {
  const stream = origin(process.env.NEXT_PUBLIC_RADIO_STREAM_URL), hlsO = origin(process.env.NEXT_PUBLIC_RADIO_HLS_URL), az = origin(process.env.NEXT_PUBLIC_AZURACAST_BASE_URL);
  const list = (...x: string[]) => [...new Set(x.filter(Boolean))].join(" ");
  return [
    "default-src 'self'",
    // Scripts: only Next's own, tagged with this request's nonce; 'strict-dynamic' lets those load the chunks they need. No unsafe-inline, no unsafe-eval (dev mode only needs eval).
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",   // React style="" attributes (gradients/hues); styles cannot run script
    `img-src ${list("'self'", "data:", "blob:", az)}`,
    "font-src 'self'",
    // Live stream (Icecast and HLS segments via MSE blob:) and podcast audio, which the Control Room lets staff host on any https address.
    `media-src ${list("'self'", "blob:", "https:", stream, hlsO)}`,
    `connect-src ${list("'self'", hlsO)}`,   // now-playing goes through this site's own /api/now-playing
    "worker-src 'self' blob:",               // hls.js transmuxer
    "object-src 'none'", "base-uri 'self'", "frame-ancestors 'none'", "form-action 'self'",
  ].join("; ");
}
