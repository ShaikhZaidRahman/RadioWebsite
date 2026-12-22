# RJ guide: going live from BUTT or Mixxx

For radio jockeys. Written from the plan (section 6.2) and general knowledge of the two programs. **None of the settings below were tried against AzuraCast 0.23.7 or any real station.** Exact field names and numbers must be read from your station's own page (below) and confirmed in the rehearsal.

## How it works
1. You get your own username and password for the station's live DJ input. One person, one login; never share it.
2. You open BUTT or Mixxx on a laptop and connect to the station's live DJ input.
3. While you are connected, your audio takes the place of scheduled music (design: live RJ ranks above the scheduled playlist and the fallback).
4. When you disconnect, the station goes back to scheduled content or the fallback playlist.
5. Announcements from the Control Room rank above you: a normal one lowers your audio while it plays, a forced one replaces you until it ends. Do not talk over a forced announcement; wait for it to finish.

## What you need from the station admin (never from chat or email in plain text)
Read these from the station's "Streamers/DJs" page in AzuraCast and the station's public/broadcasting details:
- Server address (host name of the radio server)
- **Live DJ port.** In AzuraCast this is a different port from the listener stream. It has usually been the station's streaming port plus 5 (for example 8005 when the stream is 8000). **Confirm on your station**; do not assume.
- Your streamer username and password
- Mount point: usually leave empty or "/" for AzuraCast's DJ input (confirm)
- Required format and bitrate if the station sets one (MP3 128 kbps is a common choice; confirm what the station accepts)

## BUTT (Broadcast Using This Tool) settings
Settings > Main > Server > Add:
| BUTT field | Value |
|---|---|
| Type | Icecast |
| Address | the server address |
| Port | the live DJ port (not the listener port) |
| Password | your streamer password |
| Icecast mountpoint | as given by the admin (often `/`) |
| Icecast user | your streamer username |
Settings > Audio: pick your microphone or mixer as the input device; Audio codec MP3 (or as told), bitrate as told, sample rate 44100 Hz, stereo (mono is fine for speech if the admin agrees).
Then press the play (connect) button. A running timer means BUTT is connected to the server, **not** that listeners hear you: check the live status below.

## Mixxx settings
Preferences > Live Broadcasting > Create a connection:
| Mixxx field | Value |
|---|---|
| Type | Icecast 2 |
| Host | the server address |
| Port | the live DJ port |
| Mount | as given by the admin (often `/`) |
| Login | your streamer username |
| Password | your streamer password |
| Encoding | MP3, bitrate as told |
Enable broadcasting from Options > Enable Live Broadcasting.

## Before you go live
- Wear headphones. Monitor yourself from your own mixer or software, **not** from the delayed stream or the PA. Listening to the delayed output while you talk is confusing and causes echo.
- Expect the online stream to lag your voice by several seconds (the plan assumes roughly 5 to 15 s; the real figure depends on the setup and has not been measured here). The venue PA is also delayed unless an on-site microphone feeds the PA directly (see VENUE_PA.md).
- Test your levels in the software. Avoid clipping (red). Keep the same level as the music.
- Tell the operator you are about to go live. Ask whether random announcements should be paused (Operator guide).

## Going live and going off
1. Start BUTT or Mixxx and connect. 
2. Check on a phone, using the **public website stream**, that you hear yourself after the delay. Ask the operator to check the Control Room dashboard, which shows live-DJ status when AzuraCast is connected.
3. Speak. Watch for a forced announcement; do not talk over it.
4. When finished, say goodbye, then disconnect in the software (stop button). Wait and confirm the station returns to music. If you only close the laptop or lose the network, the server may keep your connection open for some time before it notices; **how long it takes was not tested**. Tell the operator.

## If something goes wrong
- *Cannot connect / wrong password:* check username (not the admin's), port (DJ port), mountpoint. Ask the admin to check that your streamer account is active in AzuraCast and to look at the station's Liquidsoap log.
- *Connected but nobody hears you:* check the source is not muted, the right input device, and that the station is not in a forced announcement.
- *Dropped mid-show:* reconnect. Until you do, the station plays scheduled music or the fallback playlist, so there should be no silence if the fallback playlist exists (plan section 2.2).
- *Echo or feedback:* nobody should listen to the delayed stream near your microphone.
- *Lost your password:* ask an administrator for a new one. Credentials are changed in AzuraCast, never reused from another account.

## For administrators: per-RJ credentials
- Create one AzuraCast streamer per RJ (Station > Streamers/DJs). Use a unique strong password each.
- Deactivate a streamer when the RJ leaves; do not just forget about it (HANDOVER.md).
- Keep the list of who holds which streamer in the college's records, not in a personal file.
- Where AzuraCast offers settings for how a lingering connection is dropped, review them on the real station; not reviewed here.

## NOT VERIFIED
- Every port, field name, mountpoint rule and format above is from general knowledge and the plan, not from running BUTT or Mixxx against AzuraCast 0.23.7.
- The live DJ port number, username format and mountpoint must be confirmed on the real station.
- Latency, disconnect time, and how a live RJ interacts with normal announcements on the real station are untested.
- The live-status display in the Control Room was only tested against mocks.
