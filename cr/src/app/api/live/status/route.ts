import { NextResponse } from "next/server";
import { guard, handle } from "@/lib/guard";
import { micConfig, micStatus } from "@/lib/liveMic";
import { canUser } from "@/lib/permissions";

export const dynamic = "force-dynamic";

/** Is the desk microphone set up and in use? Never returns host, user or password. */
export async function GET() {
  return handle(async () => {
    const g = await guard("station:view");
    if (!g.ok) return g.res;
    const c = micConfig(), s = micStatus();
    return NextResponse.json({ ready: c.ready, reason: c.reason, active: s.active, by: s.by, since: s.since, mine: s.userId === g.user.id, allowed: canUser(g.user, "live:mic"), canGrant: canUser(g.user, "live:grant") });
  });
}
