import { NextResponse } from "next/server";
import { authentication } from "@/lib/adapters/authentication";
import { storage } from "@/lib/adapters/storage";
import { clientIp, LOGIN_LOCKOUT } from "@/lib/clientIp";
import { handle, sameOrigin } from "@/lib/guard";
import { HttpError, str } from "@/lib/http";
import { rateLimit } from "@/lib/rateLimit";
import { readSmallJson } from "@/lib/website";

export const dynamic = "force-dynamic";

const fmt = (ms: number) => { const s = Math.ceil(ms / 1000); return s >= 120 ? `${Math.ceil(s / 60)} minutes` : `${s} seconds`; };

export async function POST(req: Request) {
  return handle(async () => {
    if (!(await sameOrigin())) throw new HttpError(403, "Cross-origin request blocked"); // no signing a visitor into someone else's account
    const body = await readSmallJson(req);
    const username = str(body.username, "Username", 1, 64);
    const password = str(body.password, "Password", 1, 200);
    const ip = clientIp(req);
    const userKey = `user:${username.toLowerCase()}`, ipKey = `ip:${ip}`;
    const now = Date.now();

    // 1) Backoff lockout: after LOGIN_LOCKOUT.threshold consecutive failures the account (and the source address) is locked for
    //    an exponentially growing time. Checked BEFORE the password is verified, so a locked account cannot be probed.
    //    The message is the same whether or not the username exists.
    // The per-address counters only exist when the address is trustworthy (TRUST_PROXY=true behind your reverse proxy);
    // otherwise one attacker would lock out every user, so only the per-account lockout applies.
    const byIp = ip !== "direct";
    const locks = await Promise.all([storage.loginLock(userKey, now), byIp ? storage.loginLock(ipKey, now) : { failures: 0, locked_until: 0 }]);
    const until = Math.max(...locks.map((l) => l.locked_until));
    if (until > now) {
      // Throttled: hammering a locked account must not flood the audit log (and does not use up other users' sign-in allowance).
      if (await rateLimit(`login-lockedlog:${userKey}`, 3, 60_000))
        await storage.addLog({ operator: "unknown", action: "login", status: "locked", detail: `Sign-in refused while locked out ('${username.slice(0, 32)}', ${ip})` });
      throw new HttpError(429, `Too many failed sign-ins. Try again in ${fmt(until - now)}.`);
    }
    // 2) At most `threshold` password checks in flight or failed per account per minute. Taken BEFORE checking the password,
    //    so a burst of parallel guesses cannot all get through before the lockout is recorded. Cleared on success.
    //    Taken BEFORE the shared limit below, so hammering one account does not use up other users' sign-in allowance.
    if (!(await rateLimit(`login-attempt:${userKey}`, LOGIN_LOCKOUT.threshold, 60_000))) throw new HttpError(429, "Too many sign-in attempts. Wait a minute and try again.");
    // 3) Flat rate limit (shared across processes) on top of the lockout.
    if (!(await rateLimit(`login:${ip}`, byIp ? 20 : 60, 60_000))) throw new HttpError(429, "Too many sign-in attempts. Wait a minute and try again.");

    const user = await authentication.login(username, password);
    if (!user) {
      const after = await Promise.all([storage.recordLoginFailure(userKey, now, LOGIN_LOCKOUT), byIp ? storage.recordLoginFailure(ipKey, now, { ...LOGIN_LOCKOUT, threshold: LOGIN_LOCKOUT.threshold * 4 }) : { failures: 0, locked_until: 0 }]);
      const lockedNow = Math.max(...after.map((a) => a.locked_until)) > now;
      await storage.addLog({ operator: "unknown", action: "login", status: "failed", detail: `Bad credentials for '${username.slice(0, 32)}' (${ip})${lockedNow ? ". Now locked out" : ""}` });
      throw new HttpError(401, "Wrong username or password");
    }
    await Promise.all([storage.clearLoginFailures(userKey)]);
    await authentication.issueSession(user);
    await storage.addLog({ operator: user.displayName, action: "login", status: "success", detail: "Signed in" });
    return NextResponse.json({ ok: true });
  });
}
