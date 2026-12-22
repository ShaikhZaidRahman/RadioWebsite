export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The names the Control Room generates. Nothing else is ever forwarded, so the upstream path cannot be steered.
const NAME = /^[0-9a-f]{32}\.(png|jpg|webp)$/;
const TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" };
const MAX_BYTES = 10 * 1024 * 1024; // above the Control Room's default MAX_IMAGE_MB (2); raise both together

const fail = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });

/** Reads the body, giving up as soon as it passes the limit. */
async function readCapped(res: Response): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!res.body) return null;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) { await reader.cancel().catch(() => {}); return null; }
    chunks.push(value);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

/** Pictures of published RJs, shows and podcasts. The browser asks this site; the read key stays on the server. */
export async function GET(_req: Request, ctx: { params: Promise<{ name: string }> }) {
  const { name } = await ctx.params;
  const base = (process.env.CONTROL_ROOM_API_URL || "").replace(/\/+$/, "");
  const key = process.env.CONTROL_ROOM_READ_KEY || "";
  if (!NAME.test(name) || !base || !key) return fail(404);
  try {
    const res = await fetch(`${base}/images/${name}`, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(4000), headers: { Authorization: `Bearer ${key}` } });
    if (!res.ok) return fail(res.status === 404 ? 404 : 502);
    const type = TYPES[name.split(".")[1]];
    if (res.headers.get("content-type") !== type) return fail(502);
    const bytes = await readCapped(res);
    if (!bytes) return fail(502);
    // Short cache: a picture of an item that has just been hidden stops being shown within a minute.
    return new Response(bytes, { headers: { "Content-Type": type, "Cache-Control": "public, max-age=60", "X-Content-Type-Options": "nosniff" } });
  } catch (e) {
    console.error("website picture not fetched:", e instanceof Error ? e.message : e); // never logs the key
    return fail(502);
  }
}
