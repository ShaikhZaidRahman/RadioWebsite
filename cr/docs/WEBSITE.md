# Website contract

Lets the station's public website (a separate project) send song requests and read published content.
Code: `src/app/api/website/*`, `src/app/api/requests/*`, `src/app/api/admin/content/*`, `src/lib/website.ts`.

**Nothing here plays or broadcasts anything.** A request is a row an operator reads and labels.

## Server-to-server only
Call these endpoints from the website's **server** (a server route, server action or back-end job), never from browser JavaScript.
- The bearer token is a secret. Anything shipped to a browser (including `NEXT_PUBLIC_*` variables) is public.
- **No CORS headers are sent**, on purpose, so browsers on other origins cannot read the responses. Do not add them at your proxy.
- Use HTTPS between the two servers.

Visitor -> website server -> control room. The website should do its own bot protection (captcha etc.) before forwarding.

## Tokens
Generate two different tokens, one per purpose:
```bash
openssl rand -hex 32   # WEBSITE_REQUESTS_TOKEN: may only POST song requests
openssl rand -hex 32   # WEBSITE_READ_TOKEN: may only read published content
```
Set them in the control room's environment, and give the same values to the website server. Restart both after changing.

| Setting | Effect |
|---|---|
| Token unset | That endpoint is disabled (404) |
| Token shorter than 32 characters, or both identical | Production start exits with code 1. In development a short token leaves the endpoint disabled |
| `REQUEST_CONTACT_RETENTION_DAYS` (default 30, `0` = keep) | See Retention below |
| `WEBSITE_MAX_PENDING_REQUESTS` (default 200) | New requests get 503 while this many are pending. It is a soft cap: simultaneous posts can overshoot it slightly |

## POST /api/website/song-requests
Also served at `/api/website/public/song-requests`, which is what the station website calls. Website settings:
`CONTROL_ROOM_API_URL=https://control.example.edu/api/website` and `CONTROL_ROOM_API_KEY=<WEBSITE_REQUESTS_TOKEN>`.
Header `Authorization: Bearer <WEBSITE_REQUESTS_TOKEN>`. JSON object body, 4 KB maximum.

