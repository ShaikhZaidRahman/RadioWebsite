import { NextResponse } from "next/server";
import { storage } from "@/lib/adapters/storage";
import { guard, handle, readJson } from "@/lib/guard";
import { HttpError, int } from "@/lib/http";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

/** Grant or revoke the forced-announcement permission for one named user (administrator). Every change is audited. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard("users:manage", { mutating: true });
    if (!g.ok) return g.res;
    const id = int((await ctx.params).id, "id");
    const { canForce } = await readJson(req);
    if (typeof canForce !== "boolean") throw new HttpError(400, "canForce must be true or false");
    const u = await storage.findUserById(id);
    if (!u) throw new HttpError(404, "User not found");
    if (canForce && !can(u.role, "announcement:force")) throw new HttpError(400, `Role '${u.role}' cannot be granted forced announcements`);
    const changed = (Number(u.can_force) === 1) !== canForce;
    await storage.setUserCanForce(id, canForce);
    await storage.addLog({ operator: g.user.displayName, action: "permission_change", title: null, status: canForce ? "granted" : "revoked",
      detail: `announcement:force ${canForce ? "GRANTED to" : "REVOKED from"} ${u.username} (${u.role}) by ${g.user.username}${changed ? "" : " (no change)"}` });
    return NextResponse.json({ user: { id, username: u.username, canForce } });
  });
}
