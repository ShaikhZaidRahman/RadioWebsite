import crypto from "crypto";
import { NextResponse } from "next/server";
import { config } from "./config";
import { clientIp } from "./clientIp";
import { rateLimit } from "./rateLimit";
import { HttpError } from "./http";

export const MIN_TOKEN_LEN = 32;
export const MAX_BODY_BYTES = 4096;

/** Constant-time string compare: both sides are hashed to a fixed length first, so neither length nor content leaks through timing. */
export function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

/**
 * Bearer-token check for the website endpoints. Returns a Response to send, or null when the caller is allowed.
 * - token unset (or shorter than 32 chars): the endpoint is DISABLED and answers 404, as if it did not exist.
 * - wrong or missing token: 401. Failed attempts are rate limited per source (shared via the database).
 * The two tokens are independent: the read token cannot post requests and the requests token cannot read content.
 */
export async function websiteAuth(req: Request, which: "requests" | "read"): Promise<NextResponse | null> {
  const expected = which === "requests" ? config.website.requestsToken : config.website.readToken;
  if (expected.length < MIN_TOKEN_LEN) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "");
  if (m && safeEqual(m[1], expected)) return null;
  if (!(await rateLimit(`website:authfail:${clientIp(req)}`, 20, 60_000))) return NextResponse.json({ error: "Too many failed attempts" }, { status: 429, headers: { "Retry-After": "60" } });
  return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: { "WWW-Authenticate": 'Bearer realm="college-radio-website"' } });
}

/** Reads at most `max` bytes. Stops reading as soon as the body is larger, so a chunked upload cannot be buffered whole. */
async function readCapped(req: Request, max: number): Promise<string> {
  if (Number(req.headers.get("content-length") ?? 0) > max) throw new HttpError(413, "Request body too large");
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { void reader.cancel().catch(() => { /* connection already gone */ }); throw new HttpError(413, "Request body too large"); }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Reads a small JSON object body; refuses anything over 4 KB before parsing. */
export async function readSmallJson(req: Request): Promise<Record<string, unknown>> {
  const text = await readCapped(req, MAX_BODY_BYTES);
  try { const b = JSON.parse(text); if (b && typeof b === "object" && !Array.isArray(b)) return b as Record<string, unknown>; } catch { /* fallthrough */ }
  throw new HttpError(400, "Expected a JSON object body");
}

/** Optional free-text field: strips control characters, collapses whitespace (newlines kept as single spaces), trims, enforces max length. */
export function cleanText(v: unknown, name: string, max: number, required = false): string {
  if (v == null || v === "") { if (required) throw new HttpError(400, `${name} is required`); return ""; }
  if (typeof v !== "string") throw new HttpError(400, `${name} must be text`);
  const s = v.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim();
  if (required && !s) throw new HttpError(400, `${name} is required`);
  if (s.length > max) throw new HttpError(400, `${name} must be at most ${max} characters`);
  return s;
}
