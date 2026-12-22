# Handover and continuity

Plan section 9: the station must keep working after the original student developer leaves. **None of the procedures below was run on a real AzuraCast station or a real server.** Commands for the Control Room come from `docs/DEPLOY.md`; AzuraCast menu names are from memory and `docs/LIQUIDSOAP.md` and must be checked on the real install.

## 1. College-owned accounts
- [ ] Domain, VPS or hosting, CDN, database, monitoring and backup storage are registered to college-controlled email addresses (role addresses, not one person's inbox).
- [ ] Billing is paid by the college or an approved club account, with budget alerts and, where offered, a spending cap (especially the CDN).
- [ ] The password manager and recovery codes are held by the college, not by one student.
- [ ] Two-factor authentication is on for every provider account, with recovery methods held by at least two people.
- [ ] A register lists every account: service, owner (department), login email, who can recover it, renewal date.
- [ ] Roles: administrators, RJs, announcement operators; forcing is granted per person on the Users page and recorded (Operator guide).

## 2. Maintainers
- [ ] Two or three named maintainers every academic year (plan section 9.1), with phone numbers and a deputy for each.
- [ ] At least one maintainer has: server shell access, AzuraCast administrator login, Control Room administrator login, access to backups.
- [ ] A faculty or staff owner is named as the continuing contact.
- [ ] Who may trigger forced announcements is written down and reviewed each year.

## 3. "Stream has stopped" runbook
Do these in order; stop when fixed; write down time, symptom, cause, fix.
1. **Is it really stopped?** Listen on a phone on the public website stream, and on the direct stream. Check from a different network. Note whether it is silence, wrong audio, or no connection.
2. **Venue only?** If the web stream is fine and the PA is silent, use the changeover in VENUE_PA.md.
3. **Radio server up?** Can you reach the AzuraCast web page? If not, check the VPS in the provider's console; reboot only if you cannot log in. Check disk full and memory.
4. **Station running?** In AzuraCast check the station is running and the broadcasting service shows a status; restart the station's broadcasting from the station page if it is stopped. Read the station's Liquidsoap log for errors.
5. **Custom Liquidsoap section?** If the problem began after editing the custom configuration, empty the `pre_broadcast` box and save (rollback in `docs/LIQUIDSOAP.md`); set `ANNOUNCEMENT_BACKEND=simulated` in the Control Room if announcements are the suspect.
6. **Silence with a live RJ?** Ask the RJ to disconnect; check the station returns to the playlist. Check the fallback playlist has media.
7. **Media problem?** Check the playlists are enabled, scheduled to include now, and that the media files exist.
8. **Website/Control Room?** `curl -s https://<control-room>/api/health` should show `"status":"ok"`; `?require=worker` returns 503 if the worker is not beating. With Docker: `docker compose ps`, then `docker compose logs --tail 100 app worker`. Check the header for red banners.
9. **CDN/HLS?** If only the web player fails and the direct stream works, check the CDN account (limits, spending, status) and the player's fallback to the direct stream.
10. **Still down?** (The Control Room emergency output only plays one recorded clip on the PA; it does not restore the stream, see `docs/EMERGENCY_OUTPUT.md`.) Start the emergency fallback decided by the owners (for example a pre-agreed free stream or local player) and announce it. Escalate to the maintainer list.
After the incident: write what happened and update this runbook.

## 4. Backups
What to back up (plan section 9.2): AzuraCast station config and settings; media and playlists; the Control Room database and its files; website source and deploy config; secrets through a secure process (never in Git).
Control Room commands (from `docs/DEPLOY.md`):
```bash
docker compose exec -T postgres pg_dump -U cr -d cr -Fc > cr-$(date +%F).dump
docker compose run --rm --no-deps -T app tar -C /app/data -czf - . > cr-files-$(date +%F).tgz
```
AzuraCast: use AzuraCast's own backup feature (System Administration > Backups, as I recall it; confirm for 0.23.7) and copy the archive off the server. Keep `.env` separately and securely. Keep backups off the primary server.

### Semester backup and restore checklist
- [ ] Take a fresh backup of everything above; confirm sizes are sensible and the files are stored off the server.
- [ ] On a **separate test machine** restore the Control Room database and files (`DEPLOY.md`, "Backup and restore") and sign in.
- [ ] Restore the AzuraCast backup on the test machine; check stations, playlists and media appear and play.
- [ ] Check the restored Control Room has the users, audio library and activity log.
- [ ] Record date, who did it, how long it took, what failed, and what was fixed.
- [ ] Delete test copies containing secrets or real credentials from the test machine.
A backup that has never been restored is not a proven recovery plan.

## 5. Annual handover checklist
- [ ] New maintainers are named; old ones listed as former.
- [ ] Account register checked: every login email still works, recovery contacts updated.
- [ ] Departing students removed from provider accounts, AzuraCast, Control Room users and the password manager.
- [ ] All credentials the leaving people knew are rotated (next section).
- [ ] New maintainers have done: sign in to each system, read all docs in `cr/docs/`, run one restore test, perform one changeover rehearsal.
- [ ] Licence and permission records reviewed; renewals and expiries checked (LICENSING_CHECKLIST.md).
- [ ] Schedule reviewed: website programme schedule equals the AzuraCast playlists (OPERATOR_GUIDE.md, "Programme schedule").
- [ ] Dependency, OS and AzuraCast update plan agreed. The pinned versions (AzuraCast 0.23.7, Liquidsoap 2.4.5, Node 22.13+, Next 16 / React 19) are deliberate; re-run the tests before changing any.
- [ ] Open items and known problems (HANDOFF.md) handed on.

## 6. Credential rotation
Rotate when someone leaves, after a suspected leak, and on a regular schedule agreed by the owners. Record who, when and why; never paste values in chat or Git.
| Credential | Where | Notes |
|---|---|---|
| Control Room user passwords | `npm run create-admin -- --username NAME --reset-password` (also signs that user out everywhere) | Min 12 characters |
| `SESSION_SECRET` | `.env`, then `docker compose up -d` | Signs everyone out |
| `POSTGRES_PASSWORD` | `.env` **and** inside PostgreSQL | It only takes effect when the volume is first created, so changing the database role's password needs a database step too. Procedure not tested |
| `LIQUIDSOAP_CONTROL_TOKEN` | Control Room `.env` and the literal `cr_token` in AzuraCast's `pre_broadcast` box | Both must match; at least 16 characters |
| `LIQUIDSOAP_EMERGENCY_TOKEN` (only if the emergency output is used) | Control Room `.env` and `CR_EMERGENCY_TOKEN` in Liquidsoap | Both must match; at least 16 characters; must differ from the control token. Restart both, then check the Emergency output page shows no error |
| Website tokens (`WEBSITE_REQUESTS_TOKEN`, `WEBSITE_READ_TOKEN`) | Control Room and the website (`CONTROL_ROOM_API_KEY`, `CONTROL_ROOM_READ_KEY`) | Change both sides together |
| `AZURACAST_API_KEY` | AzuraCast and Control Room `.env` | Revoke the old key |
| RJ streamer passwords | AzuraCast, Streamers page | Deactivate leavers |
| AzuraCast administrator accounts | AzuraCast | Remove leavers |
| Icecast source password and `/pa` mount password | Station Icecast config; the `pa.htpasswd` file; the literal in `pre_broadcast` | Update every place it appears |
| Provider, domain, CDN and backup storage logins and keys | Provider consoles | College-owned accounts only |
After rotating, test: sign in, trigger a test announcement, load the website, check the stream.

## 7. Emergency output (session 37): what to hand over
- **It is OFF by default.** Hand over: whether it is switched on, which clip is chosen, who holds the forced-announcement permission (Users page), where `LIQUIDSOAP_EMERGENCY_TOKEN` and `CR_EMERGENCY_TOKEN` are stored, and the date of the last rehearsal on the real PA.
- Yearly: re-record or re-approve the clip wording (English and Hindi), rehearse with nobody in the venue, review who holds the permission, rotate the emergency token (section 6), and read the `emergency_*` lines in the activity log.
- If an emergency broadcast does not stop or the page shows contact with Liquidsoap lost, check the PA itself and stop the Liquidsoap emergency path from the server (restart Liquidsoap) if needed.
- Not a certified alarm; see `docs/EMERGENCY_OUTPUT.md` for what it does and does not do.

## 8. Library tools to hand over (session 35)
Administrators should know where the destination presets, pronunciation dictionary, clip expiry dates, quiet dates and event days are (operator guide, "Library tools"). Review expired clips and the dictionary entries each term.

## NOT VERIFIED
- No runbook step, backup, restore or rotation was run on AzuraCast, a real server or real provider accounts.
- AzuraCast menu names, backup behaviour in 0.23.7 and the effect of editing credentials there are from memory and must be checked.
- The `POSTGRES_PASSWORD` change procedure and the restore of AzuraCast backups are untested here.
- The Docker image and compose file have never been built or run (HANDOFF).
- Account ownership, maintainers and the emergency fallback are not decided; they are for the owners. The Control Room emergency output (section 7) was never tried on a real PA.

## NOT VERIFIED (session 29)
Docker, AzuraCast, Liquidsoap routing, Piper, Supabase, a CDN, a real PA or venue, and image optimisation against a real public AzuraCast host. The 15 December 2026 Next.js security patch was not yet published.

NOT VERIFIED
