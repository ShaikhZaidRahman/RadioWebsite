# First deployment runbook (Docker + AzuraCast 0.23.7)

**STATUS OF EVERYTHING IN THIS FILE: UNVERIFIED.** Written in session 10 in an environment with no Docker and no access to Docker Hub or ghcr.io, so no step below has been run. The commands are written carefully but may need small adjustments; when one does, write down what you changed. Nothing here may be reported as "tested on AzuraCast" until the record sheet at the end is filled in from a real run.

Pins (final): AzuraCast **0.23.7**, Liquidsoap **2.4.5** (bundled), Icecast bundled, Node 22.13+, Next 15 / React 19. Newer versions exist (AzuraCast 0.24.1, Liquidsoap 2.4.6 / 2.4.7); do not switch.

**Safety rules for the whole run**
- Use a **non-public test station on a test machine**: no public DNS, no port forwarding from the internet, nobody listening. Nothing here should touch the festival's real station.
- Keep `ANNOUNCEMENT_BACKEND=simulated` until stage 3.
- Never paste real secrets into chat, tickets or this repo. Generate fresh ones for the test (`openssl rand -hex 32`) and throw them away afterwards.

**What you need**: a Linux host with Docker Engine 24+ and Compose v2 (`docker compose version`), 4 GB RAM, `ffmpeg`, `curl`, `node` (22+, for the probe tool), a browser on the same network, headphones or a way to listen to the streams.

Two tools in this repo are used below; both were tested against standalone Liquidsoap 2.4.5 + Icecast (not AzuraCast):
- `scripts/mount-probe.mjs`: records a stream and prints level and which test tones are present, per half second.
- `scripts/verify-control-port.sh`: checks who can reach the control port.

Tones used throughout: **fallback playlist = 440 Hz**, **live DJ = 220 Hz**, **announcement = 1000 Hz**. Different frequencies make every table readable without listening.

---

## Stage 1: control room under Docker Compose

Run in the `cr/` folder.

### T1.1 Build the image
```bash
cp .env.docker.example .env && chmod 600 .env
sed -i "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$(openssl rand -hex 32)/; s/^SESSION_SECRET=.*/SESSION_SECRET=$(openssl rand -hex 32)/" .env
docker compose build 2>&1 | tail -15
docker images college-radio-control-room:local --format '{{.Repository}}:{{.Tag}} {{.Size}}'
```
Expected: build ends without error; the image is listed (roughly 400-700 MB).
**PASS**: exit code 0 and the image exists. **FAIL**: any build error. Fix the Dockerfile, keep the fix minimal, record it.

### T1.2 Start and healthchecks
```bash
docker compose up -d
sleep 45
docker compose ps
curl -s http://127.0.0.1:3000/api/health; echo
curl -s 'http://127.0.0.1:3000/api/health?require=worker' -o /dev/null -w '%{http_code}\n'
```
Expected: `postgres`, `app`, `worker` all `Up ... (healthy)`; health JSON has `"status":"ok"` and `"database":"ok"`; the last line prints `200`.
**PASS**: all three healthy within about 60 s and `200`. **FAIL**: `(unhealthy)`, restart loop (`docker compose logs app worker | tail -50`) or `503`.

### T1.3 Volume ownership and write access
```bash
docker compose exec app id
docker compose exec app ls -ldn /app/data /app/data/audio /app/data/tmp
docker compose exec app sh -c 'touch /app/data/audio/.w /app/data/tmp/.w && rm /app/data/audio/.w /app/data/tmp/.w && echo writable'
docker compose exec worker sh -c 'touch /app/data/audio/.w && rm /app/data/audio/.w && echo worker-writable'
```
Expected: `uid=1000(node)`; the three directories owned by `1000 1000`; `writable`; `worker-writable`.
**PASS**: all four. **FAIL**: root-owned directories or "Permission denied". The fix goes in the Dockerfile (the `chown`) or compose (volume mounts); record which volume was wrong.

