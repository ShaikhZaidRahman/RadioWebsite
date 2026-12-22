# Operator guide (Control Room)

For administrators and operators. Written from the code and existing docs of this repository (session 19). **Nothing here has been used on a real AzuraCast station, a real PA or at a venue.** By default the Control Room runs in SIMULATED mode: see "What SIMULATED and completed mean".

## Roles in one table
| | Administrator | Operator | RJ |
|---|---|---|---|
| Trigger a normal announcement | yes | yes | no (read-only) |
| Cancel a pending item | yes | yes | no |
| Trigger a forced (Priority) announcement | yes, by default | only if an administrator has granted it to that person | never |
| Schedule announcements, upload/activate audio, approve TTS, edit website content, manage users and random rules | yes | no | no |
| Pause or resume random announcements | yes | yes | no |
| Saved destination presets, pronunciation dictionary, clip expiry dates, quiet dates and event days | yes | no (they can use presets) | no |
| Download the activity log as a spreadsheet file (CSV) | yes | yes | no |
| Start or stop the emergency output | yes, by default (it needs the forced-announcement permission) | only with the forced-announcement permission | never |
| Choose the emergency clip and switch the emergency output on or off | yes | no | no |

Sign-in is required for everything. Every trigger, refusal and change is written to the Activity log with the person's name.

## Destinations
Every announcement has one destination:
| Label in the app | Meaning |
|---|---|
| PA only | Only the venue (PA) output. Not for online listeners |
| Web radio only | Only the online stream. Not the PA |
| PA + web radio | Both |

Choose the destination before sending; there is no "undo" once it has played. Use "PA only" for messages meant only for people at the venue (for example, which stage a competition is on). Which messages go where is a decision for the station owners (plan section 12, decision 2); this guide does not make it.

How the PA output differs from the web output depends on the Liquidsoap setup in `docs/LIQUIDSOAP.md` (a separate `/pa` mount). That setup has been tested on standalone Liquidsoap only, not on AzuraCast.

## Normal and forced (Priority) announcements
**Normal.** Waits its turn in the queue. On a real backend the programme audio is lowered (ducked) while it plays and then resumes. In the routing design (`docs/LIQUIDSOAP.md`, order: forced > normal > live RJ > scheduled > fallback) a normal announcement ranks above a live RJ too, so it can play over a live RJ's audio. Tell RJs this, and confirm what actually happens on the real station during rehearsal.

**Forced (Priority).** Cuts in immediately on the chosen outputs, replacing music and any live RJ until it ends (this is the wording of the confirmation window in the app). It is for event-critical messages only.
- Who may force: administrators by default. An operator can force only after an administrator has granted that person the permission on the **Users** page. An RJ can never be granted it. Removing the grant takes effect on that person's next request.
- The app asks "Send priority announcement?" and needs an explicit "Yes, send priority". The server also requires that confirmation.
- A forced entry made on the Schedule page is checked again, against its creator's grant at the moment it comes due; if the grant was removed it is skipped and logged as denied.
- Every forced send and every refusal appears in the Activity log with the person's name.

Wording to be aware of: the small text under the Priority buttons says Priority "does not interrupt a live broadcast" and only reorders this app's queue. That describes SIMULATED mode. With a real backend the confirmation window is the accurate description (forced cuts in). This mismatch is listed in HANDOFF as an open item.

**Rule of thumb:** use Normal unless people could be harmed or the event cannot proceed without the message being heard now. Agree in advance, in writing, who may force (plan section 12, decision 7).

## Random announcements and the pause switch
Off by default. An administrator sets time zone (default Asia/Kolkata), allowed hours, minimum gap, whether they may play during a live RJ, which categories are enabled (each with one destination, default Web radio only) and which clips are ticked. Random announcements are always Normal, never forced, and only fire when the queue is empty. Details: `docs/RANDOM_ANNOUNCEMENTS.md`.

