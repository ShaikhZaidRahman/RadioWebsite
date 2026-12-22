import { NextResponse } from "next/server";
import { storage } from "@/lib/adapters/storage";
import { guard, handle } from "@/lib/guard";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

/** Administrator: who holds the forced-announcement permission. Never returns password hashes. */
export async function GET() {
  return handle(async () => {
    const g = await guard("users:manage");
    if (!g.ok) return g.res;
    const users = (await storage.listUsers()).map((u) => ({ id: u.id, username: u.username, displayName: u.display_name, role: u.role,
      canForce: Number(u.can_force) === 1, forceEligible: can(u.role, "announcement:force") }));
    return NextResponse.json({ users });
  });
}
