import { NextResponse } from "next/server";
import { guard, handle } from "@/lib/guard";
import { HttpError } from "@/lib/http";
import { MAX_CHUNK_BYTES, writeChunk } from "@/lib/liveMic";

export const dynamic = "force-dynamic";

/** One slice of the browser's microphone recording, in order. Only the person who started the session may send. Not audited per slice (start and stop are). */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard("live:mic", { mutating: true });
    if (!g.ok) return g.res;
    const session = new URL(req.url).searchParams.get("session") ?? "";
    if (!/^[a-f0-9]{32}$/.test(session)) throw new HttpError(400, "Bad session");
    const len = Number(req.headers.get("content-length") ?? "0");
    if (len > MAX_CHUNK_BYTES) throw new HttpError(413, "Audio chunk too large");
    const data = Buffer.from(await req.arrayBuffer());
    writeChunk(session, g.user.id, data);
    return new NextResponse(null, { status: 204 });
  });
}
