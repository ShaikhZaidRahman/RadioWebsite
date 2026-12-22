# College Radio Platform

A college-owned internet radio station: scheduled music and shows, live RJ sessions, and a Control Room for priority announcements to the website, the festival PA, or both.

| Part | Folder | What it is | Local address |
|---|---|---|---|
| Radio engine | (Docker, outside this repo) | AzuraCast with Liquidsoap and Icecast | http://localhost (or the port you chose) |
| Control Room | `cr/` | Staff console: announcements, text-to-speech, random clips, live mic, library, schedule, requests, audit log, emergency output | http://localhost:3000 |
| Public website | `college-radio/` | Listener site: live player, schedule, podcasts, RJ pages, song requests | http://localhost:3001 |

> **Status: prototype for demonstration.** Announcements are simulated until the Liquidsoap backend is switched on. The code has been tested on local SQLite, PostgreSQL, Icecast and ffmpeg. It has **not** been run on a real AzuraCast install, a real PA, a CDN or in Docker by the author. Anything that needs listening or a venue must be checked by hand (`MANUAL_TESTING.md`).

---

## Requirements (Windows 11)

- WSL 2 with an Ubuntu distro
- Docker Desktop, with WSL Integration turned on for that distro (Docker Desktop > Settings > Resources > WSL Integration)
- Node.js **22.13 or newer** (check with `node --version`)
- BUTT or Mixxx, only if you want to test a live RJ

Use the **VS Code terminal (PowerShell)** for the apps and the **WSL Ubuntu terminal** for AzuraCast. In PowerShell, run one command per line, and use `npm.cmd` if PowerShell blocks `npm`.

---

## A. First-time installation

### A1. Install and start AzuraCast (WSL Ubuntu terminal)

Open PowerShell and enter WSL:
```powershell
wsl
```
Then, inside WSL:
```bash
docker --version
docker compose version
sudo mkdir -p /var/azuracast
sudo chown $USER:$USER /var/azuracast
cd /var/azuracast
curl -fsSL https://raw.githubusercontent.com/AzuraCast/AzuraCast/main/docker.sh > docker.sh
chmod a+x docker.sh
./docker.sh install
```
- Accept the default answers. If a port is already in use (port 80 is common on Windows), stop with `docker compose down`, change only the **left-hand** number in `docker-compose.yml` (for example `8080:80`), then run `docker compose up -d`.
- Optional: to match the version this project was written against (0.23.7), run `yes 'Y' | ./docker.sh setup-release` and pick Stable before `./docker.sh install`.

Check that it is running:
```bash
docker compose ps
```

### A2. Set up AzuraCast in the browser

1. Open `http://localhost` (or `http://localhost:8080`) and create the administrator account and the first station.
2. Note the station's **short name** (it is in the public page URL).
3. Station > Streamers/DJs > Add. Note the username, password and DJ port (often 8005, but read it from AzuraCast). BUTT, Mixxx and the Control Room desk microphone use this.
4. Optional, for announcement ducking later: System Administration > System Settings > turn on **Allow Stations to Edit Raw Liquidsoap Configuration**.

### A3. Install and build the apps (VS Code terminal, project root)

The project root is the folder that contains `cr`, `college-radio`, `setup.mjs` and `start.mjs`.
```powershell
node --version
node setup.mjs
```
`setup.mjs` installs both apps, writes `cr/.env.local` and `college-radio/.env.local` with fresh random keys, builds both, and creates three test accounts. The passwords are saved in `TEST_LOGINS.txt`. It needs internet and takes a few minutes.

### A4. Connect the apps to AzuraCast

Open both env files:
```powershell
code cr\.env.local
code college-radio\.env.local
```
Add to `cr/.env.local` (use your real address and station):
```
AZURACAST_BASE_URL=http://localhost
AZURACAST_STATION_ID=your_station_short_name
```
Fill in `college-radio/.env.local`:
```
NEXT_PUBLIC_AZURACAST_BASE_URL=http://localhost
NEXT_PUBLIC_AZURACAST_STATION_ID=your_station_short_name
NEXT_PUBLIC_RADIO_STREAM_URL=http://localhost:8000/listen/your_station_short_name/radio.mp3
```
- If AzuraCast uses another port, put it in the two base URLs, for example `http://localhost:8080`.
- Copy the real stream address from the station's public page in AzuraCast, because it differs between installs.
- Optional desk microphone in `cr/.env.local`: `LIVE_SOURCE_PORT`, `LIVE_SOURCE_USER`, `LIVE_SOURCE_PASSWORD` (and `LIVE_SOURCE_HOST`, `LIVE_SOURCE_MOUNT` if AzuraCast shows them). The desk microphone also needs `ffmpeg` on this computer.

