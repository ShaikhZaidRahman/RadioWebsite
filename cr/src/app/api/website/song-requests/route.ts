import crypto from "crypto";
import { NextResponse } from "next/server";
import { storage } from "@/lib/adapters/storage";
import { config } from "@/lib/config";
import { clientIp } from "@/lib/clientIp";
import { handle } from "@/lib/guard";
import { HttpError } from "@/lib/http";
import { rateLimit } from "@/lib/rateLimit";
import { cleanText, readSmallJson, websiteAuth } from "@/lib/website";

export const dynamic = "force-dynamic";

/**
 * Called by the public website's SERVER (never from browser JavaScript: the token must stay secret).
 * Creates a request with status "pending". Nothing is queued or played: an operator moderates it on /requests.
 * Auth: Authorization: Bearer <WEBSITE_REQUESTS_TOKEN>. Disabled (404) when that variable is unset.
 */
export async function POST(req: Request) {
  return handle(async () => {
    const denied = await websiteAuth(req, "requests");
    if (denied) return denied;
    const body = await readSmallJson(req);
    const song = cleanText(body.song ?? body.title, "song", 120, true); // the website calls it `title`
    const artist = cleanText(body.artist, "artist", 120);
    const requester_name = cleanText(body.name, "name", 60);
    const message = cleanText(body.message, "message", 300);
    const contact = cleanText(body.contact, "contact", 120); // personal data: shown to moderators only, never logged
    const clientId = cleanText(body.clientId, "clientId", 128); // optional opaque id chosen by the website (e.g. a hash of the visitor's IP)

    if (!(await rateLimit("website:req:all", 60, 60_000))) throw new HttpError(429, "Too many requests, slow down");
    if (!(await rateLimit(`website:req:src:${clientIp(req)}`, 30, 60_000))) throw new HttpError(429, "Too many requests, slow down");
    if (clientId && !(await rateLimit(`website:req:client:${crypto.createHash("sha256").update(clientId).digest("hex").slice(0, 32)}`, 5, 10 * 60_000)))
      throw new HttpError(429, "This listener has made too many requests; try again later");
    if ((await storage.countSongRequests("pending")) >= config.website.maxPendingRequests) throw new HttpError(503, "The request list is full; try again later");

    const r = await storage.createSongRequest({ song, artist, requester_name, message, contact });
    await storage.addLog({ operator: "website", action: "song_request", title: song, status: "pending", detail: `Request #${r.id}${artist ? ` by artist '${artist}'` : ""}` });
    return NextResponse.json({ id: r.id, status: r.status }, { status: 201 });
  });
}
