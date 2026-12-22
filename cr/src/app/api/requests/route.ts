import { NextResponse } from "next/server";
import { storage } from "@/lib/adapters/storage";
import { guard, handle } from "@/lib/guard";
import { oneOf } from "@/lib/http";
import { REQUEST_STATUSES } from "@/lib/types";
import { sweepRequestContacts } from "@/lib/retention";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard("requests:view");
    if (!g.ok) return g.res;
    await sweepRequestContacts(); // throttled; keeps retention working when the worker is off
    const s = new URL(req.url).searchParams.get("status");
    const status = s ? oneOf(s, "status", REQUEST_STATUSES) : undefined;
    return NextResponse.json({ requests: await storage.listSongRequests(status, 200), pending: await storage.countSongRequests("pending") });
  });
}
