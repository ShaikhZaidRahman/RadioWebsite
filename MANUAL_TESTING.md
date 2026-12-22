# Manual testing

## Start
1. Install Node 22.13 or newer. Unzip, open a terminal in the unzipped folder.
2. `node setup.mjs` (first time only; needs internet). It prints three test logins and saves them in `TEST_LOGINS.txt`.
3. `node start.mjs`
4. Control Room: http://localhost:3000. Website: http://localhost:3001. Use Chrome or Firefox.

To start again from empty: stop the apps, delete `cr/data`, run `node setup.mjs`.

## What this setup cannot test
Announcements are **simulated**: nothing is broadcast. There is no AzuraCast, so the website has no live audio or now-playing, and an "unavailable" message there is expected. Text-to-speech makes a tone, not speech. Emergency output cannot be heard.

## Checklist (sign in as admin unless stated)
- [ ] Audio library: upload an MP3 or WAV, activate it, search, filter by category, set and clear a last day.
- [ ] Announcements: send it to PA, web and both. Send a priority one and check it asks for confirmation.
- [ ] Destination presets: save, use, change, delete.
- [ ] Schedule: add an entry two minutes ahead and watch it get queued. Cancel another.
- [ ] Text-to-speech: add a dictionary word, preview, generate, approve.
- [ ] Random announcements: add and remove a quiet date and an event day.
- [ ] Website content: add an RJ, then a show for that RJ with times such as `Mon-Sun 18:00-19:00`, then a podcast. Check they appear on the website. Hide one and check it goes.
- [ ] Website: send a song request. In the Control Room, approve it, mark it played, erase the contact.
- [ ] Website: open every page, on a narrow window too.
- [ ] Users: grant the operator forced announcements, check as operator, revoke.
- [ ] Sign in as operator and as RJ: check they cannot see or change admin items.
- [ ] Activity log: filter and download the CSV; open it in your spreadsheet program.
- [ ] Emergency output: open the page; with no setup it should not be able to start a real broadcast.

For each fault, note the page, what you clicked, what you expected, what happened, and a screenshot.

## NOT VERIFIED
`setup.mjs` and `start.mjs` were run on Linux only, not on Windows or macOS.

---

## Fixes from the second round of hand testing (items A1 to C5): one check each

Do these after `npm.cmd run build` in BOTH `cr` and `college-radio`, then a restart. Take a backup first (`node scripts/ops/backup.mjs` in `cr`): migration 012 (picture column) runs on the first start.

**A1 Pictures.** Control Room, Website content: open an RJ, a show and a podcast. Save the item, then choose a PNG, JPEG or WebP under 2 MB and press Upload: a preview appears. Try a `.svg`, a `.gif`, a text file renamed to `.png`, and a photo over 2 MB: each is refused with a message and nothing changes. Replace the picture (old one disappears from `cr/data/images`), then Remove it. Hide the item: its picture must stop showing on the website within a minute. Website: the picture shows on the RJ, show and podcast cards and pages, in the schedule cards and in the "on air now" box; an item without a picture shows its initials in a coloured square.

**A2 Monitor web stream.** Dashboard, press "Monitor web stream": a spinner while it connects, then sound. Unplug the stream (or set a wrong address): a red/white message says why. It never fails silently.

**A3 Dropdowns.** On Library, Schedule, Requests, Random, Logs, TTS, Emergency and Announcements, open each list, pick another option, wait ten seconds: the choice must still be there. If it still fails, write down which page, which browser (Chrome, Edge or Firefox) and what exactly happens (list will not open, options cannot be clicked, or the value jumps back). Also open the menu on a narrow window, then widen the window: the page must be clickable.

**A4 Emergency clip.** Emergency page with no clips: a sentence explains the list is empty, with a link to the Audio library, and an "Upload a new emergency clip" box. Give a title, pick an .mp3/.wav/.ogg, press "Upload and choose": the clip is selected. Press "Save clip". Nothing starts until you press Start and type EMERGENCY (use the simulated backend, never the real PA, for this check).

**A5 Sidebar tag.** The sidebar, the top bar and the phone drawer show no "6/12" style number, for admin, operator and RJ.

**B1 Song request validation.** Website /request: Email and Mobile are separate, one is required. `test@test.com`, `abc@abc.com`, `a@a.a`, `x@mailinator.com` and `a..b@gmail.com` are refused with a message and an example. Mobile `9999999999`, `1234567890`, `5123456789` and `98765` are refused; `98765 43210`, `+91 98765 43210` and `098765-43210` are accepted. A real address or number sends.

