# Integration architecture
- **Public, browser-callable:** AzuraCast `GET /api/nowplaying/{station}` (read-only) and this site's `POST /api/song-requests`.
- **Private, server-only:** `src/lib/controlRoom.ts` (imports `server-only`, so it cannot be bundled into client code) reads `CONTROL_ROOM_API_URL` / `CONTROL_ROOM_API_KEY`. No admin or AzuraCast management credentials exist in `NEXT_PUBLIC_*` variables.
- **Shared data shapes:** `Programme`, `Show`, `RJ`, `Episode` in `src/lib/data.ts`. Replace the arrays with calls to the Control Room when available; keep the types.
- Contract for requests: `docs/SONG_REQUEST_API.md` (untested against a real Control Room).
