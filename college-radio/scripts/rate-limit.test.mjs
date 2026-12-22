// Unit checks for the song-request limiter: 1 accepted request per visitor per 5 minutes, at most 100 accepted requests per day for the
// whole station (owner's decision, 19 Dec 2026, replacing the earlier station-wide 1 per 5 minutes), and the overrides.
// Run: npm run test:ratelimit
import { createLimiter, dayKey, WINDOW_MS, DAILY_TOTAL } from "../src/lib/requestGuard.ts";

let failed = 0;
const ok = (c, m, d) => { console.log(`${c ? "ok" : "FAIL"} - ${m}${c || d === undefined ? "" : " " + JSON.stringify(d)}`); if (!c) failed++; };
const T0 = 1_000_000_000_000, MIN = 60_000;

ok(WINDOW_MS === 300_000, "default window is 5 minutes", WINDOW_MS);

// Defaults: no environment at all.
{
  const l = createLimiter({});
  ok(l.take(null, T0) === true, "default: the first request is accepted");
  ok(l.take(null, T0 + 1) === false, "default: a second request right after is refused");
  ok(l.take(null, T0 + 4 * MIN + 59_000) === false, "default: still refused 4 min 59 s after the first");
  ok(l.take(null, T0 + 5 * MIN) === true, "default: accepted again exactly 5 minutes after the first");
  ok(l.take(null, T0 + 5 * MIN + 1) === false, "default: and the new request starts a new 5-minute wait");
}
// Known visitor addresses.
{
  const l = createLimiter({});
  // (Replaced by the owner's decision of 19 Dec 2026: the old assertion said a different visitor is refused while the station total is used up; now each visitor has their own 5-minute limit.)
  ok(l.take("a", T0) === true && l.take("b", T0 + 1) === true, "default: a different visitor is accepted (each visitor has their own limit)");
  ok(l.take("a", T0 + 2) === false && l.take("b", T0 + 3) === false, "default: the same visitor is refused again within 5 minutes");
  ok(l.take("a", T0 + 4 * MIN + 59_000) === false && l.take("a", T0 + 5 * MIN) === true, "default: visitor a is accepted again exactly 5 minutes after their first request");
}
// Empty and invalid values mean "not set" (default), as for the other settings.
for (const v of ["", "0", "-3", "abc", "1.5"]) {
  const l = createLimiter({ SONG_REQUESTS_TOTAL: v, SONG_REQUESTS_WINDOW_SECONDS: v });
  ok(l.take(null, T0) === true && l.take(null, T0 + 1) === false && l.take(null, T0 + 5 * MIN) === true, `invalid value ${JSON.stringify(v)} falls back to 1 per 5 minutes`);
}
// Overrides.
{
  const l = createLimiter({ SONG_REQUESTS_TOTAL: "60", SONG_REQUESTS_WINDOW_SECONDS: "600" });
  const first = Array.from({ length: 61 }, (_, i) => l.take(null, T0 + i));
  ok(first.slice(0, 60).every(Boolean) && first[60] === false, "override: 60 per 10 minutes accepts 60 and refuses the 61st");
  ok(l.take(null, T0 + 9 * MIN) === false && l.take(null, T0 + 10 * MIN + 100) === true, "override: the window is 10 minutes");
}
{
  const l = createLimiter({ SONG_REQUESTS_TOTAL: "5", SONG_REQUESTS_PER_VISITOR: "2" });
  ok(l.take("a", T0) && l.take("a", T0 + 1) && l.take("a", T0 + 2) === false, "override: per-visitor limit 2 refuses the third request from one address");
  ok(l.take("b", T0 + 3) === true, "override: another address is still accepted");
}
{
  const l = createLimiter({ SONG_REQUESTS_TOTAL: "2", SONG_REQUESTS_WINDOW_SECONDS: "30" });
  ok(l.take(null, T0) && l.take(null, T0 + 1) && l.take(null, T0 + 2) === false && l.take(null, T0 + 30_000) === true, "override: window of 30 seconds");
}
// Daily cap: the RJ accepts only the top 100 requests of the day.
ok(DAILY_TOTAL === 100, "default daily cap is 100", DAILY_TOTAL);
{
  const l = createLimiter({}), D = Date.UTC(2026, 11, 19, 0, 0, 0); // 19 Dec 2026 05:30 Asia/Kolkata
  const res = Array.from({ length: 101 }, (_, i) => l.take("v" + i, D + i * 1000));
  ok(res.slice(0, 100).every(Boolean) && res[100] === false, "daily: 100 different visitors are accepted, the 101st is refused");
  ok(l.dailyFull(D + 200_000) === true, "daily: dailyFull() is true once the cap is used up");
  ok(l.take("v0", D + 10 * MIN) === false, "daily: a visitor whose 5 minutes have passed is still refused while the day is full");
  ok(l.take("v0", D + 6 * 3600_000) === false, "daily: still refused 6 hours later on the same day");
}
{ // the day changes at midnight Asia/Kolkata (18:30 UTC)
  const l = createLimiter({ SONG_REQUESTS_DAILY_TOTAL: "2" }), before = Date.UTC(2026, 11, 19, 18, 29, 0), after = Date.UTC(2026, 11, 19, 18, 31, 0);
  ok(dayKey(before) === "2026-12-19" && dayKey(after) === "2026-12-20", "daily: dayKey changes at 00:00 Asia/Kolkata (18:30 UTC)", [dayKey(before), dayKey(after)]);
  ok(l.take("a", before - 20 * MIN) && l.take("b", before - 10 * MIN) && l.take("c", before) === false, "daily: SONG_REQUESTS_DAILY_TOTAL=2 refuses the third request of the day");
  ok(l.dailyFull(before) === true && l.dailyFull(after) === false, "daily: the cap is free again after midnight");
  ok(l.take("c", after) === true, "daily: a request after midnight is accepted");
}
{ // other time zone and invalid values
  const l = createLimiter({ SONG_REQUESTS_DAILY_TOTAL: "1", SONG_REQUESTS_DAY_TIMEZONE: "UTC" }), t = Date.UTC(2026, 11, 19, 18, 40, 0);
  ok(l.take("a", t) && l.take("b", t + 1) === false && l.take("b", Date.UTC(2026, 11, 20, 0, 0, 1)) === true, "daily: SONG_REQUESTS_DAY_TIMEZONE=UTC changes the day at 00:00 UTC");
  ok(dayKey(t, "Not/AZone") === dayKey(t), "daily: an unknown time zone falls back to Asia/Kolkata");
  for (const v of ["", "0", "-1", "abc", "2.5"]) {
    const m = createLimiter({ SONG_REQUESTS_DAILY_TOTAL: v }); let n = 0;
    for (let i = 0; i < 150; i++) if (m.take("v" + i, T0 + i)) n++;
    ok(n === 100, `daily: invalid value ${JSON.stringify(v)} falls back to 100`, n);
  }
}
// Per visitor override and unknown addresses.
{
  const l = createLimiter({ SONG_REQUESTS_PER_VISITOR: "2" });
  ok(l.take("a", T0) && l.take("a", T0 + 1) && l.take("a", T0 + 2) === false, "per visitor: SONG_REQUESTS_PER_VISITOR=2 accepts two then refuses");
  const u = createLimiter({});
  ok(u.take(null, T0) === true && u.take(null, T0 + 1) === false, "unknown address (no TRUST_PROXY): visitors share one bucket, 1 per 5 minutes");
}
console.log(failed ? `${failed} checks FAILED` : "RATE LIMIT OK");
process.exit(failed ? 1 : 0);
