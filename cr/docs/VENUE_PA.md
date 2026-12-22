# Venue PA setup

For whoever builds the festival sound path. Based on plan sections 7 and 9. **Nothing here has been tried on a real PA, at the venue, or with the real stream.** Equipment names are examples; the college or its sound vendor decides.

## The idea
A dedicated receiver PC plays the station's direct stream and feeds the venue mixer. The mixer feeds the amplifiers and speaker zones. A local backup player can take over without the internet. The online website uses a different delivery path (HLS and a CDN); the venue receiver uses the direct stream. When the Liquidsoap `/pa` mount from `docs/LIQUIDSOAP.md` is used, the PA receiver listens to `/pa` (which can carry venue-only announcements) and that mount should be password protected and not public.

## Signal chain
Station stream (wired internet) > receiver PC (VLC or Mopidy) > audio interface or line output > mixer channel > amplifiers or powered speakers > speaker zones.
Backup: local backup player > a second mixer channel (or a switch) > the same chain.
On-site RJ: microphone > mixer directly (see "On-site RJ").

## Equipment checklist
- Dedicated PC or mini PC (not used for anything else), set not to sleep, no automatic updates or pop-ups during the event.
- Wired network connection with a tested path to the stream server.
- Mobile hotspot with data, tested, as network backup.
- USB audio interface or reliable line output, correct cables, spare cables and adapters.
- UPS for the receiver, the network switch/router and the audio interface. Check how long it runs the actual load.
- Local backup player: a second laptop or phone with permission-cleared music files on local storage, ready to play, volume checked. Optionally `scripts/ops/backup-player.mjs` on the receiver PC (tested with a fake sound output only) or a local AzuraCast instance (not built or tested here).
- Headphones for monitoring at the mixer.
- A phone (or second device) on the real public stream, with someone responsible for listening.
- Written changeover steps and a cable/network diagram on paper at the desk.

## Cable and network diagram (print this; NOT tried on real equipment)
Names of boxes are examples. Replace them with the real equipment and keep the paper copy at the desk. The dashed line is the optional network backup. The emergency path is a **second input at the same point as the stream**: it is inside Liquidsoap on the server, so on the venue side it arrives on the same `/pa` stream and needs no extra cable.
```mermaid
flowchart LR
  subgraph Internet
    ST["Station stream /pa (wired internet)"]
    CR["Control Room (announcements, emergency clip)"]
  end
  subgraph Venue
    SW["Network switch / router (on UPS)"]
    HS["Mobile hotspot (backup network)"]
    RX["Receiver PC (on UPS)<br/>venue-watchdog + player"]
    BK["Local backup player<br/>(second laptop or backup-player.mjs)"]
    AI["USB audio interface / line out"]
    MX["Mixer<br/>ch1 receiver, ch2 backup, ch3 RJ mic, headphone out"]
    AMP["Amplifiers / powered speakers"]
    SPK["Speaker zones"]
    RJ["On-site RJ microphone"]
    HP["Headphone monitor"]
    PH["Phone on the PUBLIC stream (named listener)"]
  end
  CR --> ST
  ST --> SW --> RX --> AI --> MX
  ST -.-> HS -.-> RX
  BK --> MX
  RJ --> MX
  MX --> AMP --> SPK
  MX --> HP
  ST --> PH
```
Label every cable at both ends, write the mixer channel for each source next to the box, and put the names and phone numbers of the person who decides the changeover, the sound vendor and the venue contact on the same sheet.

## Emergency output on the PA (session 37; off by default; NOT tried on real equipment)
The Control Room can play one pre-recorded emergency clip on the PA only, replacing whatever is on the `/pa` stream at that moment (see `docs/EMERGENCY_OUTPUT.md`). At the venue this means:
- It comes through the **receiver PC channel** like everything else on `/pa`. If the receiver is down, the stream is lost or the mixer channel is turned down, the clip is **not heard**. It does not help while the backup player is on the air (the backup player plays local files and ignores the Control Room). So it is not an alarm system.
- Keep the receiver channel up and check that a normal PA-only announcement is heard (rehearsal checklist). Then, with nobody in the venue and the owners' agreement, rehearse the emergency clip once and note the level and the delay (the stream delay applies to it too).
- Agree and write down who may press it (the forced-announcement permission) and what the venue's own emergency procedure is; this feature does not replace it, and the venue or local rules may require a certified system.

