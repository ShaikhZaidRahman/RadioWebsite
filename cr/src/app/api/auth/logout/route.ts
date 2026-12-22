import { NextResponse } from "next/server";
import { authentication } from "@/lib/adapters/authentication";
import { storage } from "@/lib/adapters/storage";
import { handle, sameOrigin } from "@/lib/guard";
import { HttpError } from "@/lib/http";

export async function POST() {
  return handle(async () => {
    if (!(await sameOrigin())) throw new HttpError(403, "Cross-origin request blocked");
    const user = await authentication.currentUser();
    if (user) await storage.addLog({ operator: user.displayName, action: "logout", status: "success", detail: "Signed out" });
    await authentication.clearSession();
    return NextResponse.json({ ok: true });
  });
}
