import { NextResponse } from "next/server";
import { validateRequest } from "@/lib/requestValidation";
import { ControlRoomError, submitSongRequest } from "@/lib/controlRoom";
import { clientIdFor, createLimiter, crossSiteProblem, readCapped, visitorIp } from "@/lib/requestGuard";
export const runtime = "nodejs";
const limiter = createLimiter(); // in-memory limiter: use Redis/edge limits when running multiple instances
const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status });
const BUSY = "Too many requests. Please try again in a few minutes.";
const DAY_FULL = `Today's song requests are full: the RJ accepts only the top ${limiter.dailyTotal} requests of the day. Please try again tomorrow.`;
export async function POST(req: Request) {
  const cross = crossSiteProblem(req.headers, process.env.NEXT_PUBLIC_SITE_URL);
  if (cross) return fail(cross, cross === 403 ? "Cross-site request blocked." : "Send the request as JSON.");
  let body: unknown;
  try {
    const text = await readCapped(req);
    if (text === null) return fail(413, "Request too large.");
    body = JSON.parse(text);
  } catch { return fail(400, "Invalid request."); }
  const { value, errors, spam } = validateRequest(body);
  if (spam) return NextResponse.json({ ok: true, status: "pending", demo: true }, { status: 201 }); // silently drop bots
  if (Object.keys(errors).length) return NextResponse.json({ ok: false, errors }, { status: 422 });
  const ip = visitorIp(req.headers);
  if (!limiter.take(ip)) return fail(429, limiter.dailyFull() ? DAY_FULL : BUSY); // no await between validation and this line's check-and-count
  try {
    const clientId = ip ? clientIdFor(ip, process.env.CONTROL_ROOM_API_KEY) : undefined;
    return NextResponse.json({ ok: true, ...(await submitSongRequest(value, clientId)) }, { status: 201 });
  } catch (e) {
    console.error("song request not delivered:", e instanceof Error ? e.message : e); // no request content in logs
    if (e instanceof ControlRoomError && e.status === 429) return fail(429, BUSY);
    return fail(502, "We couldn't send your request. Please try again later.");
  }
}