## Watchdog and backup player on the receiver PC
The receiver PC can run `venue-watchdog` (restarts the player, detects a hung player, detects silence on the stream, and starts the local backup player after `--backup-after` seconds of downtime, then returns to the stream after `--return-after` seconds of healthy stream). Options and the backup player are described in `docs/DEPLOY.md` ("Venue watchdog", "Watchdog options added in session 31", "Local backup player"). The automatic switch changes what the receiver PC plays; it does not switch mixer channels. If the backup player runs on a second device (a laptop on mixer channel 2) the changeover is still manual, as in the procedure below. The automatic changeover has been tested only against local Icecast with a fake sound output.

## Receiver PC with VLC or Mopidy
- **VLC:** open the stream URL (the venue URL given by the station admin, for example the `/pa` mount with its password) as a network stream; set it to restart/reconnect if the stream drops. Turn off screen savers and sleep. Test volume at 100% in the player and control level at the mixer.
- **Mopidy:** needs its stream-playing extension and setup; choose it only if someone on the team already runs it. Behaviour on drop and reconnect must be tested before relying on it.
- Whichever you use: run a one-hour soak test, unplug the network cable and watch whether it recovers on its own and how long that takes. Not done here.

## Network
- Wired, dedicated if possible. Do not depend on shared college Wi-Fi.
- Hotspot is the backup, ready and connected-check done; know who switches to it and how.
- Decide in advance what counts as "stream down" (for example 30 seconds of silence) so the changeover is a decision, not an argument.

## Latency
Expect the stream to arrive several seconds after the live source. The plan estimates 5 to 15 s; the real number depends on protocol and settings and was not measured. Do not use the delayed PA as the RJ's reference. Measure it at rehearsal: clap or speak into the live input and time the PA.

## On-site RJ
If the RJ is at the venue, feed the RJ microphone directly into the mixer for the PA, and also send it to the stream for online listeners. This keeps the PA independent of the internet. Plan the routing so that the PA does not play the delayed stream *and* the live microphone at the same time (echo or double voice): while the RJ is live, mute the receiver channel on the mixer, or play only the RJ and the local music. Prevent feedback: speakers and microphones positioned apart, and monitoring in headphones only. Decide who operates the mixer at each handover (plan section 12, decisions 3 and 4).

## Headphone monitoring
At the mixer: a headphone feed of the PA mix. The RJ uses their own headphones for their own mic (RJ_GUIDE.md).

## Changeover procedure (write it as steps, rehearse it)
1. Notice: silence or wrong audio on the PA, or the phone on the real stream disagrees.
2. Tell the operator in the Control Room team.
3. At the mixer, bring up the backup channel and lower the receiver channel.
4. Start the local backup player.
5. Fix the receiver: check network, player, volume; try the hotspot.
6. When the receiver is back and stable for a few minutes, bring it up and lower the backup in a planned gap, not mid-announcement.
7. Note the time and cause for the handover log.
Name the people for each step and the one who decides. Make sure Control Room announcements for "PA only" also reach the PA path you have switched to; a local backup player will **not** play announcements sent from the Control Room.

## Rehearsal checklist (at the actual venue, at least three days before the festival, per the plan)
- [ ] Receiver PC plays the real station stream through the real mixer and speakers in every zone.
- [ ] Levels set; no clipping; volume similar for music, RJ and announcements.
- [ ] Wired network works; pull the cable, check recovery; switch to the hotspot and check.
- [ ] Power cut test on the UPS (a short, planned one); note run time.
- [ ] Local backup player starts and plays; changeover timed by the team.
- [ ] On-site RJ microphone into the PA directly: no feedback, no echo; mute/unmute procedure practised.
- [ ] Measured latency written down.
- [ ] A Control Room normal PA-only announcement is heard in the venue; a forced one is practised only if agreed.
- [ ] A phone on the public stream is monitored by a named person.
- [ ] Everyone knows who decides, who talks, and where the written procedure is.
- [ ] Contacts list (venue, sound vendor, college admin, maintainers) is on paper.
- [ ] Music licensing questions are answered in writing (LICENSING_CHECKLIST.md).

## NOT VERIFIED
- No part of the chain was run on real equipment or at a venue.
- VLC and Mopidy reconnect behaviour, UPS run time, hotspot capacity and latency are unmeasured.
- The `/pa` mount, its password protection and the receiver URL were checked on standalone Liquidsoap and Icecast 2.4.4 only; AzuraCast bundles a different Icecast (icecast-kh) and was not run.
- The local backup player script (`scripts/ops/backup-player.mjs`) exists and was tested with a fake sound output only; a local AzuraCast instance is not built. The Mermaid diagram above is a template, not a record of any real cabling.

NOT VERIFIED
