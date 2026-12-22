import { storage } from "./adapters/storage";
import { HttpError } from "./http";
import { can, canUser } from "./permissions";
import type { Destination, Priority, SessionUser } from "./types";

/**
 * The checks every FORCED ("priority") send must pass: eligible role, per-user grant, explicit confirmation.
 * Refusals are audited (an attempted forced announcement is something the station wants a record of). Shared by /api/queue and
 * /api/announcements/quick; the wording and the order of the checks are the ones /api/queue always had.
 */
export async function assertMayForce(user: SessionUser, p: { priority: Priority; destination: Destination; confirmed: unknown; title: () => Promise<string> }) {
  if (p.priority !== "priority") return;
  const refuse = async (status: number, why: string, msg: string) => {
    await storage.addLog({ operator: user.displayName, action: "trigger", title: await p.title(), destination: p.destination, priority: p.priority, status: "denied", detail: why });
    throw new HttpError(status, msg);
  };
  if (!can(user.role, "announcement:force")) await refuse(403, `Role '${user.role}' may not send forced announcements (user ${user.username})`, "Your role cannot send forced announcements");
  if (!canUser(user, "announcement:force")) await refuse(403, `User ${user.username} has not been granted the forced-announcement permission`, "You have not been granted permission to send forced announcements. Ask an administrator.");
  if (p.confirmed !== true) await refuse(400, "Priority announcement was not confirmed", "Priority announcements must be confirmed");
}
