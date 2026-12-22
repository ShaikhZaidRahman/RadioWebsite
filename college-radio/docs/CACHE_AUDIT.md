# Cache audit (part 14)

Checked against a real `next start` by `npm run test:cache` (`scripts/cache-audit.test.mjs`; build first). AzuraCast and the Control Room in that test are fakes.

| What | Cache rule today | Where it is enforced |
|---|---|---|
| `/api/now-playing` | Server cache `NOWPLAYING_CACHE_SECONDS` (default 8, allowed 1-30; keep 5-10). One AzuraCast request per period however many browsers ask. Stale copy served for `NOWPLAYING_STALE_SECONDS` (default 30) when AzuraCast fails, then 502. Browser/CDN header `public, max-age=3, stale-while-revalidate=5`, so a shared cache adds at most about 8 s on top of the server cache. Errors are `no-store`. | `src/lib/nowPlayingCache.ts`, `src/app/api/now-playing/route.ts` |
| `/api/image/<name>` | `public, max-age=60`. Every failure answer is `no-store`. | `src/app/api/image/[name]/route.ts` |
| Pages (`/`, `/listen`, `/request`, `/about`, `/podcasts`, `/rjs`, `/shows`) and `/schedule` | `force-dynamic`: no public cache headers; a new CSP nonce in every response and on its scripts. | `src/app/layout.tsx`, `src/app/schedule/page.tsx`, `src/proxy.ts` |
| `/api/song-requests` (POST) | Never cached. In-memory limiter per process: `SONG_REQUESTS_PER_VISITOR` (default 1) per `SONG_REQUESTS_WINDOW_SECONDS` (default 300), and `SONG_REQUESTS_DAILY_TOTAL` (default 100) per day in `SONG_REQUESTS_DAY_TIMEZONE` (default Asia/Kolkata); optional `SONG_REQUESTS_TOTAL`. With several instances each has its own count. | `src/app/api/song-requests/route.ts`, `src/lib/requestGuard.ts` |

## Changes made in part 14 (found by that test, each failed before the fix)
1. **Now-playing outage backoff.** After a failed refresh the cache did not remember the failure: every request started a new AzuraCast call and waited up to 4 s for it (30 requests during an outage made 30 upstream calls; 10 requests against a hanging AzuraCast each waited 4 s). Now AzuraCast is not asked again for `min(cache period, 5 s)` after a failure; requests in that time are answered at once from the stale copy (or 502). Recovery is picked up by the first request after that pause.
2. **Prefetch requests had no CSP.** The `proxy.ts` matcher skipped requests carrying `next-router-prefetch` or `purpose: prefetch`, so a page requested with such a header came back without the nonce CSP (a shared cache could keep that copy). The matcher no longer skips them.
3. **Empty cache variables.** `NOWPLAYING_STALE_SECONDS=` (empty) was read as 0, which switched the stale copy off. Empty now means "not set" (default).

## Owner's decision: song-request limits (decided and corrected 19 Dec 2026)
The owner's meaning of "1 song per 5 minutes" (confirmed 19 Dec 2026, after the first interpretation of a station-wide total of 1): **a person filling in the request form can send only 1 request every 5 minutes**. The owner added a **daily cap**: the RJ accepts only the top 100 requests of the day. Shipped defaults: `SONG_REQUESTS_PER_VISITOR=1`, `SONG_REQUESTS_WINDOW_SECONDS=300`, `SONG_REQUESTS_DAILY_TOTAL=100`, `SONG_REQUESTS_DAY_TIMEZONE=Asia/Kolkata` (my choice of default; the owner did not name a time zone). `SONG_REQUESTS_TOTAL` stays as an optional station-wide limit per window (not set by default; it was 1 in the first version).
Interpretation choices, not confirmed: the 100 counts accepted REQUESTS (not different visitors); a day runs from 00:00 to 24:00 in `Asia/Kolkata`; the first 100 accepted requests win ("top 100" is first come first served, not ranked by anything).
Consequences, read them before going live: telling visitors apart needs `TRUST_PROXY=true` (without it all visitors share one 5-minute slot, fail closed); after 100 accepted requests everybody gets 429 with the "top 100 requests of the day" message until midnight (Asia/Kolkata); the limiter is in memory, so a restart resets the daily count and several instances each count their own. Checked by `npm run test:ratelimit` (unit) and checks 6b, 6c, 6d of `npm run test:cache` (over HTTP).

## Not covered
No CDN or reverse proxy was in front. Header behaviour behind one (for example a CDN that ignores `Cache-Control` on `/api`) is not tested.

NOT VERIFIED