`NEXT_PUBLIC_*` values are baked into the website when it is built, so rebuild it now:
```powershell
cd college-radio
npm.cmd run build
cd ..
```
The Control Room only needs a restart for its own settings, not a rebuild.

### A5. Start and sign in
```powershell
node start.mjs
```
- Control Room: http://localhost:3000
- Website: http://localhost:3001

Show the test logins:
```powershell
type TEST_LOGINS.txt
```
Press **Ctrl+C** in the terminal to stop both apps.

---

## B. Starting again after it is already installed

Do these in order each time you sit down to work.

**1. Start Docker Desktop** and wait until it says it is running.

**2. Start AzuraCast** (PowerShell, then WSL):
```powershell
wsl
```
```bash
cd /var/azuracast
docker compose up -d
docker compose ps
exit
```
Open `http://localhost` to confirm AzuraCast loads and the station is on air.

**3. Start the apps** (VS Code terminal, project root):
```powershell
node start.mjs
```

**4. Open** http://localhost:3000 (Control Room) and http://localhost:3001 (website). Sign in with the accounts in `TEST_LOGINS.txt`.

### When you need more than a plain start

| Situation | What to run |
|---|---|
| You edited `cr/.env.local` | Stop (Ctrl+C), then `node start.mjs` |
| You edited `college-radio/.env.local` (any `NEXT_PUBLIC_*`) | Stop, `cd college-radio`, `npm.cmd run build`, `cd ..`, `node start.mjs` |
| You pulled new code from GitHub | `git pull`, then in each app folder that changed: `npm.cmd ci` and `npm.cmd run build`, then `node start.mjs` |
| `node start.mjs` says "Not set up yet" | You have not built yet. Run `node setup.mjs` |
| A port is already in use | Close the old `node start.mjs` window, or find what holds ports 3000 and 3001 |
| Start from an empty database | Stop the apps, then `Remove-Item -Recurse -Force cr\data` and `node setup.mjs` |

Notes:
- Running `node setup.mjs` again keeps your existing `.env.local` files, but it **resets the test account passwords** and saves new ones in `TEST_LOGINS.txt`.
- Take a backup before upgrading: `cd cr`, then `node scripts/ops/backup.mjs`.

### Stopping everything

- Apps: **Ctrl+C** in the terminal running `node start.mjs`.
- AzuraCast (WSL):
  ```bash
  cd /var/azuracast
  docker compose down
  ```
  Use `docker compose logs -f --tail=100` to watch the logs.

---

## Live RJ and announcements

- **Live RJ:** in BUTT (Settings > Main > Server > Add, Icecast) or Mixxx (Preferences > Live Broadcasting), enter the streamer details from step A2. When the RJ disconnects, the AutoDJ returns.
- **Announcements:** simulated by default. To make them real (ducking, PA and web outputs), load `cr/liquidsoap/cr-routing.liq` into AzuraCast and set `ANNOUNCEMENT_BACKEND=liquidsoap` in `cr/.env.local`. The steps are in `MANUAL_TESTING.md` ("Part 15 third attempt") and `cr/docs/LIQUIDSOAP.md`.

## Roles

| Role | Can do |
|---|---|
| Administrator | Everything |
| Operator | Trigger normal announcements, pause random ones, text-to-speech preview, logs. Priority (forced) only if an administrator grants it |
| RJ | Read-only, plus the desk microphone if an operator or administrator ticks them |

## Documents

- `MANUAL_TESTING.md`: the hand-testing checklist
- `cr/README.md`, `cr/docs/`: Control Room, deployment, operator and RJ guides, venue PA, handover, licensing questions
- `college-radio/README.md`, `college-radio/docs/`: website settings, HLS and CDN notes, load testing

## Before you push to GitHub

The root has no `.gitignore` of its own, so add one first, otherwise `TEST_LOGINS.txt` (your test passwords) is committed:
```powershell
"TEST_LOGINS.txt`nnode_modules`n.next`n.env`n.env.local" | Out-File -Encoding ascii .gitignore
git init
git add .
git status
```
Check that no `.env*` file and no `TEST_LOGINS.txt` appear in the list. Use a private repo for now.

## Music licensing

Public performance and online streaming of music may need separate licences in India. Confirm with the college and the relevant rights bodies before any public use. See `cr/docs/LICENSING_CHECKLIST.md`.
