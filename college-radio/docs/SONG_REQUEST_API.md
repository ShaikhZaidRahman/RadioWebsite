# Song request API contract

## Public endpoint (this site): `POST /api/song-requests`
Request JSON: `{ "name"?: string(40), "title": string(120), "artist": string(120), "message"?: string(300), "contact"?: email|phone, "website"?: "" }`
(`website` is a honeypot; it must be empty.) Input is stripped of control characters and `<>`, whitespace-collapsed and truncated.

Send `Content-Type: application/json`. The body limit is 5000 bytes; reading stops as soon as it is passed.

| Status | Meaning |
|---|---|
| 201 | `{ ok:true, id, status:"pending", demo:boolean }` (a filled honeypot also gets 201, without `id`, and nothing is stored) |
| 400 | Not JSON |
| 403 | Cross-site: `Origin` is not this site (or `NEXT_PUBLIC_SITE_URL`), or the browser marks it `Sec-Fetch-Site: cross-site` |
| 413 | Body over 5000 bytes |
| 415 | Content type is not `application/json` |
| 422 | `{ ok:false, errors:{field:msg} }` |
| 429 | This site's limit, or the Control Room's |
| 502 | The request was not delivered (Control Room unreachable or refused it, or the demo store cannot be written) |

No CORS headers are sent. There is no public read/list endpoint. Requests are always `pending`; nothing is ever sent to air automatically.

### Rate limits
In memory, per server process, counting accepted submissions. Owner's decision of 19 Dec 2026 (second version; the first version was one request per 5 minutes for the whole station):
- per visitor: `SONG_REQUESTS_PER_VISITOR` (default **1**) per sliding window `SONG_REQUESTS_WINDOW_SECONDS` (default 300 = 5 minutes). A visitor who sent a request gets 429 ("Too many requests. Please try again in a few minutes.") until 5 minutes after it. Needs `TRUST_PROXY=true`, using the **last** `X-Forwarded-For` entry;
- daily cap for the whole station: `SONG_REQUESTS_DAILY_TOTAL` (default **100**) accepted requests per calendar day in `SONG_REQUESTS_DAY_TIMEZONE` (default `Asia/Kolkata`; the count restarts at 00:00 there). When it is used up every visitor gets 429 with the text "Today's song requests are full: the RJ accepts only the top 100 requests of the day. Please try again tomorrow." The cap counts accepted requests (not different people): one visitor can use several of the 100 slots over the day;
- optional: `SONG_REQUESTS_TOTAL`, a station-wide limit per window (not set by default). If it is set and no visitor address is known, it is the limit for all visitors together.

Without `TRUST_PROXY=true` visitors cannot be told apart (any client can write `X-Forwarded-For`), so the limiter fails closed: all visitors share ONE bucket, i.e. the whole station accepts one request per 5 minutes (or `SONG_REQUESTS_TOTAL` per window if set). Set `TRUST_PROXY=true` in production, behind a proxy that appends the address (nginx `$proxy_add_x_forwarded_for`, Caddy `reverse_proxy`). With more than one proxy in front, the last entry is the previous proxy, so visitors would share one limit; have the nearest proxy set the header to the real client address instead. Never set it when the app is reachable directly.

The counters are in memory: a restart resets them (so the daily count too), and several instances do not share them (each would accept up to 100 per day). A request that passed the limiter but was not delivered (502) still uses its slot.

## Control Room endpoint the site calls (server-side only)
`POST {CONTROL_ROOM_API_URL}/public/song-requests` with header `Authorization: Bearer {CONTROL_ROOM_API_KEY}` and the sanitised JSON above (without `website`), plus `clientId` when `TRUST_PROXY=true`: a keyed hash of the visitor's address, used by the Control Room only for its own rate limit.

Settings for this project's Control Room (`../cr`, see its `docs/WEBSITE.md`):
```
CONTROL_ROOM_API_URL=https://control.example.edu/api/website   # note the /api/website
CONTROL_ROOM_API_KEY=<the Control Room's WEBSITE_REQUESTS_TOKEN>
```
Reply: `201 { "id": number, "status": "pending" }`. Redirects are not followed. The Control Room owns status changes (`pending | approved | rejected | played`); "played" is a label set by hand.

Tested with `npm run test:control-room`: both apps on one machine over plain HTTP, simulated backend. NOT tested between two hosts, over HTTPS or with AzuraCast.

## Demo mode
With `CONTROL_ROOM_API_URL` empty, requests are appended to `data/requests.json` (`demo:true`, folder set by `DEMO_DATA_DIR`) and the form says operators did not receive them. Writes are serialised and atomic **within one server process**; do not run several processes on one demo file. A damaged file is never overwritten (requests get 502 until it is repaired or removed). This file store needs a writable disk; use the Control Room adapter on serverless hosts. The file holds contact details and is never cleared automatically.

NOT VERIFIED
