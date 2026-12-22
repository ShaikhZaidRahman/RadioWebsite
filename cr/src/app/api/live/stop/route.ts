import { NextResponse } from "next/server";
import { guard, handle } from "@/lib/guard";
import { authentication } from "@/lib/adapters/authentication";
import { canUser } from "@/lib/permissions";
import { micStatus, stopMic } from "@/lib/liveMic";

export const dynamic = "force-dynamic";

/** Switches the microphone off. The person who started it may stop it; an operator or administrator may stop anyone's (audited either way by stopMic). */
export async function POST() {
  return handle(async () => {
    const me = await authentication.currentUser();
    const g = await guard(me && canUser(me, "live:grant") ? "live:grant" : "live:mic", { mutating: true });
    if (!g.ok) return g.res;
    const s = micStatus();
    if (s.active && s.userId !== g.user.id && !canUser(g.user, "live:grant")) return NextResponse.json({ error: "Only the person who started the microphone, or an operator or administrator, can stop it." }, { status: 403 });
    const r = await stopMic(g.user.displayName, s.userId !== g.user.id ? `switched off by ${g.user.displayName} (started by ${s.by})` : "switched off");
    return NextResponse.json({ stopped: r !== null, seconds: r?.seconds ?? 0 });
  });
}
