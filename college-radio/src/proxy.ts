import fs from "node:fs";
import path from "node:path";
import { NextResponse, type NextRequest } from "next/server";
import { buildCsp } from "./lib/csp";

// Next 16.5.1 answers 500 when a dynamic route segment has malformed percent-encoding (15.5 answered 400). Refuse it here. Re-checked in session 30 with this guard removed: still 500 (e.g. /shows/%), so keep it.
function badPath(req: NextRequest) {
  try { decodeURIComponent(req.nextUrl.pathname); return null; }
  catch { return new NextResponse("Bad Request", { status: 400, headers: { "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'" } }); }
}
// Next 16.5.1 (Turbopack builds) cannot render the 405/416 answers of its own static-file server for files in public/: an app-only build has no
// pages-router /_error, so a wrong method or a bad Range header on e.g. /demo/sample-episode.mp3 became a plain 500 (15.5 answered 405 / 416).
// Only for a request that names an EXISTING file in public/ and is either not GET/HEAD or carries a Range header, answer those two cases here,
// the way Next 15 did. Everything else (every valid request, every non-file path, anything unexpected) goes through unchanged.
const PUBLIC_DIR = path.join(process.cwd(), "public");
const SECURITY = { "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'", "X-Content-Type-Options": "nosniff" };
/** Same rule as range-parser (used by Next's file server, option combine): 416 only when no usable byte range is left. */
function rangeUnsatisfiable(size: number, header: string): boolean {
  if (!/^ *bytes=/.test(header)) return false; // not a bytes range: the file server ignores it
  const parts = header.slice(header.indexOf("=") + 1).split(",");
  for (const part of parts) {
    const [a, b] = part.split("-");
    let start = parseInt(a, 10), end = parseInt(b, 10);
    if (Number.isNaN(start)) { start = size - end; end = size - 1; } else if (Number.isNaN(end)) end = size - 1;
    if (end > size - 1) end = size - 1;
    if (!(Number.isNaN(start) || Number.isNaN(end) || start > end || start < 0)) return false;
  }
  return true;
}
function publicFileGuard(req: NextRequest) {
  try {
    const method = req.method;
    const range = req.headers.get("range");
    if ((method === "GET" || method === "HEAD") && range === null) return null;
    const rel = decodeURIComponent(req.nextUrl.pathname).replace(/^\/+/, "");
    if (rel.includes("\0")) return null;
    const file = path.resolve(PUBLIC_DIR, rel);
    if (!file.startsWith(PUBLIC_DIR + path.sep)) return null;
    const st = fs.statSync(file, { throwIfNoEntry: false });
    if (!st || !st.isFile()) return null;
    if (method !== "GET" && method !== "HEAD") return new NextResponse("Method Not Allowed", { status: 405, headers: { ...SECURITY, Allow: "GET, HEAD" } });
    if (range !== null && req.headers.get("if-range") === null && rangeUnsatisfiable(st.size, range)) return new NextResponse("Range Not Satisfiable", { status: 416, headers: { ...SECURITY, "Content-Range": `bytes */${st.size}` } });
    return null;
  } catch { return null; }
}
/** Per-request nonce CSP for pages. Next reads the nonce from the request's CSP header and puts it on its own scripts. API routes are not matched (they get a fixed CSP from next.config.mjs and no body buffering). */
export function proxy(req: NextRequest) {
  const bad = badPath(req);
  if (bad) return bad;
  const fileAnswer = publicFileGuard(req);
  if (fileAnswer) return fileAnswer;
  const nonce = btoa(crypto.randomUUID());
  const csp = buildCsp(nonce);
  const headers = new Headers(req.headers);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", csp);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("Content-Security-Policy", csp);
  return res;
}
// No `missing` prefetch-header conditions: a page requested with next-router-prefetch or "purpose: prefetch" used to skip this proxy and was answered WITHOUT the nonce CSP (found in part 14 by scripts/cache-audit.test.mjs).
export const config = { matcher: [{ source: "/((?!api/|_next/static|_next/image|favicon.ico).*)" },
  { source: "/((?!api/|_next/static|_next/image).*%.*)" }] };
