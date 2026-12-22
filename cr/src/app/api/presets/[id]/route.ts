import { NextResponse } from "next/server";
import { PresetConflictError, storage } from "@/lib/adapters/storage";
import { guard, handle, readJson } from "@/lib/guard";
import { HttpError, int, oneOf, str } from "@/lib/http";
import { DESTINATIONS } from "@/lib/types";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export async function PUT(req: Request, ctx: Ctx) {
  return handle(async () => {
    const g = await guard("presets:manage", { mutating: true });
    if (!g.ok) return g.res;
    const id = int((await ctx.params).id, "id");
    const before = await storage.getPreset(id);
    if (!before) throw new HttpError(404, "Preset not found");
    const body = await readJson(req);
    const name = str(body.name, "Name", 2, 60).replace(/\s+/g, " ");
    const destination = oneOf(body.destination, "destination", DESTINATIONS);
    try {
      const p = await storage.updatePreset(id, name, destination);
      if (!p) throw new HttpError(404, "Preset not found");
      await storage.addLog({ operator: g.user.displayName, action: "preset_update", status: "success", destination, detail: `Preset '${before.name}' (${before.destination}) is now '${name}' -> ${destination}` });
      return NextResponse.json({ preset: p });
    } catch (e) { if (e instanceof PresetConflictError) throw new HttpError(409, e.message); throw e; }
  });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  return handle(async () => {
    const g = await guard("presets:manage", { mutating: true });
    if (!g.ok) return g.res;
    const id = int((await ctx.params).id, "id");
    const p = await storage.getPreset(id);
    if (!p || !(await storage.deletePreset(id))) throw new HttpError(404, "Preset not found");
    await storage.addLog({ operator: g.user.displayName, action: "preset_delete", status: "success", destination: p.destination, detail: `Preset '${p.name}' deleted` });
    return NextResponse.json({ ok: true });
  });
}
