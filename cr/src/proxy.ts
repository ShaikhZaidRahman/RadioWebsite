import { NextResponse, type NextRequest } from "next/server";
import { buildCsp, FIXED_CSP } from "./lib/csp";

// /api/website/* is called by the public website's server with a bearer token (no cookie); those routes verify the token themselves.
// /api/health is public (container health checks); it reveals only database and worker liveness.
// First line of defence only (cookie present). Real verification + role checks happen server-side in guard()/layout.
// Pages (not /api/*) get a per-request nonce CSP: Next reads the nonce from the request's CSP header and puts it on its own scripts.
// /api/* keeps the fixed policy from next.config.mjs.
// Next 16.5.1 answers 500 when a dynamic route segment has malformed percent-encoding (15.5 answered 400). Refuse it here. Re-checked in session 30 with this guard removed: still 500 (e.g. /shows/%), so keep it.
function badPath(req: NextRequest) {
  try { decodeURIComponent(req.nextUrl.pathname); return null; }
  catch { return new NextResponse("Bad Request", { status: 400, headers: { "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'" } }); }
}
function withCsp(req: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const csp = buildCsp(nonce);
  const headers = new Headers(req.headers);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", csp);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("Content-Security-Policy", csp);
  return res;
}
export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname.startsWith("/api/")) {
    if (pathname.startsWith("/api/auth/") || pathname.startsWith("/api/website/") || pathname === "/api/health") return badPath(req) ?? NextResponse.next();
    if (req.cookies.get("cr_session")) return badPath(req) ?? NextResponse.next();
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }
  if (pathname === "/login" || req.cookies.get("cr_session")) return badPath(req) ?? withCsp(req);
  const redirect = NextResponse.redirect(new URL("/login", req.url));
  redirect.headers.set("Content-Security-Policy", FIXED_CSP); // no body, but keep every response covered
  return redirect;
}
// Left out of the matcher because running the proxy makes Next buffer the whole request body first (and cut it at 10 MB):
// api/announcements (the upload; its handlers call guard() themselves), api/auth/login and api/website/* (public or token
// callers; their handlers read at most 4 KB). The proxy never blocked login or website calls anyway.
// Prefetches are left out too: they return no HTML, so they need no nonce.
export const config = { matcher: [{ source: "/((?!_next/static|_next/image|favicon.ico|api/announcements$|api/auth/login$|api/website/).*)", missing: [{ type: "header", key: "next-router-prefetch" }, { type: "header", key: "purpose", value: "prefetch" }] },
  // Any path with "%" runs the proxy even on a prefetch, so badPath() cannot be skipped by sending a prefetch header.
  { source: "/((?!_next/static|_next/image|api/website/).*%.*)" }] };