**Pause switch.** On the Random page an operator or administrator can pause and resume them. Use it whenever something important is happening on air or at the venue (a speech, a safety message, a live show where nothing should interrupt). Resuming starts a fresh countdown, so nothing fires the moment you resume. Check the page shows "paused" before an event segment starts.

Enable the feature only after a dry run on the real station (HANDOFF).

## What "completed" and SIMULATED mean
- **SIMULATED** (violet badge on the queue row and header banner "ANNOUNCEMENTS SIMULATED"): nothing was sent to any radio engine and **nothing was broadcast**. Priority only reorders the queue and destinations are just labels. This is the default, and it is also what you see if the Liquidsoap URL or token is missing.
- **completed** (live backend): Liquidsoap reported that it finished the request. It does **not** prove anyone heard it: it cannot know whether the PA was powered, the receiver was playing or a listener had volume up. Keep a person listening on the real stream and in the venue.
- **completed** (simulated): only the app's own bookkeeping finished. No audio was played.
- Other end states: **failed** (could not be sent, or control was lost; the message says if it "may or may not have played"), **cancelled**, and **Expired** (waited more than 5 minutes because nothing was running, so it was dropped rather than played late). A scheduled entry more than 5 minutes late is logged **missed** and not played.
- Header banners: green "ANNOUNCEMENTS LIVE (LIQUIDSOAP)" = the control service answered; red "LIQUIDSOAP UNREACHABLE" = new items will fail; red "QUEUE WORKER NOT RUNNING" = nothing will advance.

## Daily use
1. Check the header: not SIMULATED (on event day), not red.
2. Announcements page: pick the clip, destination, priority; send. Trigger limit: 10 per minute per person.
3. Watch the queue: pending, playing, completed. Cancel a pending item if it was a mistake (a playing item cannot be recalled).
4. Text-to-speech: preview first; only an administrator approves a TTS clip into the library. The default demo engine makes a tone, not speech; Piper must be installed separately (README, "Text-to-speech"). With Piper, listen to every preview before approving: the system cannot judge whether the words are right.
5. Uploaded audio starts as a draft; an administrator activates it.
6. Stream silent or down, or the venue PA lost the stream? That is not visible in this console. The technical team can run the stream monitor and the venue watchdog and take backups (`docs/DEPLOY.md`, "Operations scripts" and "Backup and restore scripts"). There is also a database and backup check (`npm run db-backup-check`, same section). Who receives their alerts is still to be named (see "Decisions adopted by delegation" below).

## Programme schedule
**Decision (recorded in session 19; confirmed by the owner in session 26, by answer in the session chat, not signed or dated by a named person):** the Control Room **Content > Shows > "Broadcast times"** field is the **one programme schedule for the public website**. The AzuraCast playlist schedules are **not** read from it, and it does not change what AzuraCast plays. The AzuraCast playlist schedules are set **by hand to match**. There is no automatic link in either direction, so the two can drift apart if nobody keeps them in step.

Not to be confused with the Control Room **Schedule** page, which schedules *announcements* at a time; it is not the programme timetable.

**Who:** an administrator edits the website schedule; whoever manages the AzuraCast station edits the playlists. Name one person responsible for keeping them equal.

**When you change a show time:**
1. Content > Shows > edit the show > change "Broadcast times" (the field hint is "Mon-Fri 08:00-09:00; Sat 21:00-23:00 (station time)"). Save.
2. In AzuraCast, open the matching playlist and change its schedule to the same days and times, in the same time zone as the station.
3. Check the station time zone in AzuraCast is the one the website text means by "station time".
4. After the website cache period (see the website README; default is about a minute) reload the public Schedule page and compare it with the AzuraCast playlist.
5. Note the change (who, when, old, new) in the handover log.

**Weekly check, and the day before an event:** read the public schedule next to AzuraCast's playlist schedules, line by line. Any difference is a defect: fix AzuraCast to match the website, unless the website is wrong.

