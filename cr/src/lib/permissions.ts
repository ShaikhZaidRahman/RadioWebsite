import type { Role } from "./types";

export type Permission =
  | "station:view" | "queue:view" | "announcement:trigger" | "announcement:force" | "queue:cancel"
  | "library:view" | "library:manage" | "tts:preview" | "tts:approve" | "logs:view"
  | "schedule:view" | "schedule:manage"
  | "requests:view" | "requests:moderate" | "content:manage"
  | "users:manage" | "random:view" | "random:pause" | "random:manage"
  | "presets:manage" | "pronunciation:manage" | "emergency:configure" | "live:mic" | "live:grant";

const operator: Permission[] = ["station:view", "queue:view", "announcement:trigger", "announcement:force",
  "queue:cancel", "library:view", "tts:preview", "logs:view", "schedule:view",
  "requests:view", "requests:moderate", "random:view", "random:pause", "live:grant"];
const rj: Permission[] = ["station:view", "queue:view", "library:view", "schedule:view", "live:mic"];
const admin: Permission[] = [...operator, "library:manage", "tts:approve", "schedule:manage", "content:manage", "users:manage", "random:manage", "presets:manage", "pronunciation:manage", "emergency:configure", "live:mic"];

export const ROLE_PERMISSIONS: Record<Role, Permission[]> = { admin, operator, rj };
/** What a ROLE may do. For "announcement:force" this is only ELIGIBILITY: the user must also have been granted it (see canUser). */
export const can = (role: Role, perm: Permission) => ROLE_PERMISSIONS[role].includes(perm);
/**
 * What a USER may do. Forced announcements are an accountability matter: they need an eligible role (admin, operator)
 * AND the per-user grant (users.can_force; default: administrators only). Everything else follows the role.
 * The desk microphone ("live:mic"): administrators always; an RJ only with the per-user grant (users.can_mic, set by an operator or
 * administrator); operators never (they hand out the grant, "live:grant").
 */
export const canUser = (user: { role: Role; canForce: boolean; canMic?: boolean }, perm: Permission) =>
  perm === "announcement:force" ? can(user.role, perm) && user.canForce === true
    : perm === "live:mic" && user.role === "rj" ? user.canMic === true
    : can(user.role, perm);
export const ROLE_LABEL: Record<Role, string> = { admin: "Administrator", operator: "Operator", rj: "RJ" };
