import { NextResponse } from "next/server";
import { guard, handle, readJson } from "@/lib/guard";
import { HttpError } from "@/lib/http";
import { micStatus, stopMic } from "@/lib/liveMic";
import { storage } from "@/lib/adapters/storage";

export const dynamic = "force-dynamic";

/** Which RJs may use the desk microphone. Operators and administrators only. */
export async function GET() {
  return handle(async () => {
    const g = await guard("live:grant");
    if (!g.ok) return g.res;
    const rjs = (await storage.listUsers()).filter((u) => u.role === "rj").map((u) => ({ id: u.id, name: u.display_name, username: u.username, allowed: Number(u.can_mic) === 1 }));
    return NextResponse.json({ rjs });
  });
}

/** Grant or remove one RJ's microphone access. Audited. Removing it switches that RJ's running microphone off. */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard("live:grant", { mutating: true });
    if (!g.ok) return g.res;
    const b = await readJson(req);
    if (!Number.isInteger(b.userId) || typeof b.allowed !== "boolean") throw new HttpError(400, "Expected userId and allowed");
    const u = await storage.findUserById(b.userId as number);
    if (!u || u.role !== "rj") throw new HttpError(404, "No RJ with that id");
    await storage.setUserCanMic(u.id, b.allowed);
    await storage.addLog({ operator: g.user.displayName, action: "live_mic_access", title: "Microphone", status: "success", detail: `${b.allowed ? "allowed" : "removed"} for ${u.display_name} (${u.username})` });
    if (!b.allowed && micStatus().userId === u.id) await stopMic(g.user.displayName, `access removed by ${g.user.displayName}`);
    return NextResponse.json({ ok: true });
  });
}
