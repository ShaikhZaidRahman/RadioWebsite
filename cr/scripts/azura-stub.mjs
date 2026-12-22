// A tiny local AzuraCast for the browser suites: answers GET /api/nowplaying/<station> with the JSON the adapter reads (src/lib/adapters/azuracast.ts).
// The Control Room shows an "AzuraCast not connected" layer when it cannot get this answer, so every suite that needs the pages to be usable starts one.
//   const azura = await startAzuraStub();   azura.origin -> AZURACAST_BASE_URL     azura.stop() / azura.start(): take it down and bring it back on the SAME port.
import http from "node:http";

export async function startAzuraStub({ title = "Tone", artist = "T", name = "Stub Station", mode = "up" } = {}) {
  let server = null, port = 0, state = mode; // up | error (HTTP 503) | wrong-json
  const sockets = new Set();
  const handler = (q, r) => {
    if (state === "error") { r.statusCode = 503; return r.end("down"); }
    if (q.url.startsWith("/api/nowplaying/")) {
      r.setHeader("content-type", "application/json");
      return r.end(JSON.stringify({ is_online: true, station: { name, listen_url: "" }, listeners: { current: 3 }, live: { is_live: false },
        now_playing: { song: { title, artist, album: "" }, elapsed: 5, duration: 120, playlist: "Stub" }, song_history: [] }));
    }
    r.statusCode = 404; r.end();
  };
  const listen = (p) => new Promise((res, rej) => {
    server = http.createServer(handler);
    server.on("connection", (s) => { sockets.add(s); s.on("close", () => sockets.delete(s)); });
    server.once("error", rej);
    server.listen(p, "127.0.0.1", () => { port = server.address().port; server.unref(); res(); });
  });
  await listen(0);
  const api = {
    get origin() { return `http://127.0.0.1:${port}`; },
    get port() { return port; },
    get running() { return server !== null; },
    /** Take the station down: connections are refused (the app reports "not reachable"). */
    async stop() { if (!server) return; const s = server; server = null; for (const k of sockets) k.destroy(); await new Promise((res) => s.close(() => res())); },
    /** Bring it back on the same port. */
    async start() { if (server) return; await listen(port); },
    /** "error" = answers HTTP 503 instead of refusing; "up" = normal. */
    setMode(m) { state = m; },
  };
  return api;
}