### T1.4 Create the admin and use the app
```bash
docker compose run --rm app node_modules/.bin/tsx scripts/create-admin.ts --username alice --role admin
```
In a browser open `http://127.0.0.1:3000` (plain http works on localhost only), sign in, upload a short audio file in the library, activate it, trigger it.
**PASS**: header banner says **ANNOUNCEMENTS SIMULATED**; the item reaches "completed"; the audit log shows it. **FAIL**: cannot sign in, upload fails, or the banner says anything else.

### T1.5 Restart behaviour
```bash
# a) clean restart keeps data
docker compose restart && sleep 30 && docker compose ps
# b) the process is killed (crash)
docker kill "$(docker compose ps -q app)"; sleep 20; docker compose ps app
# c) database goes away and comes back
docker compose stop postgres; sleep 10
curl -s http://127.0.0.1:3000/api/health -o /dev/null -w 'during outage: %{http_code}\n'
docker compose start postgres; sleep 40
curl -s 'http://127.0.0.1:3000/api/health?require=worker' -o /dev/null -w 'after recovery: %{http_code}\n'
# d) the Docker daemon restarts (reboot behaviour)
sudo systemctl restart docker; sleep 60; docker compose ps
```
**PASS**: (a) all healthy and the account, file and log from T1.4 are still there; (b) `app` is running again (if your Docker version does not restart a `docker kill`ed container under `unless-stopped`, record it: it is Docker behaviour, not necessarily a bug); (c) `503` during the outage and `200` afterwards **without restarting app or worker by hand**; (d) all three come back. **FAIL**: (c) stays 503 after the database is back (the pool does not reconnect: a real bug to fix in `src/lib/db.ts`).

### T1.6 Backup and restore through Compose
Make a marker first: upload one more audio file named "MARKER" in the library and note how many files and log entries exist.
```bash
docker compose exec -T postgres pg_dump -U cr -d cr -Fc > cr-test.dump
docker compose run --rm --no-deps -T app tar -C /app/data -czf - . > cr-test-files.tgz
ls -l cr-test.dump cr-test-files.tgz            # both non-empty
docker compose down -v                          # DELETES the volumes (test machine only)
docker compose up -d postgres && sleep 15
docker compose stop app worker 2>/dev/null
docker compose exec -T postgres pg_restore -U cr -d cr --clean --if-exists --single-transaction < cr-test.dump
docker compose run --rm --no-deps -T app tar -C /app/data -xzf - < cr-test-files.tgz
docker compose up -d && sleep 45 && docker compose ps
docker compose run --rm --no-deps -T app sh -c 'ls /app/data/audio | wc -l; ls -ldn /app/data/audio'
```
**PASS**: you can sign in as `alice` again; the MARKER file plays/downloads; the file count equals the one before; audio directory still owned by `1000 1000`; log entries are back; no old queue item broadcasts (they expire, docs/WORKER.md). **FAIL**: missing rows or files, wrong ownership, or `pg_restore` errors other than "does not exist, skipping".

### T1.7 Nothing published that should not be
```bash
docker compose ps --format '{{.Name}} {{.Ports}}'
```
**PASS**: only `127.0.0.1:3000->3000/tcp` on `app`; no `8099` anywhere.

---

## Stage 2: AzuraCast 0.23.7 and the routing script

