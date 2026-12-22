import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { authentication } from "./adapters/authentication";
import { HttpError } from "./http";
import { canUser, type Permission } from "./permissions";
import type { SessionUser } from "./types";

type Guarded = { ok: true; user: SessionUser } | { ok: false; res: NextResponse };

/** True when there is no Origin header (not a browser cross-site request) or it names this host. "null" and junk are refused. */
export async function sameOrigin(): Promise<boolean> {
  const h = await headers();
  const origin = h.get("origin");
  if (!origin) return true;
  try { return new URL(origin).host === h.get("host"); } catch { return false; }
}

/** Server-side authentication + role check + same-origin check for every protected route. */
export async function guard(perm: Permission, opts: { mutating?: boolean } = {}): Promise<Guarded> {
  if (opts.mutating && !(await sameOrigin())) return { ok: false, res: NextResponse.json({ error: "Cross-origin request blocked" }, { status: 403 }) };
  const user = await authentication.currentUser();
  if (!user) return { ok: false, res: NextResponse.json({ error: "Not signed in" }, { status: 401 }) };
  if (!canUser(user, perm)) return { ok: false, res: NextResponse.json({ error: "Your role is not allowed to do this" }, { status: 403 }) };
  return { ok: true, user };
}

export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try { return await fn(); } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error(e);
    return NextResponse.json({ error: "Unexpected server error" }, { status: 500 });
  }
}

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  try { const b = await req.json(); if (b && typeof b === "object") return b as Record<string, unknown>; } catch { /* fallthrough */ }
  throw new HttpError(400, "Expected a JSON object body");
}
