// Sessions 31+32 task 1: AzuraCast schedule parser + server cache, against a MOCK. Session 32: the mock's reply shape now follows the REAL
// AzuraCast 0.23.7 source (Entity/Api/StationSchedule.php + ScheduleApiGenerator.php): id (rule id, repeats), type, name, title,
// description ("Playlist: <name>"), start_timestamp, start (ISO 8601 WITH offset, e.g. +05:30), end_timestamp, end, is_now.
// Still a mock: not run against a real AzuraCast.
import assert from "node:assert";
import http from "node:http";
import { parseSchedule, getAzuraCastSchedule, resetScheduleCache, scheduleCalls } from "../src/lib/azuracastSchedule.ts";
let n = 0; const ok = (c, m, x) => { n++; if (!c) { console.error("FAIL:", m, x ?? ""); process.exitCode = 1; } else console.log("ok:", m); };
const tz = "Asia/Kolkata";
const ts = iso => Math.floor(Date.parse(iso) / 1000);
// Mon 2026-12-07 08:00-09:00 IST = 02:30Z-03:30Z; Sun 2026-12-13 23:00 IST to Mon 01:00 IST (crosses midnight)
const iso = z => { const d = new Date(Date.parse(z) + 19800000).toISOString().slice(0, 19); return `${d}+05:30`; }; // how Carbon's toIso8601String writes IST
const item = (s, e, extra = {}) => { const title = extra.title ?? "Morning Static"; return { id: 1, type: "playlist", name: title, title, description: `Playlist: ${title}`, start_timestamp: ts(s), start: iso(s), end_timestamp: ts(e), end: iso(e), is_now: false, ...extra }; };
const sample = [
  item("2026-12-07T02:30:00Z", "2026-12-07T03:30:00Z"),
  item("2026-12-14T02:30:00Z", "2026-12-14T03:30:00Z"), // same slot next week: deduplicated
  item("2026-12-13T17:30:00Z", "2026-12-13T19:30:00Z", { title: "Night Shift" }),
  { start_timestamp: "x", end_timestamp: 5, title: "Bad" }, null, 7, { ...item("2026-12-07T02:30:00Z", "2026-12-07T02:30:00Z"), title: "Zero length" },
  { ...item("2026-12-07T02:30:00Z", "2026-12-07T03:30:00Z"), title: "", name: "Fallback Name", start_timestamp: undefined, end_timestamp: undefined },
  item("2026-12-01T00:00:00Z", "2026-12-05T00:00:00Z", { title: "Longer than a day" }),
];
const p = parseSchedule(sample, tz);
// --- session 32: checks against the real 0.23.7 shape ---
ok(p.every(x => x.description === ""), "the generated 'Playlist: <name>' description is not shown as show text");
ok(p.find(x => x.name === "Morning Static")?.rj === "" && parseSchedule([item("2026-12-07T02:30:00Z", "2026-12-07T03:30:00Z", { type: "streamer", title: "Ravi", name: "Ravi" })], tz)[0].rj === "Ravi", "a streamer entry names the RJ, a playlist entry does not");
const daily = Array.from({ length: 7 }, (_, i) => item(`2026-12-${String(7 + i).padStart(2, "0")}T02:30:00Z`, `2026-12-${String(7 + i).padStart(2, "0")}T03:30:00Z`, { id: 42, title: "Daily Mix" }));
const dp = parseSchedule(daily, tz); ok(dp.length === 7 && new Set(dp.map(x => x.day)).size === 7, "one rule id repeated on 7 days gives 7 slots (the rule id is not used as an occurrence id)", dp.map(x => x.id));
ok(parseSchedule([item("2026-12-07T02:30:00Z", "2026-12-07T03:30:00Z", { is_now: true }), item("2026-12-08T02:30:00Z", "2026-12-08T03:30:00Z", { title: "Other", is_now: true })], tz).length === 2, "is_now is ignored (AzuraCast builds it up to 600 s before); every entry still becomes a slot");
const ov = parseSchedule([item("2026-12-06T17:30:00Z", "2026-12-06T19:30:00Z", { title: "Overnight", start: "2026-12-06T23:00:00+05:30", end: "2026-12-07T01:00:00+05:30" })], tz);
ok(ov.length === 1 && ov[0].day === 6 && ov[0].start === "23:00" && ov[0].end === "01:00", "an overnight entry that began the day before the window (overlap rule) is a Sunday 23:00 to 01:00 slot", ov);
ok(p.length === 3, "bad, zero-length, over-a-day and duplicate items are dropped; 3 slots remain", p.map(x => x.id));
const m = p.find(x => x.name === "Morning Static"); ok(m && m.day === 0 && m.start === "08:00" && m.end === "09:00", "Monday 08:00-09:00 IST from UTC timestamps", m);
const nsh = p.find(x => x.name === "Night Shift"); ok(nsh && nsh.day === 6 && nsh.start === "23:00" && nsh.end === "01:00", "Sunday 23:00 to 01:00 keeps the midnight crossing", nsh);
ok(p.some(x => x.name === "Fallback Name" && x.start === "08:00"), "ISO text start/end and `name` are used when timestamps/title are missing");
ok(parseSchedule("nope", tz).length === 0 && parseSchedule({}, tz).length === 0 && parseSchedule(null, tz).length === 0, "non-array input gives an empty list");
ok(parseSchedule([item("2026-12-07T02:30:00Z", "2026-12-07T03:30:00Z", { title: "<script>x</script>" })], tz)[0].name === "<script>x</script>", "text is kept as plain text (React escapes it on render)");