### T2.1 Install AzuraCast at the pinned version
```bash
sudo mkdir -p /var/azuracast && cd /var/azuracast
sudo curl -fsSL https://raw.githubusercontent.com/AzuraCast/AzuraCast/main/docker.sh -o docker.sh && sudo chmod a+x docker.sh
docker manifest inspect ghcr.io/azuracast/azuracast:0.23.7 >/dev/null && echo "tag exists"
```
`docker.sh install` installs the **current stable** by default, which is newer than the pin. To get 0.23.7: run `sudo ./docker.sh install`, and if it lets you stop before pulling, edit `/var/azuracast/.env` so it contains `AZURACAST_VERSION=0.23.7`; otherwise let it finish, set that line, then `sudo docker compose pull && sudo docker compose up -d`. If the tag does not exist or the installer ignores the line, **stop and record it**: do not test a different version and report it as 0.23.7.
```bash
cd /var/azuracast
docker compose images | grep -i azuracast          # tag column must say 0.23.7
docker compose exec web liquidsoap --version        # must say 2.4.5
```
If `liquidsoap` is not on the PATH of that shell: `docker compose exec web sh -c 'find / -maxdepth 4 -name "liquidsoap*" -type f 2>/dev/null'`.
**PASS**: AzuraCast 0.23.7 (also shown in the page footer once signed in) and Liquidsoap 2.4.5. **FAIL**: anything else; record the versions you actually have.

### T2.2 Create a non-public test station
Open `http://HOST/` (or the port the installer printed), create the admin account, then create a station named "CR Test" with short name `cr_test`. In the station's Profile turn **off** public pages, and do not publish its ports to the internet. Write down: Icecast port (usually 8000), DJ/streamer port (usually Icecast port + 5), mount (`/radio.mp3`).

### T2.3 Fallback playlist and a first listen
```bash
ffmpeg -y -f lavfi -i "sine=f=440:d=600" -ac 2 -ar 44100 -b:a 128k fallback-440.mp3
```
Upload it in the station's Media, make a playlist "Fallback" (default, looping), start broadcasting.
```bash
node scripts/mount-probe.mjs http://HOST:8000/radio.mp3 --seconds 8 --win 1
```
(run from `cr/`). **PASS**: every row says `base`. **FAIL**: `silence` or no audio.

### T2.4 The admin option that gates raw configuration (decision input)
This answers "must the admin option blocking raw Liquidsoap editing be allowed?". Per the 0.23.7 source (read, not run) custom sections are silently dropped when **System Administration > System Settings > "Allow Stations to Edit Raw Liquidsoap Configuration"** is off.
1. With the option **OFF**: look for Station > Edit Liquidsoap Configuration. Write down whether the page is visible. If it is, paste any harmless line into `pre_broadcast`, e.g. `# cr-test`, save, then
   `docker compose exec web grep -c "cr-test" /var/azuracast/stations/cr_test/config/liquidsoap.liq`
   Expected under the source reading: `0` (silently omitted). Record what you saw.
2. Turn the option **ON**, save the same line again, run the grep again. Expected `1`.
**PASS** (finding recorded): you know whether ON is required (the expectation is yes). Leave it ON for the rest of the run. If the generated file is not at that path: `docker compose exec web find /var/azuracast/stations -name liquidsoap.liq`.

### T2.5 Shared audio volume
Start the control room first (stage 1) so the `cr_audio` volume exists with the right owner. In `/var/azuracast/docker-compose.override.yml` add what docker-compose.azuracast.yml documents (the `web` volume `cr_audio:/var/azuracast/cr_audio:ro`; **no `ports:` line for 8099**), then:
```bash
cd /var/azuracast && docker compose config >/dev/null && echo "override merges" && docker compose up -d
docker compose exec --user azuracast web ls -ln /var/azuracast/cr_audio
# after you upload a file in the control room (T1.4):
docker compose exec --user azuracast web sh -c 'head -c 4 /var/azuracast/cr_audio/*.wav | head -c 4; echo'
```
**PASS**: the files are listed and the first bytes read `RIFF` as the `azuracast` user (the user Liquidsoap runs as). **FAIL**: permission denied or empty: record uid/gid of both sides.

