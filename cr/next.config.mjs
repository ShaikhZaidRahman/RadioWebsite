/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ["pg"], // pg is loaded with require() at runtime, not bundled
  async headers() {
    // Page CSP (nonce-based script-src) is set per request in src/proxy.ts. /api/* gets a fixed, locked-down one (same string as FIXED_CSP in src/lib/csp.ts).
    const common = [
      { key: "X-Frame-Options", value: "DENY" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "same-origin" },
      { key: "Strict-Transport-Security", value: "max-age=15552000" }, // ignored by browsers over plain http
    ];
    return [
      { source: "/(.*)", headers: common },
      { source: "/api/:path*", headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'" }] },
    ];
  },
};
export default nextConfig;