// ---- server cache against a mock AzuraCast ----
const st = { mode: "ok", count: 0, urls: [] };
const srv = http.createServer((req, res) => {
  st.count++; st.urls.push(req.url);
  if (!/^\/api\/station\/e2e\/schedule\?start=\d{4}-\d{2}-\d{2}&end=\d{4}-\d{2}-\d{2}$/.test(req.url)) { res.writeHead(404).end(); return; }
  setTimeout(() => { if (st.mode === "fail") res.writeHead(500).end("boom"); else if (st.mode === "redirect") res.writeHead(302, { location: "http://127.0.0.1:1/" }).end(); else res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(sample)); }, 100);
});
await new Promise(r => srv.listen(0, "127.0.0.1", r)); const port = srv.address().port;
const sleep = ms => new Promise(r => setTimeout(r, ms));
delete process.env.NEXT_PUBLIC_AZURACAST_BASE_URL; delete process.env.AZURACAST_INTERNAL_URL; delete process.env.NEXT_PUBLIC_AZURACAST_STATION_ID;
ok((await getAzuraCastSchedule()).reason === "not-configured", "not configured: reports not-configured and makes no call", st.count);
process.env.AZURACAST_INTERNAL_URL = `http://127.0.0.1:${port}`; process.env.NEXT_PUBLIC_AZURACAST_STATION_ID = "e2e"; process.env.NEXT_PUBLIC_STATION_TIMEZONE = tz;
process.env.SCHEDULE_CACHE_SECONDS = "5"; process.env.SCHEDULE_STALE_SECONDS = "3";
const rs = await Promise.all(Array.from({ length: 30 }, () => getAzuraCastSchedule()));
ok(rs.every(r => r.ok && r.programmes.length === 3 && !r.stale), "30 parallel callers all get the 3 slots");
ok(st.count === 1 && scheduleCalls.count === 1, "30 parallel callers cause exactly 1 upstream call", st.count);
ok(/start=\d{4}-\d{2}-\d{2}&end=/.test(st.urls[0]), "the request asks for start and end dates", st.urls[0]);
await getAzuraCastSchedule(); ok(st.count === 1, "a call inside the cache period stays at 1 upstream call");
st.mode = "fail"; await sleep(5200);
const s1 = await getAzuraCastSchedule(); ok(s1.ok && s1.stale && s1.programmes.length === 3, "upstream failing: the last good copy is served, marked stale", s1);
const c = st.count; await getAzuraCastSchedule(); await getAzuraCastSchedule(); ok(st.count === c, "after a failure it does not retry on every call (10 s back-off)", { c, now: st.count });
await sleep(3300);
const s2 = await getAzuraCastSchedule(); ok(!s2.ok && s2.reason === "unreachable", "after the stale window the result is unreachable (callers fall back)", s2);
resetScheduleCache(); st.mode = "redirect"; const s3 = await getAzuraCastSchedule(); ok(!s3.ok && s3.reason === "unreachable", "a redirect is refused (redirect: error), not followed");
resetScheduleCache(); st.mode = "ok"; await sleep(10_100);
const s4 = await getAzuraCastSchedule(); ok(s4.ok && !s4.stale, "recovers after the back-off once the upstream is healthy again", s4);
srv.close(); console.log(`schedule: ${n} checks, exit ${process.exitCode ?? 0}`);