### T2.6 Install `cr-routing.liq`
Find the station's Icecast port and source password:
```bash
docker compose exec web sh -c "grep -E '<port>|<source-password>' /var/azuracast/stations/cr_test/config/icecast.xml"
```
Build the text to paste (run in `cr/`; replace the two values; the token is the one you will also put in `.env`):
```bash
TOKEN=$(openssl rand -hex 32); echo "$TOKEN" > /tmp/cr-test-token && chmod 600 /tmp/cr-test-token
ICEPORT=8000; ICEPW='<source password from the grep>'
{ sed -e "s|^cr_token = .*|cr_token = \"$TOKEN\"|" -e 's|^cr_dir = .*|cr_dir = "/var/azuracast/cr_audio"|' -e 's|^cr_port = .*|cr_port = 8099|' liquidsoap/cr-routing.liq
  echo 'radio = cr_route("web", radio)'
  echo "output.icecast(%mp3, host=\"127.0.0.1\", port=$ICEPORT, password=\"$ICEPW\", mount=\"/pa\", public=false, mksafe(cr_route(\"pa\", blank())))"
} > /tmp/pre_broadcast.liq
grep -c '^cr_token = "' /tmp/pre_broadcast.liq     # must print 1 (the literal replaced the environment lookup)
```
Paste `/tmp/pre_broadcast.liq` into Station > Edit Liquidsoap Configuration > **pre_broadcast** and save.
```bash
docker compose exec web grep -c "cr_route" /var/azuracast/stations/cr_test/config/liquidsoap.liq     # >= 3
docker compose exec web sh -c 'ls /var/azuracast/stations/cr_test/config/ ; tail -40 /var/azuracast/stations/cr_test/config/liquidsoap.log 2>/dev/null'
```
Also check the station's Logs > Liquidsoap Log in the UI.
**PASS**: AzuraCast accepts the save (it evaluates the config), no Liquidsoap error in the log, `cr_out_web` and `cr_out_pa` appear, the station still plays `base` on the web mount (rerun the T2.3 probe). **FAIL**: any Liquidsoap error. Copy the **exact** message: typical causes are a name clash with something in AzuraCast's generated file, or a syntax change between the standalone test and the real file. Fix `liquidsoap/cr-routing.liq` minimally and rerun `npm run test:routing && npm run test:control-port` before pasting again.

### T2.7 The PA mount is not public (Icecast-KH, decision input)
Add the mount block from docs/LIQUIDSOAP.md ("Make the PA mount non-public", layer 2) in the station's custom Icecast configuration, then from another machine on the network:
```bash
curl -s -o /dev/null -w 'no password: %{http_code}\n' http://HOST:8000/pa
curl -s -o /dev/null -w 'with password: %{http_code}\n' -u pa:PASSWORD --max-time 3 http://HOST:8000/pa
```
**PASS**: `401` without a password and `200` with it. **FAIL**: `200` without a password. That means AzuraCast's bundled Icecast-KH ignored the htpasswd block (only Icecast 2.4.4 was tested). The PA mount is then **public on the same port as the station**: do not use `/pa` on a real station until a different protection is chosen (open decision). Also confirm `/pa` does not appear on the station's public page or in the now-playing API.

---

## Stage 3: measurements on the real mounts

Fixture, once:
```bash
# announcement tone (1000 Hz, 6 s, PCM): upload it in the control room library and activate it
ffmpeg -y -f lavfi -i "sine=f=1000:d=6" -ac 1 -ar 44100 -c:a pcm_s16le announce-1000.wav
```
In AzuraCast add a streamer (Station > Streamers) `dj` / `djpass`, enable DJ/streamer. Read the DJ port from the station's "Connection information". Start the live DJ (220 Hz):
```bash
ffmpeg -re -f lavfi -i "sine=f=220" -c:a libmp3lame -b:a 128k -f mp3 icecast://dj:djpass@HOST:DJPORT/
```
Variables: `W=http://HOST:8000/radio.mp3`, `P=http://pa:PASSWORD@HOST:8000/pa`.
In the control room `.env` set `ANNOUNCEMENT_BACKEND=liquidsoap`, `LIQUIDSOAP_CONTROL_URL=http://azuracast-control:8099` (the network from stage 4; if you have not done stage 4 yet use the AzuraCast network name as in docs/DEPLOY.md), `LIQUIDSOAP_CONTROL_TOKEN=$(cat /tmp/cr-test-token)`, then `docker compose up -d`.