**Why this choice:** the plan (section 6.1) says to avoid two schedules that drift and to use either the station API or one authoritative source. This chooses one authoritative source for what the *website shows*; AzuraCast still has to be kept equal by hand. A later alternative is reading AzuraCast's schedule through its API; that was not built or evaluated. The decision is open until the owner confirms it.

## Library tools (session 35)
Details and the API are in `docs/LIBRARY_TOOLS.md`. In short, for the person using the screens:
- **Search and filter the audio library.** Type part of a title or description in the search box (capital letters do not matter; `%` and `_` are ordinary characters), and narrow by category and status. Archived clips are hidden unless you ask for them. Search text over 100 characters is refused.
- **Expiry date.** A clip can have a last day on which it may play (the day counts, in the station time zone, default Asia/Kolkata). After that day it stays in the library, marked expired, but: a manual send is refused and written to the activity log as denied; a schedule entry planned after the last day is refused when you create it, and one that falls due after the clip expired is skipped and logged; random announcements never choose it. To use it again, an administrator clears or changes the date. Use it for notices with a deadline (for example "fee last date").
- **Destination presets.** An administrator saves a destination under a name (for example "Hostel speakers = PA only"). When sending or scheduling, an operator picks the preset instead of the destination. A preset holds **only** the destination: priority and forcing are never part of it, so forced announcements keep their own permission and confirmation. If a preset was changed after you opened the page, the app refuses and tells you to reload, so nothing goes somewhere unexpected.
- **Pronunciation dictionary (text-to-speech).** An administrator lists words and how they should be spoken (for example "Dr." as "doctor"; Hindi words work). It applies to whole words only, one pass, before the voice is made. On the Text-to-speech page "Show spoken text" shows what will be read without making audio, and a switch turns the dictionary off for one preview. Whether a replacement sounds right must be judged by listening; nobody has listened to the Hindi entries yet.
- **Activity log as CSV.** On the Activity log page "Download CSV" saves what the current filters show (newest 20,000 rows at most, six downloads a minute). The file opens correctly in a spreadsheet program with Hindi text; text that would be read as a formula is stored as plain text. Whether it opens well in the spreadsheet program the station uses has not been checked.
- **Quiet dates and event days (random announcements page).** A **quiet date** means nothing random plays all day (for example an exam day or a silence observance). An **event day** means only the clips you list for that date may be chosen, and they must still be ticked for random play, in an enabled category and not expired. **If none of them qualifies, nothing plays; it does not fall back to other clips.** A date that is both is quiet. Dates cannot be in the past.

## Emergency output (session 37)
A separate path that plays ONE pre-recorded emergency clip on the PA only, over everything else. It is **off until an administrator switches it on**, and it is a convenience, not a certified alarm: it must not be the only way the venue can warn people. Full description: `docs/EMERGENCY_OUTPUT.md`.
- **Setting up (administrator, once):** upload the clip and leave it unticked for random play; the technical team sets the second token and the Liquidsoap file (`docs/DEPLOY.md`); open **Emergency output**, choose the clip and press Switch on. Then rehearse on the real PA with nobody in the venue.
- **Using it:** open **Emergency output**, press "Start emergency broadcast", type the word EMERGENCY and confirm. The clip plays once and the PA goes back by itself; "Stop" ends it early. Only one can run at a time.
- **Who:** only a person with the forced-announcement permission (administrators by default; an operator only if an administrator granted it). Starting, stopping, refusals and the end of the broadcast are written to the activity log under the person's name.
- **What the page can tell you:** SIMULATED means nothing was broadcast. If it says contact with Liquidsoap is lost, the clip may or may not still be playing: check the PA itself. If a stop is not confirmed, treat it as still playing.
- It does not use the announcement queue, schedule or random engine, and the web stream never carries it.

