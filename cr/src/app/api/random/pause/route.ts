import { NextResponse } from "next/server";
import { storage } from "@/lib/adapters/storage";
import { guard, handle, readJson } from "@/lib/guard";
import { HttpError } from "@/lib/http";
import { nextDueAfter } from "@/lib/random";

export const dynamic = "force-dynamic";

/** The pause switch: operator and admin. Pausing stops automatic triggers at once; resuming starts a fresh countdown. */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard("random:pause", { mutating: true });
    if (!g.ok) return g.res;
    const { paused } = await readJson(req);
    if (typeof paused !== "boolean") throw new HttpError(400, "paused must be true or false");
    const s = await storage.getRandomSettings();
    await storage.updateRandomSettings(paused ? { paused } : { paused, next_due_at: nextDueAfter(Date.now(), s, Math.random), last_skip_reason: null }, g.user.displayName);
    await storage.addLog({ operator: g.user.displayName, action: "random_pause", status: paused ? "paused" : "resumed",
      detail: paused ? "Random announcements paused" : `Random announcements resumed${s.enabled ? "" : " (they are still switched off)"}` });
    return NextResponse.json({ settings: await storage.getRandomSettings() });
  });
}
