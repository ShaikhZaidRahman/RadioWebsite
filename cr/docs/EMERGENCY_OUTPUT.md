# Emergency output to the PA (session 37, task 7)

A separate path that plays ONE pre-chosen emergency clip on the PA, over everything else, and never on the web stream. It is **off by default** and has no effect until an administrator switches it on and the engine side is configured. It is a convenience for a message the station has recorded in advance (for example "please leave the hall by the marked exits"). It is not a certified alarm or public-address emergency system and must not be the only way a venue warns people.

## What is separate
| Part | Normal announcements | Emergency output |
|---|---|---|
| Control Room route | `/api/queue`, `/api/schedule` | `/api/emergency`, `/api/emergency/start`, `/api/emergency/stop` |
| Goes through the queue, worker, schedule | yes | **no** |
| Liquidsoap routes | `/announce`, `/status` | `/emergency/start`, `/emergency/stop`, `/emergency/status` |
| Liquidsoap token | `CR_CONTROL_TOKEN` (`x-cr-token`) | `CR_EMERGENCY_TOKEN` (`x-cr-emergency-token`), must differ |
| Liquidsoap queue | `cr_normal_*`, `cr_forced_*` | `cr_emergency` |
| Destination | PA, web or both | PA only |

## Safeguards (all checked by `npm run test:emergency`)
1. **Off by default.** Migration 011 creates `emergency_settings` with `enabled = 0` and no clip. Liquidsoap answers 503 until `CR_EMERGENCY_ENABLED=1` and a valid `CR_EMERGENCY_TOKEN` are set.
2. **Configuration is administrator only** (`emergency:configure`): choose the clip (active, not ticked for random) and switch on. Configuration never starts a broadcast, and cannot be changed while one is active.
3. **Starting needs the forced-announcement permission** (eligible role AND the per-user grant `can_force`), exactly as for a forced announcement. Stopping needs the same permission. The forced-announcement rules themselves were not changed.
4. **Typed confirmation.** The start request must carry `{"confirm":"EMERGENCY"}` (exact, upper case). The page asks the person to type it. A boolean is not accepted. Stop needs `{"confirmed":true}`.
5. **Audit.** Every start, stop, refusal (missing permission, missing phrase, switched off, already active, malformed request), configuration change, and end of an event is written to the activity log (actions `emergency_start`, `emergency_stop`, `emergency_end`, `emergency_config`), with who, and which permission was held.
6. **One active event.** Starting is one SQL statement that only inserts when no event is active; four simultaneous starts create one event (tested).
7. **The emergency clip is never chosen by random announcements** (excluded in the candidate query and refused in the tick route).
8. **No false claims.** If Liquidsoap cannot be reached a stop is reported as NOT confirmed and the event stays active; "unreachable" is never shown as "idle". After a grace period of 15 s without contact the event is closed as `lost` ("may or may not still be playing").
9. **No rate limit on start, on purpose:** someone who mistypes the phrase must not be locked out for a minute in an emergency. The controls are the permission, the phrase, the single-active rule and the audit trail.

## Setting it up
1. In the audio library upload the emergency clip (a recorded message; the Hindi and English wording is for the owners). Do not tick it for random play.
2. Choose two different random tokens of at least 16 characters (`openssl rand -hex 24`): the existing control token and a new emergency token.
3. Liquidsoap: include `cr-emergency.liq` after `cr-routing.liq`, wrap the PA source with `cr_emergency_wrap(...)`, set `CR_EMERGENCY_ENABLED=1` and `CR_EMERGENCY_TOKEN=<emergency token>`. Restart Liquidsoap.
4. Control Room: set `LIQUIDSOAP_EMERGENCY_TOKEN=<same emergency token>` (production start refuses a token that is shorter than 16 characters or equals the control token). Restart.
5. Sign in as an administrator, open **Emergency output**, choose the clip and press **Switch on**.
6. **Rehearse with the real PA, with nobody in the venue**, and write down the result. Never tried on real equipment (see below).

## Behaviour to know
- The clip plays once, then the PA returns by itself. To repeat it press start again. **Stop** ends it early.
- It replaces what is on the PA at that moment (programme, live DJ, a normal or forced announcement). A forced announcement that was playing underneath continues from where the program is and is heard again after the emergency clip ends (tested).
- The emergency clip ignores the expiry date (it is a standing clip). Archiving it makes start refuse with a clear reason.
- In simulated mode (no Liquidsoap) the button records and audits an event, ends it after the clip's length and **broadcasts nothing**; the page says SIMULATED.
- The page polls every 3 s. A completed or lost event is recorded by whoever next reads the status; the audit line is written once.

## Tests
`npm run test:emergency` and `npm run test:emergency:pg` (93 checks each). Part A: HTTP rules against a real server (permissions, phrase, audit lines, race, random exclusion, startup checks). Part B: real Liquidsoap 2.4.5 and Icecast with distinct tones, measured with a Goertzel filter on the recorded mounts: clip on the PA only, replaces a forced announcement, web never carries it, PA returns, stop, switched-off engine, token separation, engine lost. `scripts/session37-tools/mutate-emergency.sh` switches six safeguards off one at a time (see HANDOFF for its result).

## NOT VERIFIED
Real PA hardware, real amplifier levels and speech intelligibility, a real AzuraCast (the script is only in the test harness), whether a venue's rules or local law require a certified system, the Hindi/English wording, and who the owners want to hold the permission. The tone tests prove routing, not loudness or audibility. A Chromium click-through of the page (typed word, wrong words, start, stop, events, activity log) ran in session 38 against the SIMULATED backend only (`npm run test:emergency:browser`, 28 checks); it was never run against Liquidsoap, and no human used the page.

NOT VERIFIED
