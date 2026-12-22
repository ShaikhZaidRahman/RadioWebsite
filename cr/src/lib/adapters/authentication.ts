import crypto from "crypto";
import { cookies } from "next/headers";
import { config } from "../config";
import { signToken, verifyPassword, verifyToken } from "../crypto";
import { storage, type UserRecord } from "./storage";
import type { SessionUser } from "../types";

export const SESSION_COOKIE = "cr_session";
const SESSION_HOURS = 12;

/** AuthenticationAdapter: local username/password + signed cookie. Replace for Supabase Auth / SSO. */
export interface AuthenticationAdapter {
  login(username: string, password: string): Promise<SessionUser | null>;
  issueSession(user: SessionUser): Promise<void>;
  clearSession(): Promise<void>;
  currentUser(): Promise<SessionUser | null>;
}

/** Binds a session to the current password: changing the password (e.g. `create-admin --reset-password`) signs that user out everywhere. */
const pwTag = (hash: string) => crypto.createHash("sha256").update(hash).digest("hex").slice(0, 16);

// A fixed dummy hash keeps login timing similar whether or not the username exists.
const DUMMY = "scrypt$00000000000000000000000000000000$" + "00".repeat(64);

const toSession = (u: UserRecord): SessionUser => ({ id: u.id, username: u.username, displayName: u.display_name, role: u.role, canForce: Number(u.can_force) === 1, canMic: Number(u.can_mic) === 1 });

class LocalAuthentication implements AuthenticationAdapter {
  async login(username: string, password: string) {
    const u = await storage.findUserByUsername(username);
    const ok = verifyPassword(password, u?.password_hash ?? DUMMY);
    if (!u || !ok) return null;
    return toSession(u);
  }
  async issueSession(user: SessionUser) {
    const rec = await storage.findUserById(user.id);
    const token = signToken({ uid: user.id, jti: crypto.randomUUID(), ph: pwTag(rec?.password_hash ?? ""), exp: Date.now() + SESSION_HOURS * 3600_000 }, config.sessionSecret);
    (await cookies()).set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: config.isProd, path: "/", maxAge: SESSION_HOURS * 3600 });
  }
  /** Revokes this session on the server as well as removing the cookie, so a copy of the cookie stops working. */
  async clearSession() {
    const jar = await cookies();
    const p = verifyToken<{ jti?: string; exp: number }>(jar.get(SESSION_COOKIE)?.value ?? "", config.sessionSecret);
    if (p?.jti && p.exp > Date.now()) await storage.revokeSession(p.jti, p.exp);
    jar.delete(SESSION_COOKIE);
  }
  async currentUser() {
    const token = (await cookies()).get(SESSION_COOKIE)?.value;
    if (!token) return null;
    const p = verifyToken<{ uid: number; jti?: string; ph?: string; exp: number }>(token, config.sessionSecret);
    if (!p || p.exp < Date.now() || !p.jti || (await storage.isSessionRevoked(p.jti))) return null;
    const u = await storage.findUserById(p.uid);
    if (u && p.ph !== pwTag(u.password_hash)) return null; // password changed since this session was issued
    return u ? toSession(u) : null;
  }
}
export const authentication: AuthenticationAdapter = new LocalAuthentication();