| Field | Required | Max chars | Notes |
|---|---|---|---|
| `song` (or `title`) | yes | 120 | |
| `artist` | no | 120 | |
| `name` | no | 60 | Requester's name. Personal data, erased together with `contact` |
| `message` | no | 300 | |
| `contact` | no | 120 | Email or phone. Personal data: visible to moderators only, not logged. **Erased automatically** after `REQUEST_CONTACT_RETENTION_DAYS` (see Retention below) |
| `clientId` | no | 128 | Opaque per-visitor value (for example a salted hash of the visitor's IP). Used only for rate limiting, stored only as a hash |

Control characters and repeated whitespace are collapsed. Markup is stored as literal text; **if the website ever displays it, escape it**.

```bash
curl -X POST https://control.example.edu/api/website/song-requests \
  -H "Authorization: Bearer $WEBSITE_REQUESTS_TOKEN" -H 'Content-Type: application/json' \
  -d '{"song":"Mr. Brightside","artist":"The Killers","name":"Sam","message":"For the 5pm show","clientId":"visitor-hash-123"}'
```
`201`
```json
{"id":1,"status":"pending"}
```
Errors are `{"error":"..."}`, for example `400 {"error":"song is required"}` and `401 {"error":"Unauthorized"}`.

| Status | Meaning |
|---|---|
| 400 | Not a JSON object, or a missing, non-text or too long field |
| 401 | Missing or wrong token |
| 404 | Endpoint disabled (token unset) |
| 413 | Body over 4 KB |
| 429 | Rate limit |
| 503 | Pending list is full |

Rate limits: 60 per minute in total; 30 per minute per source address; 5 per 10 minutes per `clientId`. Without `TRUST_PROXY=true` all callers count as one source, so the effective limit is 30 per minute. Send `clientId`, otherwise one visitor can use up the whole allowance. Repeated wrong tokens are throttled (20 per minute, then 429); the correct token keeps working.

## GET /api/website/content
Header `Authorization: Bearer <WEBSITE_READ_TOKEN>`. Response has `Cache-Control: no-store`; cache on the website server if you like.
```bash
curl https://control.example.edu/api/website/content -H "Authorization: Bearer $WEBSITE_READ_TOKEN"
```
`200`
```json
{
  "generatedAt": "2026-12-08T23:17:11.030Z",
  "shows": [{"slug":"morning-mix","title":"Morning Mix","description":"Wake up","scheduleText":"Mon-Fri 08:00-09:00; Sat 21:00-23:00",
             "slots":[{"day":0,"start":"08:00","end":"09:00"},{"day":5,"start":"21:00","end":"23:00"}],
             "rjSlug":"dj-ana","category":"Music","social":[{"label":"Instagram","href":"https://instagram.com/morningmix"}]}],
  "rjs": [{"slug":"dj-ana","name":"DJ Ana","bio":"Indie","social":[{"label":"Instagram","href":"https://instagram.com/djana"}]}],
  "podcasts": [{"slug":"p1","title":"Pod","description":"","url":"https://example.edu/feed.xml","showSlug":"morning-mix","rjSlug":"dj-ana",
                "category":"Culture","publishedOn":"2026-11-20","durationSec":1800}],
  "schedule": [{"title":"Station ID","runAt":"2026-12-09T09:00:00.000Z","destination":"WEB_ONLY"}]
}
```
Only `published` items. `slots` is the machine-readable form of the show's schedule text (`day` 0 = Monday ... 6 = Sunday, 24-hour `HH:MM`, read by the website in its `NEXT_PUBLIC_STATION_TIMEZONE`, default Asia/Kolkata). `schedule` is up to 50 **future announcements** with destination `WEB_ONLY` or `BOTH` (it is not a programme grid; show times come from `slots`). PA-only entries, creators and internal ids are never included. Text that cannot be parsed (for example data written before validation existed) gives empty `slots` / `social`, never an error.

### Text formats (validated on write, so what is accepted is always readable)
| Field | Format | Example |
|---|---|---|
| show `schedule_text` (max 200) | `Day[-Day] HH:MM-HH:MM`, several separated by `;`. Days `Mon Tue Wed Thu Fri Sat Sun`; a day range may wrap (`Sat-Mon`); 24-hour times; start and end must differ; at most 70 slots | `Mon-Fri 08:00-09:00; Sat 21:00-23:00` |
| show / RJ `social` (max 500) | `Label https://url`, several separated by `;`. Label up to 30 characters; **only http(s) URLs** (never `javascript:`); at most 8 links | `Instagram https://instagram.com/x; YouTube https://youtube.com/y` |
| `rj_slug`, `show_slug` (max 60) | a slug: a-z, 0-9, hyphens | `dj-ana` |
| show / podcast `category` (max 40) | free text | `Music` |
| podcast `published_on` (max 10) | a real date `YYYY-MM-DD` | `2026-11-20` |
| podcast `duration_sec` (max 6) | whole seconds | `1800` |
A value that does not fit is refused with `400` and a message that says what to type. The slugs `rj_slug` / `show_slug` are not checked against existing rows; for a link to a missing show or RJ the website shows an empty host or show name.

## Moderation (signed-in staff)
Page **/requests** (administrator and operator; RJ has no access). The API behind it:
- `GET /api/requests?status=pending` returns `{"requests":[...],"pending":1}` (newest 200; `status` optional).
- `PATCH /api/requests/{id}` with `{"from":"pending","status":"approved","note":"optional"}`.
  `from` is the status you were looking at. If someone else changed it meanwhile you get `409`, so one operator cannot silently overturn another.

| From | Allowed next |
|---|---|
| pending | approved, rejected |
| approved | played, rejected |
| rejected | pending |
| played | none |

"played" is a label set by hand. It does not queue or play the song.

## Content administration (administrators)
Use the page **/content** (Website content): add, edit, hide or publish shows, RJs and podcasts; a hidden item disappears from the website's pages (404) within the website's `CONTENT_CACHE_SECONDS`. The same operations as JSON:
`GET|POST /api/admin/content/{shows|rjs|podcasts}` and `PATCH|DELETE /api/admin/content/{kind}/{id}`.
These use the normal sign-in cookie, and writes need an `Origin` header matching the site.

| Kind | Fields (max chars) |
|---|---|
| all | `slug` (required, a-z 0-9 hyphen, 60, unique), `status` (`published` default, or `hidden`) |
| shows | `title` (required, 120), `description` (2000), `schedule_text` (200), `rj_slug` (60), `category` (40), `social` (500) |
| rjs | `name` (required, 120), `bio` (2000), `social` (500) |
| podcasts | `title` (required, 120), `description` (2000), `url` (500, http or https), `show_slug` (60), `rj_slug` (60), `category` (40), `published_on` (10), `duration_sec` (6) |

```bash
B=https://control.example.edu
read -rs PW   # type the password; keeps it out of shell history
printf '{"username":"alice","password":"%s"}' "$PW" | curl -c jar -H "Origin: $B" -H 'Content-Type: application/json' -d @- $B/api/auth/login
curl -b jar -H "Origin: $B" -H 'Content-Type: application/json' $B/api/admin/content/shows \
  -d '{"slug":"morning-mix","title":"Morning Mix","description":"Wake up","schedule_text":"Mon-Fri 8am"}'
rm jar
```
(The `printf` form assumes the password has no `"` or `\` characters.) `201` returns `{"item":{...,"id":1,"status":"published","updated_at":"..."}}`; a duplicate slug is `409`.

All requests, moderation and content changes appear in the activity log.

## Retention of personal data (song requests)
`contact` and the requester `name` are personal data. A sweep (run by the worker every minute, and throttled inside the requests API so it also works with `WORKER_MODE=off`) erases both for every request older than `REQUEST_CONTACT_RETENTION_DAYS` (default **30**; `0` = never erase). The song, artist, message, status and moderation trail are kept. Each sweep that erased something writes one activity-log line with the count (never the data). Staff can also erase one request at once with **Erase contact** on /requests (`DELETE /api/requests/{id}`, any status; the log records that it happened, not what was erased). Backups made before an erase still contain the data until they expire: keep backup retention at or below the retention period if that matters to your college.

## Verified
`npm run test:website` and `test:website:pg` run these behaviours against real `next start` processes. Tested with the station website (`../college-radio`, `npm run test:control-room`: separate read and requests keys, an administrator creates an RJ and a show on /content and the website shows them, hide gives 404, publish brings it back, a stopped Control Room gives the stale banner) on one machine over plain HTTP; not between two hosts or over HTTPS. Behind nginx (apt 1.24, not Docker): `npm run test:proxy`.

## Programme schedule from AzuraCast: what it shows (session 32, written down in session 37)
When the AzuraCast address (`AZURACAST_INTERNAL_URL`, or else `NEXT_PUBLIC_AZURACAST_BASE_URL`) and `NEXT_PUBLIC_AZURACAST_STATION_ID` are set, the public schedule, ON AIR and Up next come from the AzuraCast schedule endpoint (`GET /api/station/{station}/schedule?start=&end=`, checked against the 0.23.7 source; not run against a real AzuraCast). Things to know:
- **It lists playlists and streamers, not shows.** Each entry is a scheduled playlist or a streamer (DJ) account; their names are shown as titles. A show on the site's Shows page is a different thing and the two are not linked.
- **`is_now` is ignored on purpose.** AzuraCast caches the reply for up to 600 seconds and computes `is_now` when the reply was built, so it can be up to 10 minutes old. The site rebuilds "current" and "next" itself from the weekly slots (every 30 seconds in the browser).
- The reply has no show text: `description` is only a generated label like "Playlist: name", so it is not shown. A one-off entry with start and end dates is displayed as a weekly slot. An entry that began yesterday and runs past midnight can appear.
- If AzuraCast is not set or not answering, the page falls back to the last good copy (marked), then to the Control Room content, then to the sample data; the line under the schedule names the source.

NOT VERIFIED
