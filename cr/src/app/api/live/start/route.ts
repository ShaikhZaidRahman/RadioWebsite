import { NextResponse } from "next/server";
import { guard, handle } from "@/lib/guard";
import { HttpError } from "@/lib/http";
import { startMic, stopMic } from "@/lib/liveMic";
import { rateLimit } from "@/lib/rateLimit";
import { storage } from "@/lib/adapters/storage";

export const dynamic = "force-dynamic";

/** Opens the connection to the streamer port and starts the encoder. The microphone audio then arrives through /api/live/chunk. Audited. */
export async function POST() {
  return handle(async () => {
    const g = await guard("live:mic", { mutating: true });
    if (!g.ok) return g.res;
    if (!(await rateLimit(`livemic:${g.user.id}`, 10, 60_000))) throw new HttpError(429, "Too many attempts. Wait a minute.");
    try {
      const { id } = await startMic(g.user);
      // access can be removed while the streamer port is still connecting, before there is a session to stop
      const now = await storage.findUserById(g.user.id);
      if (g.user.role === "rj" && Number(now?.can_mic) !== 1) { await stopMic(g.user.displayName, "access removed while starting"); throw new HttpError(403, "Your microphone access was removed."); }
      await storage.addLog({ operator: g.user.displayName, action: "live_mic_start", title: "Microphone", status: "success", detail: "Microphone on from the Control Room (browser to the streamer port)" });
      return NextResponse.json({ sessionId: id }, { status: 201 });
    } catch (e) {
      if (e instanceof HttpError) await storage.addLog({ operator: g.user.displayName, action: "live_mic_start", title: "Microphone", status: "failed", detail: e.message });
      throw e;
    }
  });
}