## Decisions adopted by delegation (session 26; recorded in session 27)
The owner said in chat: "you confirm the defaults, whichever is best for my setup". These are Claude's recommendations ADOPTED BY DELEGATION, not signed off by a named person. Names and addresses are still to be supplied by the owner.
- **Announcements over a live RJ:** a normal announcement is allowed only when an operator triggers it, with ducking. Random announcements never play over a live RJ. A forced announcement always plays.
- **Who may force:** for now one administrator, placeholder name "Dummy Admin" (owner, session 28). Real logins are to be created once the project is approved. No account was created for the placeholder.
- **Destination default:** PA only; the web stream is chosen deliberately. A forced announcement goes to both.
- **Emergency fallback stream:** yes, on a free host, as a last resort.
- **Accounts:** owned by the college. For now one account maintainer, placeholder "Dummy Maintainer" (owner, session 28); a single person is a single point of failure, so add a second before real use.
- **Monitors:** the stream monitor runs off the main VPS, the watchdog on the venue PC; alerts go to a shared channel or email list (address to be supplied).
- **Targets:** availability a few hours of downtime a month outside the festival, recovery in about 5 minutes during it. Audience: design ceiling 15,000 through a CDN with HLS, budget for 1,500 to 3,000 concurrent listeners.
- **Monitoring:** database and backup check = script (`db-backup-check`); server metrics = no script (hosting provider or an external uptime monitor); CDN spend = the CDN's own alert and cap, no script.
- **CDN:** Bunny CDN is RECOMMENDED, NOT CHOSEN, NOT TRIED. Before choosing, the owner or maintainers verify with the vendor the current price per GB in Asia/India, the caching rules for HLS audio segments, a spending alert or cap, and that the college can own the account and pay.
- Emergency output to the PA: built in session 37 as a separate path, OFF by default (see docs/EMERGENCY_OUTPUT.md). The earlier decision "no separate emergency output" is superseded by the task 7 request; the owners should confirm they want it switched on. Quiet dates and event days for random announcements were built in session 35 (the earlier decision "no event-day calendar" is superseded as well) for random announcements, programme schedule source as in "Programme schedule".

## NOT VERIFIED (session 37, task 8 additions)
- The library tools and the emergency output were exercised by automated tests and the API only; no operator used the pages, and since session 38 the Emergency page (only) is clicked through by `npm run test:emergency:browser` in Chromium against the simulated backend (28 checks). The library pages were not clicked through in a browser by a test.
- The presets, dictionary entries (especially Hindi), expiry behaviour and the spreadsheet download have not been checked with the people who will use them or in the station's spreadsheet program.
- The emergency output has never been tried on a real PA, in a real AzuraCast or with real people; whether it is appropriate for the venue is for the owners.

## NOT VERIFIED
- The stream monitor, venue watchdog and backup scripts were tested only on a local Icecast, SQLite and PostgreSQL, never on the real station, a real venue receiver or a real server.
- Nothing in this guide was exercised on AzuraCast 0.23.7, a real Liquidsoap-in-AzuraCast install, a real PA, or with real operators.
- Normal-announcement behaviour during a live RJ (the design lets it play over the RJ), ducking depth and forced replacement are measured only on standalone Liquidsoap 2.4.5 (`docs/LIQUIDSOAP.md`).
- Which messages go to which destination, and who may force, are decisions for the owners, not settled here.
- The website cache delay and the AzuraCast playlist schedule screens were not checked against a running site.
- The schedule-source decision was confirmed in session 26 as written above. Reading the schedule from the AzuraCast API was not chosen and does not exist.
- The decisions above were adopted by delegation to Claude's recommendation; none was signed by a named person, none was tested with real operators, and the first four (live-RJ rules, forcing, destination default, ducking) are only as verified as `docs/LIQUIDSOAP.md` says. The CDN was never contacted.
- `db-backup-check` was run only on local SQLite and PostgreSQL 16 (see `docs/DEPLOY.md`).
- Piper: the default Hindi voice is **pratham** (owner, session 28; no pronunciation problems reported so far). No recogniser transcript check exists, and voice quality with many names and English words has not been systematically tested.

NOT VERIFIED


