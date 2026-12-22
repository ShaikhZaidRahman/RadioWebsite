# HLS listening and CDN

> **Status: AzuraCast's HLS was NOT run.** No AzuraCast server was available in any session (the registry is blocked, see cr/HANDOFF.md).
> What was run: the website's HLS player (`PlayerProvider.tsx`, hls.js in Chromium via Playwright) against a **mock**: `ffmpeg` writing a live
> `.m3u8` playlist with MP3 segments in MPEG-TS (the sandbox Chromium has no AAC decoder), served by a small Node server (`npm run test:site`).
> AzuraCast's own HLS output (AAC in MPEG-TS according to issue reports on GitHub), real Safari/iOS native HLS, AAC playback in a real browser,
> and any CDN were **not** tested. Treat everything about AzuraCast and CDNs below as a checklist to verify, not as a result.

## What the website does
- `NEXT_PUBLIC_RADIO_HLS_URL` empty (default): the player uses the direct Icecast URL `NEXT_PUBLIC_RADIO_STREAM_URL`, as before.
- Set: pressing play tries HLS first. Safari/iOS plays the playlist natively; other browsers use hls.js. A short outage (network error) is retried up to 4 times with
  growing delays; if HLS gives up (permanent errors, or the media cannot be decoded) the player switches to the Icecast URL until the listener presses play again.
- The page's Content-Security-Policy adds the origin of the HLS URL to `media-src` and `connect-src` by itself (`src/lib/csp.ts`).
- Both `NEXT_PUBLIC_*` values are **baked into the client bundle at build time**: set them before `npm run build`, rebuild after changing them.
- Keep `NEXT_PUBLIC_RADIO_STREAM_URL` set even with HLS on: it is the fallback.

