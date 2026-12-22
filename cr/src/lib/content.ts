import { ContentConflictError } from "./adapters/storage";
import { HttpError, oneOf } from "./http";
import { CONTENT_FIELDS, CONTENT_KINDS, type ContentKind } from "./types";
import { cleanText } from "./website";
import { isDate, parseSlots, parseSocial } from "./contentFormat";

export const kindOf = (k: string): ContentKind => {
  if (!(CONTENT_KINDS as string[]).includes(k)) throw new HttpError(404, "Unknown content type");
  return k as ContentKind;
};

/** Validates a JSON body into the exact set of columns that may be written (unknown keys are ignored, never passed to SQL). */
export function contentValues(kind: ContentKind, body: Record<string, unknown>, create: boolean): Record<string, string> {
  const v: Record<string, string> = {};
  if (create || body.slug !== undefined) {
    const slug = cleanText(body.slug, "slug", 60, true).toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw new HttpError(400, "slug may contain only a-z, 0-9 and hyphens");
    v.slug = slug;
  }
  if (create || body.status !== undefined) v.status = oneOf(body.status ?? "published", "status", ["published", "hidden"] as const);
  for (const f of CONTENT_FIELDS[kind]) {
    if (!create && body[f.name] === undefined) continue;
    v[f.name] = cleanText(body[f.name], f.name, f.max, f.required);
    const val = v[f.name];
    if (f.name === "url" && val && !/^https?:\/\/[^\s]+$/i.test(val)) throw new HttpError(400, "url must start with http:// or https://");
    if (f.name === "schedule_text" && val) { const r = parseSlots(val); if (r.error) throw new HttpError(400, r.error); }
    if (f.name === "social" && val) { const r = parseSocial(val); if (r.error) throw new HttpError(400, r.error); }
    if ((f.name === "rj_slug" || f.name === "show_slug") && val && !/^[a-z0-9][a-z0-9-]*$/.test(val)) throw new HttpError(400, `${f.name} may contain only a-z, 0-9 and hyphens`);
    if (f.name === "published_on" && val && !isDate(val)) throw new HttpError(400, "published_on must be a date like 2026-11-20");
    if (f.name === "duration_sec" && val && !/^\d{1,6}$/.test(val)) throw new HttpError(400, "duration_sec must be a whole number of seconds");
  }
  return v;
}

export async function withConflict<T>(fn: () => Promise<T>): Promise<T> {
  try { return await fn(); } catch (e) { if (e instanceof ContentConflictError) throw new HttpError(409, e.message); throw e; }
}