### T3.0 End to end from the control room
**PASS**: header banner turns green **ANNOUNCEMENTS LIVE (LIQUIDSOAP)** within about 15 s. **FAIL**: red banner (read its message) or violet SIMULATED (URL or token missing).

How to measure each test below: start the probe, and about 5 s after it starts trigger the item in the control room UI.
```bash
node scripts/mount-probe.mjs "$W" --seconds 30 --win 1 | tee /tmp/probe-T3x.txt
```
Standalone measurement for reference (not AzuraCast): DJ level fell by about 14 dB under a normal announcement; a forced announcement removed the DJ completely; the DJ returned about one second after each; the announcement became audible 3-4 s after the trigger because of stream buffering.

| Test | Trigger | PASS looks like (on the web mount unless said) |
|---|---|---|
| **T3.1 ducking** (DJ on air) | normal, WEB_ONLY | `dj` column drops **12-16 dB** while `ann` is present (present column shows `dj+ann`); back to the old `dj` level within 2 s after the tone ends |
| **T3.2 forced replace** (DJ on air) | forced, WEB_ONLY (admin, or an operator an administrator has granted forcing) | `dj` goes to about -90 dB or below (`ann` only) during the tone; DJ returns within 2 s |
| **T3.3 live restore** | stop the DJ ffmpeg (Ctrl-C) after T3.2 | `base` (440 Hz fallback) returns within a few seconds; start the DJ again: `dj` returns and `base` disappears |
| **T3.4 PA_ONLY not on web** | normal, PA_ONLY; probe **W** for 30 s, then repeat probing **P** | `ann` column on **W** stays below -60 dB in every row; on **P** `ann` is present. Repeat with BOTH: `ann` on W and P |
| **T3.5 per-item completion** | send three items one after another (one WEB_ONLY, one PA_ONLY, one BOTH) | each item shows "completed" only after its own tone has been heard on its own mount(s), within about 5 s after it ended; the BOTH item is not completed while one side still plays; none completes before its tone starts |
| **T3.6 refusal when Liquidsoap is down** | in AzuraCast stop the station (Stop broadcasting), then trigger an item | within about 10 s the banner turns red **LIQUIDSOAP UNREACHABLE**; the item is marked failed with "Not broadcast. Liquidsoap did not accept the item: control service unreachable"; nothing queued, audit log entry written. After starting the station again the banner turns green and a new item plays |

Also try once (optional): while a long item plays, restart the station. Expect the item marked lost ("may or may not have played") within a poll or two.

### T3.7 Lock after repeated wrong tokens (new in session 10)
```bash
for i in $(seq 1 22); do docker compose exec -T -e U=http://azuracast-control:8099 app node -e 'fetch(process.env.U+"/status?item=0",{headers:{"x-cr-token":"x".repeat(40)}}).then(r=>console.log(r.status),()=>console.log("no-connection"))'; done | sort | uniq -c
```
(run in `cr/`, using the same `-f` files as stage 4 if you use the overlay). Expected: about 20 lines of `401` then `429`. Immediately afterwards the control room banner may turn red and items fail with "locked after too many failed attempts (HTTP 429)"; after 30-40 s it recovers on its own.
**PASS**: 401 then 429, and automatic recovery. **FAIL**: never 429 (script not active) or never recovers.

---

## Stage 4: the control port is not exposed (finding 4)

What a script can and cannot do (measured, Liquidsoap 2.4.5): the harbor request has no client address, and `settings.harbor.bind_addrs` is global and read at harbor start, so it also moves the DJ port; the port cannot be bound to one interface from the script. What is added: constant-time token compare, a failure lock (T3.7). The exposure must be closed by networking.

