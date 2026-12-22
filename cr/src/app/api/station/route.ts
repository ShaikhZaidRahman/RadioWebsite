import { NextResponse } from "next/server";
import { backend } from "@/lib/adapters/announcement";
import { azuracast } from "@/lib/adapters/azuracast";
import { storage } from "@/lib/adapters/storage";
import { azuraConfigured, azuraOrigin, safeReason } from "@/lib/config";
import { guard, handle } from "@/lib/guard";
import { workerStatus } from "@/lib/worker";
import type { StationResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  return handle(async () => {
    const g = await guard("station:view");
    if (!g.ok) return g.res;
    const station = await azuracast.getSnapshot();
    const health = backend.probe ? await backend.probe() : null;
    const body: StationResponse = {
      station: { ...station, reason: safeReason(station.reason) },
      announcement: { playing: (await storage.queueByStatus("playing"))[0] ?? null, pending: (await storage.queueByStatus("pending")).length },
      backend: { name: backend.name, simulated: backend.simulated, note: backend.note ?? null, reachable: health?.reachable ?? null, reachableMessage: health?.message ?? null },
      azuraConfigured: azuraConfigured(),
      azuraOrigin: azuraOrigin(),
      worker: await workerStatus(),
    };
    return NextResponse.json(body);
  });
}