## Part 15 third attempt: Quick announcement and the quieter music
- **Quick announcement** (Announcements page, top panel): type what should be said, choose PA ONLY, WEB ONLY or BOTH, press "Make announcement". One step: text to speech, saved as a clip valid today only, queued. Operators and administrators only; RJs see a read-only note. The text must be 3 to 500 characters; at most 6 sends per minute per person.
- **Music while it plays:** with the live engine the music is lowered to 5 percent on the chosen outputs only, starting about 1 second BEFORE the voice, and rises back over about 2 seconds after it. Priority (forced) announcements replace the music completely instead. Website listeners hear everything a few seconds after the PA.
- **Demo voice:** until Piper is installed the "voice" is a short tone, not words. The panel says so and the activity log line says "demo tone, NOT speech".
- **Priority wording:** inside the Quick panel the note under the button is the correct one. The older line under the Priority buttons on the other announcement panel ("does not interrupt a live broadcast") describes SIMULATED mode only (see the note near the top of this guide).
- **Banner table:** the table of header banners above still mentions a SIMULATED chip and the banner "ANNOUNCEMENTS SIMULATED". Checked in `src/components/Header.tsx` in this session: the header now shows only the green "ANNOUNCEMENTS LIVE (LIQUIDSOAP)" chip and the red unreachable chip; there is NO simulated chip any more. When the backend is simulated the header shows neither, and the pages say "Not connected to the broadcast system: nothing is broadcast" (for example in the Quick announcement panel). The table above was not rewritten.
- Every quick announcement appears in the Activity log as `quick_announcement` with who sent it, the text and the destination.

NOT VERIFIED

## Go live (speak through a microphone with BUTT or Mixxx) and the emergency page without AzuraCast (Part 15, sixth pass)

- Sidebar > **Go live** (`/live`, anyone who can see the station, read-only). It shows whether someone is live (from the station poll) and the connection details to type into BUTT or Mixxx, with short steps for both. The password is never shown or stored here: it belongs to the streamer account you create in AzuraCast (Station > Streamers / DJs).
- The microphone audio goes from BUTT or Mixxx directly to AzuraCast's streamer port. It does NOT pass through the Control Room, and the Control Room has no microphone button (a microphone in the browser would need a separate audio bridge; not built).
- Optional settings in `cr/.env.local` (none is secret): `LIVE_SOURCE_HOST` (default: the host of `AZURACAST_BASE_URL`), `LIVE_SOURCE_PORT` (1 to 65535), `LIVE_SOURCE_MOUNT` (starts with `/`). A missing or malformed value is not shown and the page says to copy it from AzuraCast; no number is guessed.
- While someone is live, announcements still work through the engine's order (forced > normal announcement, which lowers the base, > live RJ > scheduled > fallback). Not tried with a real microphone.
- The "AzuraCast is not connected" layer no longer covers `/emergency` (owner decision), so the emergency PA path can be used while AzuraCast is down. Every other screen is still covered.

NOT VERIFIED

## Desk microphone button (replaces the earlier statement that the Control Room has no microphone button)

The Control Room now has one: **Go live > Speak from this device**. BUTT and Mixxx still work.

1. Wear headphones, press **Start microphone**, then **Start, ON AIR**, and allow the microphone if the browser asks. Your voice goes live at once and replaces the AutoDJ.
2. Press **Stop microphone** when you finish. If the page is closed or the connection is lost, it switches off after about 10 seconds.
3. Administrators can always use it. An RJ can use it only after an operator or administrator ticks their name under **Go live > Who may use the microphone**. Operators cannot use it themselves. One person at a time. Operators and administrators can switch off someone else's microphone; removing an RJ's tick does so at once.
5. It uses the microphone of the device you are on: a phone's microphone on a phone, the studio microphone on the studio computer. Phones need the https address. Keep the screen on and this page open.
4. Start, stop and every automatic end are written to the Activity log. The audio itself is not logged.

Here the audio goes from your browser through the Control Room to the streamer port. Setup: README, "Desk microphone". Tried only with a fake microphone and a local Icecast server, never with a real microphone or AzuraCast.

NOT VERIFIED