## Enabling HLS in AzuraCast 0.23.7 (UNVERIFIED: not run, and the exact 0.23.7 screens could not be confirmed from official documentation)
What is known, and from where:
- AzuraCast's maintainer wrote (features.azuracast.com, suggestion "HLS Streaming Support (M3U8 Playlist)", June 2022) that HLS is enabled **from the "AutoDJ" tab in the station profile**, that AzuraCast creates some sensible sub-streams, and that you can customise them under **"Broadcasting" > "HLS Streams"**.
- The 0.17.0 release notes (June 2022) say HLS is configured "the same way you would configure mount points", with listeners automatically getting the stream that suits their bandwidth; 0.17.2 added HLS streams to the public player and listener statistics. (Read from a copy of AzuraCast's CHANGELOG on GitHub; the official docs site has no HLS page that was found.)
- Issue reports for 0.17.x (AzuraCast issues #6025, #6108, #6184) show the Liquidsoap block AzuraCast generates: `output.file.hls(playlist="live.m3u8", segment_duration=4.0, segments=5, ...)` writing into `/var/azuracast/stations/<station_short_name>/hls`, AAC streams in MPEG-TS, segment names built from stream name, duration, timestamp and position (so every segment file has a unique name).
- The official documentation pages that were fetched (user guide: station management, streaming software) do not mention HLS.

What was **not** found and must be checked on the real 0.23.7 server (do not guess these):
1. Whether the toggle is still on the "AutoDJ" tab of the station's **Edit Profile** form in 0.23.7, or has moved to the **Broadcasting** section. Search both for the word "HLS".
2. The **public URL of the playlist**. Do not construct it. Take it from the station's public player page (browser developer tools, Network tab, filter `m3u8`) or from the HLS Streams page if it shows one, then test it: `curl -sI '<url>'` (expect 200 and a playlist content type) and `ffprobe '<url>'`.
3. Whether the "Allowed CORS origins" setting (Administration > System Settings) applies to the HLS files. If not, add the CORS header at your proxy or CDN (below).
4. Segment length, number of segments and the resulting delay. From the 0.17 reports it is a few tens of seconds behind live; measure it.

Procedure once you have a server:
1. Enable HLS as above, wait for the first segments, open the playlist URL in a browser or `curl` it twice a few seconds apart (the list must change).
2. Set `NEXT_PUBLIC_RADIO_HLS_URL=<that url>` in the website's environment and **rebuild**.
3. On `/listen` press play. While playing, the status line ends with "(HLS)" or "(direct stream)". Test in Chrome (hls.js), Firefox, Safari on a Mac and an iPhone (native). Test with the Icecast mount switched off (the player must still play HLS) and with HLS switched off (the player must fall back to Icecast).
4. AzuraCast's own announcements, ducking and the Control Room's simulated/real routing are independent of this page; **HLS adds delay**, so "now playing" text (separate 8-second server cache) and the audio will not line up exactly.

## CDN in front of HLS (UNVERIFIED: written from how HLS works, no CDN was used)
A playlist changes every segment; segments never change once written. Cache them differently.

| What | Rule | Why |
|---|---|---|
| `.m3u8` playlist | TTL **1-2 seconds** (`Cache-Control: public, max-age=1`), never longer than half a segment | A stale playlist makes listeners request segments that are gone, or stall. With a segment of about 4 s, 1-2 s keeps the list fresh and still collapses thousands of listeners into one origin request per second |
| Segments (`.ts`, `.aac`, ...) | Cacheable for about **a minute** (`max-age=60`) | Unique names, never rewritten. The live window is only some tens of seconds, so one minute covers every listener without keeping old audio |
| Errors (404, 5xx) from the origin | Do not cache, or at most 1 s | A short origin hiccup must not become a long outage |
| CORS | `Access-Control-Allow-Origin: https://<your site>` (or `*`) on the playlist **and** the segments, answer `OPTIONS` if your CDN does not pass it through; add `Vary: Origin` if the value depends on the origin | hls.js fetches with XHR/fetch, so another origin needs CORS. Native Safari playback does not. Simplest: serve HLS from the same origin as the website (a CDN path on the site's own domain) and no CORS is needed |
| Cookies | None: strip `Set-Cookie` from the origin, do not forward `Cookie`, keep cookies out of the cache key | A cookie makes most CDNs treat the response as personal and skip the cache |
| Content types | `.m3u8`: `application/vnd.apple.mpegurl`; `.ts`: `video/mp2t` | Some players refuse a wrong type |
| Origin protection | Collapse simultaneous misses for the same file (request coalescing, "origin shield", `proxy_cache_lock` in nginx) | Without it, a cache miss at the start of a segment sends one request per listener |
| Compression | Playlist: gzip is fine. Segments: do not compress | Audio is already compressed |

An nginx caching proxy that follows these rules (a starting point, **untested**; the origin name and paths are placeholders):
```nginx
proxy_cache_path /var/cache/nginx/hls levels=1:2 keys_zone=hls:10m max_size=500m inactive=2m;
server {
    listen 80;
    location ~ \.m3u8$ {
        proxy_pass http://azuracast_origin;       # your AzuraCast web address
        proxy_cache hls; proxy_cache_valid 200 1s; proxy_cache_lock on; proxy_ignore_headers Set-Cookie; proxy_hide_header Set-Cookie;
        proxy_set_header Cookie ""; add_header Access-Control-Allow-Origin "https://radio.example.edu" always; add_header Vary Origin always;
    }
    location ~ \.(ts|aac|mp4|m4s)$ {
        proxy_pass http://azuracast_origin;
        proxy_cache hls; proxy_cache_valid 200 60s; proxy_cache_lock on; proxy_ignore_headers Set-Cookie; proxy_hide_header Set-Cookie;
        proxy_set_header Cookie ""; add_header Access-Control-Allow-Origin "https://radio.example.edu" always; add_header Vary Origin always;
    }
}
```
Side effects to check: AzuraCast counts HLS listeners from the requests it sees, so a CDN that answers most requests itself will make the listener statistics too low (expected, not measured). Icecast's direct stream (`NEXT_PUBLIC_RADIO_STREAM_URL`) is a long-lived connection per listener and is **not** cacheable: a CDN does not help there, only a relay or HLS does.

## What would make this verified
A server with AzuraCast 0.23.7: enable HLS, record the exact screens and URL in this file, run `/listen` in the browsers listed above, then put the CDN or the nginx example in front and repeat with 100 simultaneous listeners (for example `ffmpeg` readers) while watching the origin's request rate.

## Part 14: the player compared with this page
Read `src/components/PlayerProvider.tsx` against the "What the website does" section; no code change was needed. Matches: HLS only when `NEXT_PUBLIC_RADIO_HLS_URL` is set; native playback when `canPlayType("application/vnd.apple.mpegurl")` is true, else hls.js; a fatal network error is retried 4 times after 2, 4, 8 and 8 seconds; a media error gets 2 `recoverMediaError()` tries; then the player switches to the Icecast URL until the listener presses play again; the counters reset when audio plays; the CSP adds the HLS origin to `media-src` and `connect-src` and allows `blob:` workers. `scripts/site.e2e.mjs` covers a short outage and a permanent 503 against the mock.

One thing to watch, not tested: the code uses the browser's native HLS whenever `canPlayType` says yes. If a Chromium-based browser on your audience's devices ever answers yes, it takes the native path, where hls.js's retry steps do not apply and only the `onFail` retries (two, then Icecast) do. Check this on real Chrome, Edge and Android devices.

NOT VERIFIED

