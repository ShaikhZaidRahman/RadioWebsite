let remotePatterns = [];
try { const u = new URL(process.env.NEXT_PUBLIC_AZURACAST_BASE_URL || ""); remotePatterns = [{ protocol: u.protocol.replace(":", ""), hostname: u.hostname, ...(u.port ? { port: u.port } : {}) }]; } catch { /* AzuraCast not configured */ }
// Page CSP (nonce-based script-src) is set per request in src/proxy.ts. API responses and /_next/image get a fixed one.
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=15552000" }, // ignored by browsers over plain http
];
/** @type {import("next").NextConfig} */
export default { distDir: process.env.NEXT_DIST_DIR || ".next", reactStrictMode: true, poweredByHeader: false, images: { remotePatterns, minimumCacheTTL: 60 }, async rewrites() { return [{ source: "/listen/college_radio/:file", destination: "http://localhost:8888/listen/college_radio/:file" }]; }, async headers() { return [{ source: "/(.*)", headers: securityHeaders }, { source: "/api/:path*", headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; frame-ancestors 'none'" }] }, { source: "/_next/image", headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; frame-ancestors 'none'" }] }]; } };
