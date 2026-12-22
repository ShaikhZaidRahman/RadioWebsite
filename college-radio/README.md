# Campus FM: college radio website

Public site for a college internet radio station. Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 3, Lucide icons, HTML5 Audio, AzuraCast public API.

## Status
Installs, type-checks and builds on Node 22 with Next 16.5.1 / React 19 (2 test steps fail, see cr/HANDOFF.md session 29), and its HTTP and browser behaviour is tested against real `next start` processes and a real Chromium (see "Tests"). **Not** run against a real AzuraCast server (AzuraCast's HLS included: only an ffmpeg mock was played), not deployed, and not checked for layout or accessibility in this round. The pinned station software is AzuraCast 0.23.7 and Liquidsoap 2.4.5 (AzuraCast 0.24.1 and Liquidsoap 2.4.6/2.4.7 exist and were not adopted).

## Requirements
Node.js 22.13 or newer. Internet access only for `npm install`: the two fonts are self-hosted (`src/fonts`, OFL licences included), so build and run need no request to Google.

## Install and run
```
npm install
cp .env.example .env.local      # then edit values
npm run dev                     # http://localhost:3000
```
Before deploying:
```
npm ci
npm test                    # sample data, schedule logic, validation, internal links
npm run lint                # tsc --noEmit
npm run build && npm start
```

## Tests
```
npm run build
npm run test:http           # rate limits, body size, parallel writes, headers, cross-site posts, 404s (fake Control Room)
npm run test:hostile        # about 2,100 hostile requests (section "Hostile-input tests")
npm run test:hostile:canary # canary secrets must not appear in the client bundle or prerendered output
PLAYWRIGHT_MODULE=/opt/npm-tools/node_modules/playwright npm run test:control-room   # real browser, both apps: request form, /content on the control room shows up on the site
PLAYWRIGHT_MODULE=/opt/npm-tools/node_modules/playwright npm run test:site           # mocks (AzuraCast, control room, ffmpeg HLS): caches, banners, nonce CSP, player, HLS (about 2-3 minutes (130 s measured), builds its own copy in .next-e2e)
npm audit
```
`test:control-room` needs the Control Room in `../cr` installed and built (`npm ci && npm run build` there; `CONTROL_ROOM_DIR` overrides the path), and with PostgreSQL an EMPTY database in `CR_DATABASE_URL`. `test:site` needs `ffmpeg` with libmp3lame. Both need a Chromium that Playwright can launch (`playwright` is not a dependency: install it globally or set `PLAYWRIGHT_MODULE`).
Behind nginx: `npm run test:proxy` in `../cr` starts this site and the control room behind nginx (see "Reverse proxy").

## Environment variables (`.env.local`; full list with comments in `.env.example`)
`NEXT_PUBLIC_*` values are baked into the browser bundle when you run `npm run build`: set them first, rebuild after changing them. The others are read by the server when it runs.

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_RADIO_STREAM_URL` | Public stream URL (Icecast). Copy it from your station's public page in AzuraCast; it differs between installs. Default: `http://localhost:8000/listen/college_radio/radio.mp3`. Also the fallback when HLS fails |
| `NEXT_PUBLIC_RADIO_HLS_URL` | Optional HLS playlist (`.m3u8`). Empty = direct stream only. Copy the real URL from AzuraCast. **HLS was not run on AzuraCast**; setup, what is unverified and the CDN rules are in [docs/HLS_AND_CDN.md](docs/HLS_AND_CDN.md) |
| `NEXT_PUBLIC_AZURACAST_BASE_URL` | AzuraCast URL as the browser sees it, no trailing slash (artwork, CSP) |
| `NEXT_PUBLIC_AZURACAST_STATION_ID` | Station short name or numeric ID |
| `AZURACAST_INTERNAL_URL` | Server-only. Address this site's server uses to reach AzuraCast's now-playing API, for example a private Docker address. Blank = `NEXT_PUBLIC_AZURACAST_BASE_URL` |
| `NOWPLAYING_CACHE_SECONDS` | `/api/now-playing` asks AzuraCast at most once per this many seconds however many listeners there are. 1-30, default 8 (outside the range = default) |
| `NOWPLAYING_STALE_SECONDS` | If AzuraCast stops answering, the last good answer is served, marked stale, for this long, then the site shows "unreachable". 0-300, default 30 |
| `NEXT_PUBLIC_SITE_URL` | Public site URL, used in the sitemap and metadata (set before building) |
| `NEXT_PUBLIC_STATION_TIMEZONE` | IANA timezone for ON AIR / Up next and for the show times typed in the control room |
| `CONTROL_ROOM_API_URL` | Server-only. The Control Room address plus `/api/website`. Blank = demo request storage and sample content |
| `CONTROL_ROOM_API_KEY` | Server-only. The Control Room's `WEBSITE_REQUESTS_TOKEN`. May only post song requests |
| `CONTROL_ROOM_READ_KEY` | Server-only. The Control Room's `WEBSITE_READ_TOKEN`, a **different** token. May only read published shows, RJs and podcasts. Blank = sample content with a visible "sample" banner |
| `CONTENT_CACHE_SECONDS` | The site reads content from the Control Room at most once per this many seconds. 0-3600, default 60. A show hidden in the control room disappears from the site after at most this long |
| `CONTENT_STALE_SECONDS` | If the Control Room stops answering, the last good content is served with a banner for this long, then the sample content. 0-604800, default 3600 |
| `TRUST_PROXY` | `true` only behind a proxy that overwrites `X-Forwarded-For` (the nginx example does); enables the per-visitor limit. **Set it in production** |
| `SONG_REQUESTS_PER_VISITOR`, `SONG_REQUESTS_WINDOW_SECONDS`, `SONG_REQUESTS_DAILY_TOTAL`, `SONG_REQUESTS_DAY_TIMEZONE`, `SONG_REQUESTS_TOTAL` | Song-request limits (owner's decision, 19 Dec 2026, second version). Defaults: **1 accepted request per visitor every 5 minutes** (`SONG_REQUESTS_PER_VISITOR=1`, `SONG_REQUESTS_WINDOW_SECONDS=300`) and **at most 100 accepted requests per day for the whole station** (`SONG_REQUESTS_DAILY_TOTAL=100`; "the RJ accepts only the top 100 requests of the day"). A day is a calendar day in `SONG_REQUESTS_DAY_TIMEZONE` (default `Asia/Kolkata`, a new day at 00:00 there). `SONG_REQUESTS_TOTAL` is an optional station-wide limit per window (not set by default). Visitors can only be told apart with `TRUST_PROXY=true`; without it all visitors share one 5-minute slot |
| `DEMO_DATA_DIR` | Folder for the demo request file (default `./data`) |

How long song-request contact details are kept is decided in the Control Room (`REQUEST_CONTACT_RETENTION_DAYS`, default 30 days, then erased; see `../cr/docs/WEBSITE.md`). In demo mode (no `CONTROL_ROOM_API_URL`) requests stay in `data/requests.json` with no automatic erasure.

Only the public API (`/api/nowplaying/{id}`) is used on the station side. No AzuraCast admin credentials are needed or read.

## Station identity (session 34)
Station name, college name, contact e-mail, address, tagline and the "Who we are" About text come from `NEXT_PUBLIC_STATION_NAME`, `NEXT_PUBLIC_COLLEGE_NAME`, `NEXT_PUBLIC_CONTACT_EMAIL`, `NEXT_PUBLIC_STATION_ADDRESS`, `NEXT_PUBLIC_TAGLINE`, `NEXT_PUBLIC_ABOUT_TEXT` (see `.env.example`). They are read in `src/lib/config.ts` (`readIdentity`). Unset values show a PLACEHOLDER ("Campus FM", "Your College Name", "radio@yourcollege.edu", "Your College Address, Kolkata"); `node --experimental-strip-types scripts/config.test.mjs --list` prints which are still unset. They are baked in at build time: rebuild after changing them. Vision, Mission and Get involved on the About page are generic defaults in `config.ts`, not env values. The Instagram and YouTube footer links are still generic (`https://instagram.com`, `https://youtube.com`). `npm run test:config`: 18 checks. NOT VERIFIED on a real deployment.

## AzuraCast setup
1. Set the three AzuraCast variables above.
2. If the site and AzuraCast use different origins, allow your site's origin under Administration > System Settings > Allowed CORS origins.
3. In production serve both over HTTPS; browsers block an HTTP stream or API on an HTTPS page.

## Offline and demo behaviour
- If AzuraCast is unset or unreachable (and the stale window of `NOWPLAYING_STALE_SECONDS` has passed), the player area shows a "Station status unavailable" notice with placeholder text labelled "Sample". Sample metadata is never shown as live. The player also says that the page is not itself a live broadcast.
- Pressing play with an unreachable stream shows "Connecting…", retries up to 5 times with backoff, then shows an error with instructions.
- Shows, RJs, schedule and podcasts come from the Control Room when `CONTROL_ROOM_API_URL` and `CONTROL_ROOM_READ_KEY` are set and it answers. The banner states are: none (current Control Room data), "last saved ... may be out of date" (stale: Control Room unreachable, last good data), "Sample content: ... (no control room connected)", and "Sample content: the control room can't be reached right now". The sample data in `src/lib/data.ts` is only the fallback. Sample podcasts have no audio, so they say "Audio isn't uploaded yet".

## Routes
`/`, `/listen`, `/schedule`, `/shows/[slug]`, `/rjs`, `/rjs/[id]`, `/podcasts`, `/podcasts/[id]`, `/about`, plus `sitemap.xml` and `robots.txt`.

## Replacing sample content
Real content is entered by an administrator on the Control Room's **/content** page (formats such as `Mon-Fri 08:00-09:00; Sat 21:00-23:00` for show times and `Instagram https://...; YouTube https://...` for links are in `../cr/docs/WEBSITE.md`). The fallback sample data is in `src/lib/data.ts`: every programme name needs a matching show and every show an RJ (`npm test` checks this); `photo`, `art` and `audioUrl` use files under `public/`. Rename "Campus FM" and "Your College Name" in `src/lib/config.ts`, `Footer.tsx`, `Hero.tsx` and `about/page.tsx`.

## New in this upgrade (see `docs/SONG_REQUEST_API.md`)
- **Recently played:** `/listen` shows up to 20 tracks from AzuraCast's public `song_history` (length depends on the history setting on your server) with artwork and time. Polls every 15 s, paused while the tab is hidden. When the station is unreachable it shows tracks labelled as demo samples.
- **Song requests:** `/request` and `POST /api/song-requests`: validation, honeypot, rate limits, cross-site protection, sanitising, status `pending`. Stored via the adapter in `src/lib/controlRoom.ts`.
- **On air / up next:** homepage panel using `NEXT_PUBLIC_STATION_TIMEZONE`; handles midnight-crossing and empty days. "ON AIR" only appears when AzuraCast confirms the station is online; the scheduled show and the live DJ from AzuraCast are shown separately.
- **Sharing:** Web Share API, copy link and X on show, RJ and podcast pages.
- `npm test` now also covers schedule logic (including midnight) and request validation.

## Security
Security headers on every response (no `X-Powered-By`). Pages carry a per-request nonce Content-Security-Policy (`src/proxy.ts`, `src/lib/csp.ts`): scripts only with the nonce plus `'strict-dynamic'` (no `unsafe-inline`, no `unsafe-eval` in production), `style-src` keeps `'unsafe-inline'` (React style attributes), `media-src` allows `https:` because podcast audio may be hosted anywhere. Checked in Chromium by `npm run test:site` (zero violations on 7 pages; an injected inline script and handler are blocked). Other pieces: same-origin JSON-only song requests, 5000-byte body limit, rate limits (docs/SONG_REQUEST_API.md), secrets server-side only. The site refuses to be framed; relax `frame-ancestors` and `X-Frame-Options` in `next.config.mjs` if the college wants to embed it. `package.json` overrides the postcss copy inside Next to the project's own (build-time only).

## Not done / unverified
- **AzuraCast: nothing here has run against it.** Now-playing and HLS were tested against mocks (`npm run test:site`); the HLS mock is MP3 in MPEG-TS because the sandbox Chromium has no AAC, so AAC playback and Safari/iOS native HLS were not tried. See [docs/HLS_AND_CDN.md](docs/HLS_AND_CDN.md).
- Content from the Control Room is tested on one machine over plain HTTP (`npm run test:control-room`), not between two hosts or over HTTPS.
- Seeking a podcast by dragging the slider was never confirmed.
- Layout at 375/768/1024 px, a screen reader, a contrast tool, `next/image` optimisation and a real AzuraCast server: not checked.
- The demo MP3 is a generated test tone (`public/demo/`, labelled in the episode text).

## Hostile-input tests and known framework limits (session 9)
`npm run test:hostile` (after `npm run build`) starts local production servers and sends about 2,100 hostile requests: song-request fields (demo store and a mock Control Room), Host / X-Forwarded-Host poisoning, redirects, path traversal, `/_next/image`, methods and overrides, protocol abuse, secret exposure. `npm run test:hostile:canary` rebuilds a copy with canary secrets and searches the output.
- Set `NEXT_PUBLIC_SITE_URL` **before `npm run build`**: sitemap, robots and metadata are generated at build time (a build without it uses http://localhost:3000).
- Put the site behind a proxy that refuses `TRACE`/`TRACK` (Next 16.5.1 answers a generic 500 for them and logs a stack trace). See "Reverse proxy" below.
- `next/image` (Next 16.5.1) refuses images from loopback and private addresses unless `images.dangerouslyAllowLocalIP` is set. **This project does not set it** (`next.config.mjs`; the hostile test checks the file and checks that the real config refuses a local mock with 400). It follows up to 3 redirects from the configured AzuraCast host and re-applies the private-address rule on every hop, but does NOT re-check the redirect target against `remotePatterns`: a hostile or compromised AzuraCast host could redirect the optimizer to another PUBLIC host. Left at the default because AzuraCast art can legitimately redirect (for example to external storage); `images.maximumRedirects: 0` would stop it and would break such art. Not tested against a real public host.
- **Public files (`public/`, e.g. `/demo/sample-episode.mp3`), session 30.** Next 16.5.1 answers a wrong method or an unsatisfiable or malformed `Range` header for a file in `public/` with a plain 500 (an app-only build has no pages-router `/_error`; seen on 16.4.6 and 16.5.1, also in a webpack build). Next 15 answered 405 and 416. `src/proxy.ts` now answers those two cases itself, only for a request that names an existing file in `public/` and is not GET/HEAD or carries `Range` (405 with `Allow: GET, HEAD`; 416 with `Content-Range: bytes */size`, using the same rule as the framework's own range parser; a request with `If-Range` is left to the framework). Valid ranges and plain GETs are untouched (206 / 200). If the guard is ever removed or fails, the same can be done at the reverse proxy: refuse methods other than GET and HEAD (`deploy/nginx/block-methods.conf` in `../cr` already does that for the allowed list only, so add `limit_except GET HEAD { deny all; }` for `/demo/` and other static paths) and drop or validate `Range` headers that are not `bytes=` followed by digits and one dash. A `pages/_error` workaround was tried and does NOT work with Turbopack (empty pages manifest, build fails); it works only with `next build --webpack`, which was not adopted.
- Malformed percent-encoding such as `/shows/%` still gets a 500 from Next 16.5.1 (checked again in session 30 in both apps with `badPath()` removed), so `badPath()` in both `src/proxy.ts` files stays and answers 400.
- Unknown show/RJ/podcast ids answer a clean 404 but Next logs an internal `NoFallbackError` line each time: rotate logs.

## Reverse proxy (TRACE/TRACK, Host, X-Forwarded-For)
Use the nginx files in `../cr/deploy/nginx/` (`block-methods.conf` + `control-room.conf`; for this site copy `control-room.conf`, change the upstream to this site's port and include `block-methods.conf` in the same way). They answer everything except GET, HEAD, POST, PUT, PATCH, DELETE and OPTIONS (so TRACE and TRACK in any letter case, WebDAV verbs and invented methods) with `405` and an `Allow` header before the request reaches the app, keep the `Host` header exactly as the browser sent it (the song-request POST compares `Origin` with `Host`), and **overwrite** `X-Forwarded-For` with the real client address (never append a client-supplied value; this site uses the last entry when `TRUST_PROXY=true`).
**What was run:** `npm run test:proxy` in `../cr`, with **nginx 1.24.0 from Ubuntu's apt in front of the real built control room, this real built website and a recording stand-in upstream: 24 checks passed**. **Docker was not used** (the registry is blocked here), so the `proxy` service in `../cr/docker-compose.yml` (image `nginx:1.27-alpine`) was never started. Direct TRACE to either app still answers 500 (framework limit, documented); through nginx it is 405 and neither app sees it (their logs do not grow). Set `TRUST_PROXY=true` only behind such a proxy.

## Load test (simulated listeners)
`npm run loadtest -- --base <url> --listeners N --duration S` and `npm run loadtest:local`; see `docs/LOADTEST.md`. Not a CDN or AzuraCast test.

## Programme schedule from AzuraCast: what it shows (session 32, written down in session 37)
When the AzuraCast address (`AZURACAST_INTERNAL_URL`, or else `NEXT_PUBLIC_AZURACAST_BASE_URL`) and `NEXT_PUBLIC_AZURACAST_STATION_ID` are set, the public schedule, ON AIR and Up next come from the AzuraCast schedule endpoint (`GET /api/station/{station}/schedule?start=&end=`, checked against the 0.23.7 source; not run against a real AzuraCast). Things to know:
- **It lists playlists and streamers, not shows.** Each entry is a scheduled playlist or a streamer (DJ) account; their names are shown as titles. A show on the site's Shows page is a different thing and the two are not linked.
- **`is_now` is ignored on purpose.** AzuraCast caches the reply for up to 600 seconds and computes `is_now` when the reply was built, so it can be up to 10 minutes old. The site rebuilds "current" and "next" itself from the weekly slots (every 30 seconds in the browser).
- The reply has no show text: `description` is only a generated label like "Playlist: name", so it is not shown. A one-off entry with start and end dates is displayed as a weekly slot. An entry that began yesterday and runs past midnight can appear.
- If AzuraCast is not set or not answering, the page falls back to the last good copy (marked), then to the Control Room content, then to the sample data; the line under the schedule names the source.

## NOT VERIFIED (session 30)
Docker, AzuraCast, Liquidsoap routing, Piper, Supabase, a CDN, a real PA or venue, and image optimisation against a real public AzuraCast host (the image checks use a local mock; the redirect re-check on a public target was read in the Next source, not run). The public-file guard was tested with curl and the hostile suite on one file (`/demo/sample-episode.mp3`) behind `next start`, not behind nginx and not with real audio players. The `limit_except` / `Range` reverse-proxy rules suggested above were NOT run. The 15 December 2026 Next.js security patch was NOT published when this was written (7 December 16.5.1 was the newest stable), so the apps are NOT on the patched release.

NOT VERIFIED