**B1b Song request limits (needs the site behind the proxy with `TRUST_PROXY=true`).** Send one valid request: it is received. Send a second one from the same phone or browser within 5 minutes: the page shows "Too many requests. Please try again in a few minutes." After 5 minutes it is accepted again. A second person on another phone can send during those 5 minutes. After the 100th accepted request of the day (counted from midnight India time) everybody sees "Today's song requests are full: the RJ accepts only the top 100 requests of the day. Please try again tomorrow." (To try this without 100 requests, set `SONG_REQUESTS_DAILY_TOTAL=3` and restart the site.)

**C1 Artwork.** Website home and Listen: the current song shows its cover; when the cover cannot load a music-note square shows, never a broken-image icon. Control Room dashboard: the now-playing card shows the cover too.

**C2 Footer and time format.** Website footer is compact (no big empty band), and there is no 12/24-hour switch anywhere. Times are 12-hour. (The Control Room clock stays 24-hour on purpose.) While the mini player is showing, scroll to the bottom: the footer's last line is not hidden behind the bar.

**C3 Width.** Look at both apps at 1366, 1440 and 1920 px wide: the content uses the width with modest side margins, long paragraphs are still a readable line length.

**C4 Layout.** Narrow the window to 360 px on every page of both apps: nothing scrolls sideways, long names wrap, buttons wrap onto a second line instead of leaving the screen, and short pages keep the footer at the bottom.

**C5 Motion.** Website: a quick branded flash on the first load only; sections fade up once as you scroll; the mini player shows a spinner while connecting. Control Room: buttons show a spinner while working, dialogs and toasts slide in, lists show grey placeholders while loading. In Windows "Show animations" OFF (or `prefers-reduced-motion`): no motion at all, and all content is visible. With JavaScript disabled in the browser, the website is fully readable.

NOT VERIFIED


## Part 15 second attempt (pointer, written when work stopped early)
The full steps for loading cr-routing.liq into the owner's AzuraCast and the manual ducking test list are still TO BE WRITTEN (see NEXT_SESSION_PROMPT.md, section 2). Until then: Station > Edit Liquidsoap Configuration, section pre_broadcast, see cr/docs/LIQUIDSOAP.md.

NOT VERIFIED


## Part 15 third attempt: load cr-routing.liq into your AzuraCast and listen to the ducking
This replaces the pointer above (the pointer is kept). The engine and the 5 percent ducking were measured only on standalone Liquidsoap 2.4.5 + Icecast, never on your AzuraCast.

**Load the script (once)**
1. In AzuraCast: System Administration > System Settings: "Allow Stations to Edit Raw Liquidsoap Configuration" must be ON. If it is off, every custom section is silently left out.
2. Station > Edit Liquidsoap Configuration > Export: save a copy of what is there now (your way back).
3. Open `cr/liquidsoap/cr-routing.liq`. At its top, replace the three `environment.get(...)` lines with literals: `cr_token = "<at least 16 random characters, the same text as LIQUIDSOAP_CONTROL_TOKEN in cr/.env.local>"`, `cr_dir = "/var/azuracast/stations/<short_name>/media/cr_audio"` (the shared folder, see cr/docs/LIQUIDSOAP.md) and `cr_port = 8099`. Use literals: it was not checked that AzuraCast passes extra environment variables to Liquidsoap.
4. The `CR_DUCK_LEVEL_PERCENT`, `CR_DUCK_FADE_DOWN_SEC` and `CR_DUCK_FADE_UP_SEC` variables are OPTIONAL. The Control Room sends its own values (5 percent, 1 s down, 2 s up) with every announcement, so you do not need to set them in AzuraCast.
5. Paste the whole script into the box `pre_broadcast`, then the two lines from cr/docs/LIQUIDSOAP.md (`radio = cr_route("web", radio)` and the `/pa` output with your Icecast port and source password). Save. AzuraCast checks the script at once and shows Liquidsoap's error if there is one.
6. Station > Logs > Liquidsoap Log: no error; the sources `cr_out_web` and `cr_out_pa` appear. In cr/.env.local set `ANNOUNCEMENT_BACKEND=liquidsoap`, `LIQUIDSOAP_CONTROL_URL` and `LIQUIDSOAP_CONTROL_TOKEN`, restart the Control Room. The header must show ANNOUNCEMENTS LIVE (LIQUIDSOAP).

