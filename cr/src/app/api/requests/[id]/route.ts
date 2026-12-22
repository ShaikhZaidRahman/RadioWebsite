import { NextResponse } from "next/server";
import { storage } from "@/lib/adapters/storage";
import { guard, handle, readJson } from "@/lib/guard";
import { HttpError, int, oneOf } from "@/lib/http";
import { REQUEST_STATUSES, REQUEST_TRANSITIONS } from "@/lib/types";
import { cleanText } from "@/lib/website";

export const dynamic = "force-dynamic";

/**
 * Moderate a song request: approved / rejected / played (a label only: nothing is queued or broadcast) / back to pending.
 * Body: { from, status, note? }. `from` is the status the operator was looking at; if the request has moved on since, 409.
 * Without it a "reject" clicked on a stale "pending" row would silently overturn another operator's approval.
 */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard("requests:moderate", { mutating: true });
    if (!g.ok) return g.res;
    const id = int((await ctx.params).id, "id");
    const body = await readJson(req);
    const to = oneOf(body.status, "status", REQUEST_STATUSES);
    const from = oneOf(body.from, "from", REQUEST_STATUSES);
    const note = cleanText(body.note, "note", 200) || null;
    const r = await storage.getSongRequest(id);
    if (!r) throw new HttpError(404, "Request not found");
    const stale = "Someone else already changed this request; reload";
    if (r.status !== from) throw new HttpError(409, stale);
    if (!REQUEST_TRANSITIONS[r.status].includes(to)) throw new HttpError(409, `A ${r.status} request cannot become ${to}`);
    // Compare-and-set: two operators clicking at once cannot both win.
    if (!(await storage.moderateSongRequest(id, from, to, g.user.displayName, note))) throw new HttpError(409, stale);
    await storage.addLog({ operator: g.user.displayName, action: "request_moderate", title: r.song, status: to, detail: `Request #${id}: ${r.status} to ${to}${note ? ` (${note})` : ""}` });
    return NextResponse.json({ request: await storage.getSongRequest(id) });
  });
}

/** "Delete now": erases the contact details and requester name of one request (the song and decision stay). Any status. */
export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard("requests:moderate", { mutating: true });
    if (!g.ok) return g.res;
    const id = int((await ctx.params).id, "id");
    const r = await storage.getSongRequest(id);
    if (!r) throw new HttpError(404, "Request not found");
    const erased = await storage.eraseSongRequestPersonalData(id);
    // The log records that it happened, never what was erased.
    await storage.addLog({ operator: g.user.displayName, action: "request_erase", title: r.song, status: "success", detail: `Request #${id}: ${erased ? "contact details erased" : "no contact details were stored"}` });
    return NextResponse.json({ request: await storage.getSongRequest(id), erased });
  });
}
