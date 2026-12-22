import { NextResponse } from "next/server";
import { PresetConflictError, storage } from "@/lib/adapters/storage";
import { guard, handle, readJson } from "@/lib/guard";
import { HttpError, oneOf, str } from "@/lib/http";
import { DESTINATIONS } from "@/lib/types";

export const dynamic = "force-dynamic";
const MAX_PRESETS = 50;

/** Saved destination presets. Everyone who can see the library may read them; only administrators change them. A preset stores WHERE only (never priority). */
export async function GET() {
  return handle(async () => {
    const g = await guard("library:view");
    if (!g.ok) return g.res;
    return NextResponse.json({ presets: await storage.listPresets() });
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard("presets:manage", { mutating: true });
    if (!g.ok) return g.res;
    const body = await readJson(req);
    const name = str(body.name, "Name", 2, 60).replace(/\s+/g, " ");
    const destination = oneOf(body.destination, "destination", DESTINATIONS);
    if ((await storage.listPresets()).length >= MAX_PRESETS) throw new HttpError(400, `At most ${MAX_PRESETS} presets`);
    try {
      const p = await storage.createPreset(name, destination, g.user.displayName);
      await storage.addLog({ operator: g.user.displayName, action: "preset_create", status: "success", destination, detail: `Preset '${name}' -> ${destination}` });
      return NextResponse.json({ preset: p }, { status: 201 });
    } catch (e) { if (e instanceof PresetConflictError) throw new HttpError(409, e.message); throw e; }
  });
}