**Listen (two browser tabs plus the PA, or earphones on the PA mount)**
Open the station stream (http://localhost:8000/radio.mp3, or your station's stream URL) in one tab and the website mini player in another. Keep music playing.
1. Announcements > Quick announcement: type a short text, destination BOTH, press "Make announcement". Expected: the music dips to about 5 percent (very quiet, still just audible) about a second BEFORE the voice, the voice is clear, the music rises smoothly over about 2 seconds after it ends and returns to the full level. No sudden jump.
2. Repeat with PA ONLY: only the PA dips, the web stream stays at full level and the voice is not heard on the web.
3. Repeat with WEB ONLY: only the web stream dips, the PA is untouched.
4. Web listeners hear every announcement a few seconds LATER than the PA (the web stream is buffered). Write down how many seconds you measured.
5. Priority (forced) announcement: needs the grant and a confirmation. The music is replaced completely on the chosen outputs, then returns.
6. With Piper not installed the demo voice is a tone, not words. That is expected and the page says so.

Write down: what you heard, the delay in seconds, and anything that sounded like a jump or a click.

NOT VERIFIED


## Part 15 third attempt: Local-run notes (Windows / PowerShell)
- PowerShell has no `&&` (older versions) and no `sed`. Run one command per line. Use `npm.cmd` instead of `npm` if PowerShell refuses to run the script.
- `NEXT_PUBLIC_AZURACAST_BASE_URL` (college-radio) is ONLY the origin, for example `http://localhost` or `http://localhost:8080`, with no path and no trailing address of a station page.
- The public stream address goes in `NEXT_PUBLIC_RADIO_STREAM_URL`, for example `http://localhost:8000/radio.mp3`.
- `NEXT_PUBLIC_*` values are written into the site when it is BUILT. After editing `.env.local` of college-radio, run the build again (`npm.cmd run build`) and restart. A restart alone is not enough.
- Control Room: `cr/.env.local` holds `AZURACAST_BASE_URL` (origin only) and `AZURACAST_STATION_ID` (and the API key). A change there needs a restart of the Control Room, not a rebuild.
- If the Control Room says "AzuraCast is not connected", it names the origin it tried and the reason; check these two values first.

NOT VERIFIED

## Go live with a microphone (Part 15, sixth pass; for the owner)

1. In AzuraCast create a streamer (Station > Streamers / DJs) and note host, port, mount, username and password.
2. Optional: put `LIVE_SOURCE_HOST`, `LIVE_SOURCE_PORT`, `LIVE_SOURCE_MOUNT` in `cr/.env.local` and restart; open Control Room > Go live and check they show (the password never does).
3. In BUTT (Settings > Main > Server > Add, Icecast) or Mixxx (Preferences > Live Broadcasting) enter the details, pick the microphone, connect. Within a few seconds the Go live page and the dashboard should say you are live; listeners hear your voice instead of the AutoDJ. Disconnect: the AutoDJ returns.
4. While live, send a normal Quick announcement (Announcements page): you should hear the voice lowered under it. Note by ear how it sounds; this was never tested with a real microphone or on your AzuraCast.
5. Stop AzuraCast (or break AZURACAST_BASE_URL): every page except Emergency output shows the "not connected" layer; Emergency output stays usable.

NOT VERIFIED

## Desk microphone button (needs ffmpeg and an AzuraCast streamer account)

1. In `cr/.env.local` set `LIVE_SOURCE_PORT`, `LIVE_SOURCE_USER`, `LIVE_SOURCE_PASSWORD` (and `LIVE_SOURCE_HOST`, `LIVE_SOURCE_MOUNT`, `LIVE_SOURCE_TLS` as AzuraCast shows them). Restart.
2. Open the Control Room on localhost or https > Go live > **Start microphone** > **Start, ON AIR**. ON AIR and a moving level meter should show, and listeners should hear you.
3. Press **Stop microphone**: the AutoDJ returns.
4. Start again and close the tab: within about 10 seconds the AutoDJ returns, and the Activity log says why.
5. Try a wrong password: a clear refusal, and the password is not shown anywhere.
6. Sign in as an operator: no Start button; tick an RJ under "Who may use the microphone". Sign in as that RJ on a phone (https) and repeat steps 2 to 4. Untick while they speak: it stops.
7. With Docker: put the `LIVE_SOURCE_*` settings in `cr/.env`, run `docker compose up -d --build`, then repeat.

NOT VERIFIED