```bash
docker network create --internal cr_control
# AzuraCast override + control room overlay exactly as described in docker-compose.azuracast.yml
cd /var/azuracast && docker compose up -d
cd <cr folder> && docker compose -f docker-compose.yml -f docker-compose.azuracast.yml up -d
```
Then on the Docker host:
```bash
PORT=8099 TOKEN=$(cat /tmp/cr-test-token) URL=http://azuracast-control:8099 \
  bash scripts/verify-control-port.sh --from-app "docker compose -f docker-compose.yml -f docker-compose.azuracast.yml exec -T app"
```
Expected output: every host address `OK ... refused or filtered`; `OK no running container publishes 8099`; `OK from the app container: right token 200, no token 401, wrong token 401`; last line `RESULT: PASS`.
And from a **second machine** on the LAN: `curl -m 3 http://<host LAN IP>:8099/status?item=0` must time out or be refused (**not** `401`).
**Negative control (proves the check works here):** add `ports: ["8099:8099"]` temporarily to AzuraCast's `web`, `docker compose up -d`, rerun the script: it must print `FAIL` and `RESULT: FAIL`. Remove the line again.
**Also check**: AzuraCast's own compose may publish a whole range of station ports. `docker compose ps --format '{{.Ports}}' | tr ',' '\n' | grep 8099` must print nothing. If your AzuraCast publishes 8099, change `cr_port` to a port outside what it publishes (set the literal in the pasted script and in `LIQUIDSOAP_CONTROL_URL`).
**PASS**: all of the above. **FAIL**: any host address or the second machine reaches the port. Fallback, in order: choose another port; then a host firewall rule on the `DOCKER-USER` chain (UNVERIFIED, test it: `sudo iptables -I DOCKER-USER -p tcp -m conntrack --ctorigdstport 8099 --ctdir ORIGINAL ! -i br-<cr_control bridge> -j DROP`).

---

## Rollback
1. Empty the `pre_broadcast` box, Save. Or switch "Allow Stations to Edit Raw Liquidsoap Configuration" off.
2. `ANNOUNCEMENT_BACKEND=simulated` in `.env`, `docker compose up -d` (banner violet again).
3. Remove the `/pa` Icecast block, the `cr_audio` mount and the `cr_control` network if no longer needed. `docker compose down -v` deletes the control room data: test machine only.

## Record sheet (fill in; send it back with the logs)
| Item | Result (PASS / FAIL / not run) | Observed value or error | Date |
|---|---|---|---|
| Docker / Compose versions | | | |
| AzuraCast version (tag, footer) | | | |
| `liquidsoap --version` in the container | | | |
| T1.1 build | | | |
| T1.2 healthchecks | | | |
| T1.3 volume ownership | | | |
| T1.4 admin, upload, simulated run | | | |
| T1.5 restart a/b/c/d | | | |
| T1.6 backup and restore | | | |
| T1.7 published ports | | | |
| T2.1 version pin | | | |
| T2.3 first listen | | | |
| T2.4 raw-config option must be ON? | | | |
| T2.5 shared volume readable by `azuracast` | | | |
| T2.6 script accepted by AzuraCast | | | |
| T2.7 `/pa` refuses anonymous (Icecast-KH) | | | |
| T3.0 banner green | | | |
| T3.1 ducking (dB drop measured) | | | |
| T3.2 forced replace | | | |
| T3.3 live restore | | | |
| T3.4 PA_ONLY not on web | | | |
| T3.5 per-item completion | | | |
| T3.6 refusal when Liquidsoap is down | | | |
| T3.7 lock and recovery | | | |
| Stage 4 verifier, second machine, negative control | | | |

Attach: `docker compose logs` for app, worker and AzuraCast's `web` (tail 200), the probe tables, and the generated `liquidsoap.liq` section around `cr_route` with the token removed.
