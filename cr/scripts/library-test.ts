// Session 35 / task 4: library search and filter, clip expiry, destination presets, pronunciation dictionary, audit CSV export, quiet dates and event days.
// Real `next start` server (needs `npm run build`) for everything that is an HTTP rule (permissions, validation, audit lines, CSV); the random/schedule engine is driven
// in-process with a fixed clock. CR_TEST_DB=sqlite|postgres. Run: npm run test:library / test:library:pg
import fs from "fs"; import os from "os"; import path from "path"; import crypto from "crypto";
import { spawn, ChildProcess } from "child_process";
import { setupTestDb } from "./testdb";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-lib-"));
process.env.DATA_DIR = tmp; process.env.SEED_DEMO_DATA = "false";
const SECRET = crypto.randomBytes(32).toString("hex");
const PW = "Correct-horse-battery-1";
let n = 0, failed = 0;
const ok = (c: unknown, m: string, info?: unknown) => { n++; if (c) console.log("ok -", m); else { failed++; console.log("FAIL -", m, info === undefined ? "" : JSON.stringify(info)); } };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const kids: ChildProcess[] = [];
const kill = () => kids.forEach((k) => { try { process.kill(-k.pid!, "SIGKILL"); } catch { /* gone */ } });

function serve(port: number) {
  const log = path.join(tmp, `next-${port}.log`);
  const c = spawn(path.resolve("node_modules/.bin/next"), ["start", "-p", String(port), "-H", "127.0.0.1"], {
    env: { ...process.env, NODE_ENV: "production", SESSION_SECRET: SECRET, WORKER_MODE: "off", TRUST_PROXY: "false", TTS_ENGINE: "demo" },
    detached: true, stdio: ["ignore", fs.openSync(log, "w"), fs.openSync(log, "a")] });
  kids.push(c);
  return { url: `http://127.0.0.1:${port}`, out: () => fs.readFileSync(log, "utf8") };
}
async function ready(url: string, ms = 40_000) { const t = Date.now(); while (Date.now() - t < ms) { try { if ((await fetch(url + "/login")).status === 200) return true; } catch { /* not up */ } await sleep(300); } return false; }
async function req(base: string, method: string, p: string, o: { body?: unknown; cookie?: string; origin?: string | null } = {}) {
  const origin = o.origin === undefined ? (method === "GET" ? null : base) : o.origin;
  const r = await fetch(base + p, { method, redirect: "manual",
    headers: { ...(o.body !== undefined ? { "content-type": "application/json" } : {}), ...(o.cookie ? { cookie: o.cookie } : {}), ...(origin !== null ? { origin } : {}) },
    body: o.body !== undefined ? JSON.stringify(o.body) : undefined });
  const text = await r.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, json, text, headers: r.headers, cookie: (r.headers.get("set-cookie") ?? "").split(";")[0] };
}
/** Minimal RFC 4180 reader (the export quotes every cell). */
function parseCsv(t: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\r") { /* skip */ }
    else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  return rows;
}

async function main() {
  const testDb = await setupTestDb(tmp);
  const { storage } = await import("../src/lib/adapters/storage");
  const { hashPassword } = await import("../src/lib/crypto");
  const D = await import("../src/lib/dates");
  const C = await import("../src/lib/csv");
  const P = await import("../src/lib/pronounce");
  const R = await import("../src/lib/random");
  const { advanceQueue } = await import("../src/lib/adapters/announcement");
  const TZ = "Asia/Kolkata";
  const day = (offset: number) => D.localDate(Date.now() + offset * 86400_000, TZ);
  for (const [u, role] of [["ladmin", "admin"], ["lop", "operator"], ["lrj", "rj"]] as const) await storage.createUser({ username: u, display_name: u, role, password_hash: hashPassword(PW) });
  const mk = async (title: string, category: string, extra: { description?: string; status?: "active" | "draft" | "archived"; expires_on?: string | null; tick?: boolean } = {}) => {
    const a = await storage.createAnnouncement({ title, description: extra.description ?? "", category, filename: "x.wav", mime: "audio/wav", size_bytes: 1, duration_sec: 5, status: extra.status ?? "active", source: "upload", created_by: "test", expires_on: extra.expires_on ?? null });
    if (extra.tick) await storage.setAnnouncementRandom(a.id, true);
    return a;
  };
  const logs = (action: string) => storage.listLogs({ action, limit: 500 });

  // ================= pure helpers (no server) =================
  ok(D.validYmd("2026-12-31") && !D.validYmd("2026-02-30") && !D.validYmd("2026-13-01") && !D.validYmd("26-1-1") && !D.validYmd(20261231) && !D.validYmd("2026-12-31T00:00") && !D.validYmd("1999-01-01"), "dates: only real YYYY-MM-DD calendar dates are accepted");
  const late = Date.UTC(2026, 11, 12, 20, 0); // 12 Dec 20:00 UTC = 13 Dec 01:30 in India
  ok(D.localDate(late, "Asia/Kolkata") === "2026-12-13" && D.localDate(late, "UTC") === "2026-12-12", "dates: the same instant is a different calendar day in Asia/Kolkata and UTC");
  ok(D.isExpired("2026-12-12", late, "Asia/Kolkata") && !D.isExpired("2026-12-12", late, "UTC") && !D.isExpired("2026-12-13", late, "Asia/Kolkata") && !D.isExpired(null, late, "UTC"),
    "expiry is inclusive (the last day still plays), uses the station time zone, and null never expires");
  ok(C.csvCell('=1+1') === `"'=1+1"` && C.csvCell("+cmd|' /C calc'!A0") === `"'+cmd|' /C calc'!A0"` && C.csvCell("-2+3") === `"'-2+3"` && C.csvCell("@SUM(A1)") === `"'@SUM(A1)"`
    && C.csvCell("\t=1") === `"'\t=1"` && C.csvCell("\r=1") === `"'\r=1"` && C.csvCell("  =1") === `"'  =1"` && C.csvCell("|calc") === `"'|calc"` && C.csvCell("\n=1") === `"'\n=1"`, "csv: every formula-starting shape (= + - @ tab CR |, also after spaces or a newline) is neutralised with a leading apostrophe");
  ok(C.csvCell('say "hi"') === '"say ""hi"""' && C.csvCell("a,b\nc") === '"a,b\nc"' && C.csvCell(null) === '""' && C.csvCell(42) === '"42"' && C.csvCell("= text inside") === `"'= text inside"` && C.csvCell("a=b") === '"a=b"', "csv: quotes doubled, commas and newlines stay inside the cell, null is empty, a formula character that is not first is untouched");
  const dict = [{ word: "dr.", spoken: "doctor" }, { word: "cs", spoken: "computer science" }, { word: "परीक्षा", spoken: "pareeksha" }, { word: "c++", spoken: "see plus plus" }, { word: "room", spoken: "kamra" }, { word: "kamra", spoken: "ROOM" }];
  ok(P.applyPronunciations("Dr. Rao teaches CS in the classroom", dict).text === "doctor Rao teaches computer science in the classroom", "pronunciation: whole words only, case-insensitive ('classroom' and 'cs' inside words are left alone)");
  ok(P.applyPronunciations("परीक्षा कल है", dict).text === "pareeksha कल है" && P.applyPronunciations("C++ lab", dict).text === "see plus plus lab", "pronunciation: Hindi words and words with regex characters work");
  ok(P.applyPronunciations("room kamra", dict).text === "kamra ROOM", "pronunciation: one pass, a replacement is never replaced again (no chaining or loops)");
  ok(P.applyPronunciations("hello", []).text === "hello" && P.applyPronunciations("cs cs", dict).replaced[0].count === 2, "pronunciation: empty dictionary is a no-op; counts are reported");
  for (const bad of [{ word: "", spoken: "x" }, { word: "x", spoken: "" }, { word: "a\u0000b", spoken: "x" }, { word: "x".repeat(61), spoken: "y" }, { word: "same", spoken: "SAME" }, { word: 5, spoken: "x" }])
    ok((() => { try { P.validatePronunciation(bad as any); return false; } catch (e: any) { return e.status === 400; } })(), `pronunciation validation refuses ${JSON.stringify(bad).slice(0, 40)}`);

  // ================= HTTP =================
  const base = 4900 + Math.floor(Math.random() * 90);
  const S = serve(base);
  try {
    ok(await ready(S.url), `production server started on ${testDb.kind}`);
    const cookies: Record<string, string> = {};
    for (const u of ["ladmin", "lop", "lrj"]) { const r = await req(S.url, "POST", "/api/auth/login", { body: { username: u, password: PW } }); cookies[u] = r.cookie; ok(r.status === 200, `signed in as ${u}`, r.status); }
    const A = cookies.ladmin, O = cookies.lop, J = cookies.lrj;

    // ---------- library search and category filter ----------
    const fee = await mk("Fee Notice", "Academic", { description: "Last date for fee payment" });
    const pct = await mk("100% Sale", "Sponsor");
    const und = await mk("Lost_and_found", "General", { description: "Please collect your bag" });
    const hin = await mk("परीक्षा सूचना", "Academic", { status: "draft" });
    const arc = await mk("Old Fee Reminder", "Academic", { status: "archived" });
    const list = async (qs: string, cookie = O) => { const r = await req(S.url, "GET", "/api/announcements" + qs, { cookie }); return { r, titles: (r.json?.announcements ?? []).map((a: any) => a.title) as string[] }; };
    let x = await list("?q=fee");
    ok(x.r.status === 200 && x.titles.length === 1 && x.titles[0] === "Fee Notice", "search 'fee': matches the title, archived clips are hidden by default", x.titles);
    ok((await list("?q=FEE%20NOTICE")).titles.join() === "Fee Notice", "search is case-insensitive");
    ok((await list("?q=payment")).titles.join() === "Fee Notice", "search also looks in the description");
    ok((await list("?q=%25")).titles.join() === "100% Sale", "search '%' is a literal percent sign, not a wildcard");
    ok((await list("?q=_")).titles.join() === "Lost_and_found", "search '_' is a literal underscore, not a wildcard");
    ok((await list("?q=" + encodeURIComponent("\\"))).titles.length === 0, "search for a backslash finds nothing and does not error");
    ok((await list("?q=" + encodeURIComponent("परीक्षा"))).titles.join() === "परीक्षा सूचना", "search works for Hindi text");
    ok((await list("?q=fee&archived=1")).titles.length === 2, "archived=1 includes the archived match");
    x = await list("?category=Academic");
    ok((await list("?category=Academic")).titles.sort().join() === ["Fee Notice", "परीक्षा सूचना"].sort().join(), "category=Academic returns exactly the Academic clips (not archived)");
    ok((await list("?category=Academic&q=fee")).titles.join() === "Fee Notice" && (await list("?category=Sponsor&q=fee")).titles.length === 0, "search and category combine");
    ok((await list("?status=draft")).titles.join() === "परीक्षा सूचना" && (await list("?status=archived")).titles.join() === "Old Fee Reminder", "status filter works (status=archived includes archived clips)");
    ok((await list("?category=Nonsense")).r.status === 400 && (await list("?status=bogus")).r.status === 400 && (await list("?q=" + "x".repeat(101))).r.status === 400, "bad category, status or over-long search is refused (400)");
    ok((await list("?q=%27%20OR%201%3D1%20--")).titles.length === 0, "a SQL-injection-shaped search is just text and matches nothing");
    ok((await req(S.url, "GET", "/api/announcements?q=fee")).status === 401, "search needs a session (401)");
    ok((await list("", J)).r.status === 200, "an RJ may read the library (library:view)");

    // ---------- expiry ----------
    const yest = await mk("Yesterday's notice", "General", { expires_on: day(-1) });
    const todayClip = await mk("Ends today", "General", { expires_on: day(0) });
    const live = await mk("No expiry", "General");
    let r = await req(S.url, "GET", "/api/announcements?q=notice", { cookie: O });
    ok(r.json.announcements.find((a: any) => a.id === yest.id).expired === true && r.json.today === day(0) && r.json.timezone === TZ, "the library reports expired clips and today's date in the station time zone");
    r = await req(S.url, "POST", "/api/queue", { cookie: O, body: { announcementId: yest.id, destination: "WEB_ONLY", priority: "normal" } });
    ok(r.status === 409 && /expired/i.test(r.json.error), "manual trigger of an expired clip is refused (409)", r.json);
    ok((await storage.listQueue(50)).every((q) => q.announcement_id !== yest.id), "the refused expired clip was not queued");
    ok((await logs("trigger")).some((l) => l.status === "denied" && /expired/.test(l.detail ?? "") && l.announcement_title === yest.title), "the refusal is audited (denied, with the expiry date)");
    r = await req(S.url, "POST", "/api/queue", { cookie: O, body: { announcementId: todayClip.id, destination: "WEB_ONLY", priority: "normal" } });
    ok(r.status === 201, "a clip whose last day is today still plays (expiry is inclusive)", r.json);
    r = await req(S.url, "POST", "/api/queue", { cookie: O, body: { announcementId: live.id, destination: "WEB_ONLY", priority: "normal" } });
    ok(r.status === 201, "a clip without expiry plays");
    // setting / clearing expiry
    r = await req(S.url, "PATCH", `/api/announcements/${live.id}`, { cookie: O, body: { action: "expiry", expires_on: day(5) } });
    ok(r.status === 403, "an operator cannot change expiry (library:manage)");
    for (const bad of ["2026-02-30", "31/12/2026", "tomorrow", 20261231, "2026-12-31T10:00"]) {
      r = await req(S.url, "PATCH", `/api/announcements/${live.id}`, { cookie: A, body: { action: "expiry", expires_on: bad } });
      ok(r.status === 400, `expiry ${JSON.stringify(bad)} is refused (400)`);
    }
    r = await req(S.url, "PATCH", `/api/announcements/${live.id}`, { cookie: A, body: { action: "expiry", expires_on: day(5) } });
    ok(r.status === 200 && r.json.announcement.expires_on === day(5), "administrator sets an expiry date");
    ok((await logs("expiry")).some((l) => /Expiry set to/.test(l.detail ?? "") && l.operator === "ladmin"), "setting the expiry is audited");
    r = await req(S.url, "PATCH", `/api/announcements/${live.id}`, { cookie: A, body: { action: "expiry", expires_on: null } });
    ok(r.status === 200 && r.json.announcement.expires_on === null, "administrator clears the expiry");
    r = await req(S.url, "PATCH", `/api/announcements/${live.id}`, { cookie: A, body: { action: "expiry", expires_on: day(5) }, origin: "http://evil.example" });
    ok(r.status === 403, "a cross-origin expiry change is blocked");
    // schedule: refused at creation if the run time is after the last day; skipped with an audit line when due
    const soon = new Date(Date.now() + 120_000).toISOString();
    const far = new Date(Date.now() + 30 * 86400_000).toISOString();
    await storage.updateAnnouncement(live.id, { expires_on: day(5) });
    r = await req(S.url, "POST", "/api/schedule", { cookie: A, body: { announcementId: live.id, destination: "WEB_ONLY", priority: "normal", runAt: far } });
    ok(r.status === 400 && /expires after/.test(r.json.error), "scheduling after the expiry date is refused (400)", r.json);
    r = await req(S.url, "POST", "/api/schedule", { cookie: A, body: { announcementId: live.id, destination: "WEB_ONLY", priority: "normal", runAt: soon } });
    ok(r.status === 201, "scheduling before the expiry date is accepted");
    await storage.closeSchedule(r.json.item.id, "cancelled");
    const sch = await storage.createSchedule({ announcement_id: yest.id, title: yest.title, destination: "WEB_ONLY", priority: "normal", run_at: new Date(Date.now() - 2000).toISOString(), created_by: "test", created_by_user_id: null });
    const qBefore = (await storage.listQueue(500)).length;
    await advanceQueue();
    ok((await storage.getSchedule(sch.id))!.status === "skipped" && (await storage.listQueue(500)).length === qBefore, "a due schedule entry for an expired clip is skipped and nothing is queued");
    ok((await logs("scheduled_trigger")).some((l) => l.status === "expired" && l.announcement_title === yest.title && /expired after/.test(l.detail ?? "")), "the skipped schedule entry has an audit line (status expired)");
    const sch2 = await storage.createSchedule({ announcement_id: todayClip.id, title: todayClip.title, destination: "WEB_ONLY", priority: "normal", run_at: new Date(Date.now() - 2000).toISOString(), created_by: "test", created_by_user_id: null });
    await advanceQueue();
    ok((await storage.getSchedule(sch2.id))!.status === "queued", "(control) a due entry for a clip that ends today is queued");

    // ---------- destination presets ----------
    r = await req(S.url, "POST", "/api/presets", { cookie: O, body: { name: "Hostel only", destination: "PA_ONLY" } });
    ok(r.status === 403, "an operator cannot create a preset");
    r = await req(S.url, "POST", "/api/presets", { cookie: A, body: { name: "Web only", destination: "WEB_ONLY" } });
    const pWeb = r.json?.preset; ok(r.status === 201 && pWeb.destination === "WEB_ONLY", "administrator creates a preset");
    r = await req(S.url, "POST", "/api/presets", { cookie: A, body: { name: "Web only", destination: "BOTH" } });
    ok(r.status === 409, "a duplicate preset name is refused (409)");
    for (const bad of [{ name: "x", destination: "PA_ONLY" }, { name: "ok name", destination: "NOWHERE" }, { destination: "BOTH" }, { name: "ok name", destination: "BOTH", priority: "priority" }].slice(0, 3))
      ok((await req(S.url, "POST", "/api/presets", { cookie: A, body: bad })).status === 400, `preset ${JSON.stringify(bad)} is refused (400)`);
    r = await req(S.url, "POST", "/api/presets", { cookie: A, body: { name: "Everything", destination: "BOTH" } }); const pAll = r.json.preset;
    ok(r.status === 201 && !("priority" in pAll), "a preset holds a destination only (no priority)");
    ok((await req(S.url, "GET", "/api/presets", { cookie: O })).json.presets.length === 2 && (await req(S.url, "GET", "/api/presets", { cookie: J })).status === 200 && (await req(S.url, "GET", "/api/presets")).status === 401, "operators and RJs can list presets; anonymous cannot");
    ok((await logs("preset_create")).length === 2, "creating presets is audited");
    const sendWith = (body: Record<string, unknown>, cookie = O) => req(S.url, "POST", "/api/queue", { cookie, body: { announcementId: live.id, priority: "normal", ...body } });
    await storage.updateAnnouncement(live.id, { expires_on: null });
    r = await sendWith({ presetId: pWeb.id });
    ok(r.status === 201 && r.json.item.destination === "WEB_ONLY", "triggering with a preset sends to the preset's destination", r.json);
    ok((await logs("trigger")).some((l) => /from preset 'Web only'/.test(l.detail ?? "")), "the audit line names the preset");
    r = await sendWith({ presetId: pWeb.id, destination: "PA_ONLY" });
    ok(r.status === 400, "a destination that disagrees with the preset is refused (stale page)", r.json);
    ok((await sendWith({ presetId: 999999 })).status === 404 && (await sendWith({ presetId: "abc" })).status === 400, "unknown or malformed preset id is refused");
    r = await sendWith({ presetId: pWeb.id, priority: "priority", confirmed: true });
    ok(r.status === 403, "a preset does not bypass the forced-announcement permission (operator without the grant: 403)");
    ok((await logs("trigger")).some((l) => l.status === "denied" && l.priority === "priority"), "the refused forced send is still audited");
    r = await req(S.url, "PUT", `/api/presets/${pWeb.id}`, { cookie: A, body: { name: "Web only", destination: "BOTH" } });
    ok(r.status === 200 && r.json.preset.destination === "BOTH", "administrator edits a preset");
    r = await sendWith({ presetId: pWeb.id, destination: "WEB_ONLY" });
    ok(r.status === 400, "after the preset was edited, an old page still sending the old destination is refused");
    r = await req(S.url, "PUT", `/api/presets/${pWeb.id}`, { cookie: A, body: { name: "Everything", destination: "BOTH" } });
    ok(r.status === 409, "renaming onto an existing preset name is refused");
    ok((await req(S.url, "PUT", `/api/presets/${pWeb.id}`, { cookie: O, body: { name: "x y", destination: "BOTH" } })).status === 403 && (await req(S.url, "DELETE", `/api/presets/${pWeb.id}`, { cookie: O })).status === 403, "an operator cannot edit or delete a preset");
    ok((await req(S.url, "DELETE", `/api/presets/${pWeb.id}`, { cookie: A })).status === 200 && (await req(S.url, "DELETE", `/api/presets/${pWeb.id}`, { cookie: A })).status === 404, "administrator deletes a preset; a second delete is 404");
    ok((await logs("preset_update")).length === 1 && (await logs("preset_delete")).length === 1, "editing and deleting presets is audited");
    r = await req(S.url, "POST", "/api/schedule", { cookie: A, body: { announcementId: live.id, priority: "normal", presetId: pAll.id, runAt: far } });
    ok(r.status === 201 && r.json.item.destination === "BOTH", "scheduling with a preset uses its destination");

    // ---------- pronunciation dictionary ----------
    r = await req(S.url, "POST", "/api/tts/pronunciations", { cookie: O, body: { word: "CS", spoken: "computer science" } });
    ok(r.status === 403, "an operator cannot edit the dictionary");
    r = await req(S.url, "POST", "/api/tts/pronunciations", { cookie: A, body: { word: "CS", spoken: "computer science" } });
    ok(r.status === 201 && r.json.entry.word === "cs", "administrator adds an entry (stored lower case)");
    r = await req(S.url, "POST", "/api/tts/pronunciations", { cookie: A, body: { word: "cs", spoken: "C S department" } });
    ok(r.status === 200 && r.json.entry.spoken === "C S department" && (await storage.listPronunciations()).length === 1, "the same word again replaces its spoken form (no duplicate)");
    await req(S.url, "POST", "/api/tts/pronunciations", { cookie: A, body: { word: "Dr.", spoken: "doctor" } });
    ok((await req(S.url, "POST", "/api/tts/pronunciations", { cookie: A, body: { word: "", spoken: "x" } })).status === 400, "an empty word is refused (400)");
    ok((await req(S.url, "GET", "/api/tts/pronunciations", { cookie: O })).json.entries.length === 2 && (await req(S.url, "GET", "/api/tts/pronunciations", { cookie: J })).status === 403, "operators read the dictionary; RJs have no text-to-speech access");
    r = await req(S.url, "POST", "/api/tts/pronunciations/preview", { cookie: O, body: { text: "Dr. Rao, CS block, not CSS" } });
    ok(r.status === 200 && r.json.spoken === "doctor Rao, C S department block, not CSS" && r.json.replaced.length === 2, "preview shows the text the speech engine will receive", r.json);
    const logCount = (await storage.listLogs({ limit: 500 })).length;
    await req(S.url, "POST", "/api/tts/pronunciations/preview", { cookie: O, body: { text: "CS" } });
    ok((await storage.listLogs({ limit: 500 })).length === logCount, "the text-only preview changes and logs nothing");
    r = await req(S.url, "POST", "/api/tts", { cookie: O, body: { text: "Dr. Rao will meet CS students", voice: "demo-tone" } });
    ok(r.status === 200 && r.json.spokenText === "doctor Rao will meet C S department students" && r.json.replaced.length === 2, "TTS applies the dictionary before synthesis and reports the spoken text", r.json);
    ok((await logs("tts_preview")).some((l) => /dictionary applied: .*cs->C S department x1/.test(l.detail ?? "")), "the TTS audit line records which entries were applied");
    r = await req(S.url, "POST", "/api/tts", { cookie: O, body: { text: "Dr. Rao will meet CS students", voice: "demo-tone", usePronunciations: false } });
    ok(r.status === 200 && r.json.spokenText === "Dr. Rao will meet CS students" && r.json.replaced.length === 0, "the dictionary can be switched off for one preview");
    const entry = (await storage.listPronunciations())[0];
    ok((await req(S.url, "DELETE", `/api/tts/pronunciations/${entry.id}`, { cookie: O })).status === 403 && (await req(S.url, "DELETE", `/api/tts/pronunciations/${entry.id}`, { cookie: A })).status === 200 && (await req(S.url, "DELETE", `/api/tts/pronunciations/${entry.id}`, { cookie: A })).status === 404, "only an administrator deletes an entry; a second delete is 404");
    ok((await logs("pronunciation_add")).length === 2 && (await logs("pronunciation_update")).length === 1 && (await logs("pronunciation_delete")).length === 1, "dictionary changes are audited");

    // ---------- audit log CSV export ----------
    await storage.addLog({ operator: "=cmd|' /C calc'!A0", action: "csv_probe", title: "@SUM(1+1)", status: "success", detail: '=HYPERLINK("http://evil.example","click"), line one\n+second line' });
    await storage.addLog({ operator: "plain", action: "csv_probe", title: "-2+3", status: "denied", detail: "ordinary, with a comma" });
    r = await req(S.url, "GET", "/api/logs/export?action=csv_probe", { cookie: O });
    ok(r.status === 200 && /^text\/csv/.test(r.headers.get("content-type")!) && /attachment; filename="audit-log-\d{4}-\d{2}-\d{2}\.csv"/.test(r.headers.get("content-disposition")!) && r.headers.get("cache-control") === "no-store", "export: CSV download with an attachment filename and no caching", { ct: r.headers.get("content-type"), cd: r.headers.get("content-disposition") });
    const raw = Buffer.from(await (await fetch(S.url + "/api/logs/export?action=csv_probe", { headers: { cookie: O } })).arrayBuffer());
    ok(raw.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])) && r.text.startsWith('"id","time_utc","operator","action"'), "export: UTF-8 byte-order mark (raw bytes) and the header row");
    const rows = parseCsv(r.text);
    ok(rows.length === 3 && rows.every((x) => x.length === 9), "export: the action filter is respected (2 rows + header) and every row has 9 cells", rows.map((x) => x.length));
    const flat = rows.slice(1).flat();
    ok(!flat.some((c) => /^[=+\-@|]/.test(c) || /^[\t\r]/.test(c)), "export: no cell starts with a formula character");
    ok(rows[1][2] === "'=cmd|' /C calc'!A0" && rows[1][4] === "'@SUM(1+1)" && rows[1][8].startsWith("'=HYPERLINK(") && rows[1][8].includes("\n+second line") && rows[2][4] === "'-2+3" && rows[2][8] === "ordinary, with a comma",
      "export: hostile operator, title and detail are neutralised, multi-line and comma text survives intact", rows[1]);
    r = await req(S.url, "GET", "/api/logs/export?action=csv_probe&status=denied", { cookie: O });
    ok(parseCsv(r.text).length === 2, "export: the status filter is respected too");
    r = await req(S.url, "GET", `/api/logs/export?action=csv_probe&from=${encodeURIComponent(new Date(Date.now() + 3600_000).toISOString())}`, { cookie: O });
    ok(parseCsv(r.text).length === 1, "export: the date filter is respected (a future 'from' leaves only the header)");
    ok((await req(S.url, "GET", "/api/logs/export?from=notadate", { cookie: O })).status === 400, "export: a bad date is refused (400)");
    ok((await req(S.url, "GET", "/api/logs/export", { cookie: J })).status === 403 && (await req(S.url, "GET", "/api/logs/export")).status === 401, "export: an RJ (no logs:view) gets 403, anonymous 401");
    const ex = (await logs("log_export"));
    ok(ex.some((l) => /Exported 2 audit row\(s\) as CSV \(filters: action=csv_probe\)/.test(l.detail ?? "")), "export: each download is audited with its row count and filters");
    r = await req(S.url, "GET", "/api/logs/export?action=csv_probe", { cookie: A });
    ok(!r.text.includes("log_export"), "export: the export's own audit line is not part of the file it produced");
    let limited = 0; for (let i = 0; i < 8; i++) if ((await req(S.url, "GET", "/api/logs/export?action=csv_probe", { cookie: O })).status === 429) limited++;
    ok(limited >= 1, "export: repeated downloads are rate limited (429)", limited);

    // ---------- quiet dates and event days (HTTP rules) ----------
    const Y = "2035-";
    const post = (body: unknown, cookie = A) => req(S.url, "POST", "/api/random/dates", { cookie, body });
    ok((await post({ kind: "quiet", date: Y + "03-04" }, O)).status === 403 && (await req(S.url, "DELETE", "/api/random/dates?kind=quiet&date=" + Y + "03-04", { cookie: O })).status === 403, "an operator cannot add or remove quiet dates");
    ok((await req(S.url, "GET", "/api/random/dates", { cookie: O })).status === 200 && (await req(S.url, "GET", "/api/random/dates", { cookie: J })).status === 403, "operators can read the dates; RJs cannot");
    r = await post({ kind: "quiet", date: Y + "03-04", note: "Exam day\n=1+1" });
    ok(r.status === 201 && r.json.quiet.length === 1 && r.json.quiet[0].note === "Exam day =1+1", "administrator adds a quiet date (control characters in the note become spaces)");
    for (const bad of [{ kind: "quiet", date: "2035-02-30" }, { kind: "quiet", date: "04/03/2035" }, { kind: "weekend", date: Y + "03-05" }, { kind: "quiet", date: day(-3) }, { kind: "quiet" }])
      ok((await post(bad)).status === 400, `quiet/event date ${JSON.stringify(bad)} is refused (400)`);
    ok((await post({ kind: "quiet", date: Y + "03-04", note: "again" })).status === 201 && (await storage.listQuietDates()).length === 1, "adding the same quiet date again updates it (no duplicate)");
    const e1 = await mk("Annual day invite", "Events", { tick: true }), e2 = await mk("Sports meet", "Events", { tick: true }), draftClip = await mk("Not live", "Events", { status: "draft" });
    ok((await post({ kind: "event", date: Y + "03-06", announcementIds: [draftClip.id] })).status === 400 && (await post({ kind: "event", date: Y + "03-06", announcementIds: [999999] })).status === 400 && (await post({ kind: "event", date: Y + "03-06", announcementIds: "x" })).status === 400, "an event day needs real, active clips");
    r = await post({ kind: "event", date: Y + "03-06", announcementIds: [e2.id, e2.id] });
    ok(r.status === 201 && r.json.events.length === 1 && r.json.events[0].clips.length === 1 && r.json.events[0].clips[0].id === e2.id, "administrator sets an event day (duplicate ids collapse)");
    ok((await logs("random_quiet_date")).length >= 1 && (await logs("random_event_day")).some((l) => /event day/.test(l.detail ?? "")), "quiet dates and event days are audited");
    ok((await req(S.url, "DELETE", `/api/random/dates?kind=quiet&date=${Y}03-05`, { cookie: A })).status === 404, "removing a date that is not set is 404");

    // ---------- engine: quiet dates, event days, expiry for random (fixed clock, in-process) ----------
    const T = (d: string, h = 10, m = 0) => { const [yy, mm, dd] = d.split("-").map(Number); return Date.UTC(yy, mm - 1, dd, h, m); };
    const never = async () => "not_live" as const;
    const arm = (patch: Record<string, unknown> = {}) => storage.updateRandomSettings({ enabled: true, paused: false, timezone: "UTC", allowed_from: "00:00", allowed_to: "23:59", min_gap_minutes: 30, max_gap_minutes: 60,
      allow_during_live_dj: false, next_due_at: 1, last_trigger_at: 0, last_announcement_id: null, last_skip_reason: null, ...patch }, "test");
    const finishAll = async () => { for (const s of ["pending", "playing"] as const) for (const q of await storage.queueByStatus(s)) await storage.updateQueueItem(q.id, { status: "completed" }); };
    const ev = (now: number, rand = () => 0) => R.evaluateRandom({ now, rand, liveDj: never });
    // clean slate: no earlier clip may be random-eligible
    for (const a of await storage.listAnnouncements(true)) await storage.setAnnouncementRandom(a.id, false);
    await storage.setAnnouncementRandom(e1.id, true); await storage.setAnnouncementRandom(e2.id, true);
    await storage.setRandomCategory("Events", true, "WEB_ONLY");
    await finishAll();
    await arm();
    let o: any = await ev(T("2035-03-04"));
    ok(o.result === "blocked" && /quiet date/.test(o.reason) && (await storage.queueByStatus("pending")).length === 0, "SAFEGUARD quiet date: nothing is triggered on a quiet date", o);
    ok((await logs("random_skip")).some((l) => /quiet date/.test(l.detail ?? "")), "the held-back slot on a quiet date is audited");
    await arm(); o = await ev(T("2035-03-05"));
    ok(o.result === "triggered", "(control) the day after the quiet date triggers normally", o);
    ok((await storage.listQueue(1))[0].announcement_id === e1.id, "(control) on an ordinary day the first eligible clip is chosen"); await finishAll();
    // time zone: the same instant is on the quiet date in India but not in UTC
    await arm({ timezone: "Asia/Kolkata" }); o = await ev(T("2035-03-03", 20, 0)); // 21:00... = 03-04 01:30 IST
    ok(o.result === "blocked" && /quiet date/.test(o.reason), "quiet dates use the configured time zone: 03 Mar 20:00 UTC is already 04 Mar in Asia/Kolkata");
    await arm({ timezone: "UTC" }); o = await ev(T("2035-03-03", 20, 0));
    ok(o.result === "triggered", "(control) the same instant with time zone UTC is 03 Mar and triggers"); await finishAll();
    // event day
    await arm(); o = await ev(T("2035-03-06"));
    ok(o.result === "triggered" && (await storage.listQueue(1))[0].announcement_id === e2.id, "SAFEGUARD event day: on an event day only the listed clip is chosen (rand=0 would otherwise pick the first clip)", o);
    ok((await logs("random_trigger")).some((l) => /event day 2035-03-06/.test(l.detail ?? "")), "the trigger's audit line says it was an event day"); await finishAll();
    await arm({ last_announcement_id: e2.id }); o = await ev(T("2035-03-06"));
    ok(o.result === "blocked" && /last/.test(o.reason), "event day: the no-immediate-repeat rule still applies to the only listed clip"); await finishAll();
    await storage.setAnnouncementRandom(e2.id, false); await arm(); o = await ev(T("2035-03-06"));
    ok(o.result === "blocked" && /event day but none of its listed clips is eligible/.test(o.reason) && (await storage.queueByStatus("pending")).length === 0, "event day: if the listed clip is not ticked for random play nothing is played (it does not fall back to other clips)", o);
    await storage.setAnnouncementRandom(e2.id, true);
    await post({ kind: "quiet", date: Y + "03-06" });
    await arm(); o = await ev(T("2035-03-06"));
    ok(o.result === "blocked" && /quiet date/.test(o.reason), "a date that is both quiet and an event day is quiet");
    await req(S.url, "DELETE", `/api/random/dates?kind=quiet&date=${Y}03-06`, { cookie: A });
    ok((await req(S.url, "DELETE", `/api/random/dates?kind=event&date=${Y}03-06`, { cookie: A })).status === 200, "administrator removes the event day");
    await arm(); o = await ev(T("2035-03-06")); ok(o.result === "triggered" && (await storage.listQueue(1))[0].announcement_id === e1.id, "after removal the date behaves like any other day"); await finishAll();
    // expiry for random
    const ex1 = await mk("Expired promo", "Events", { tick: true, expires_on: "2035-03-09" }), ex2 = await mk("Fresh promo", "Events", { tick: true });
    for (const id of [e1.id, e2.id]) await storage.setAnnouncementRandom(id, false);
    await arm(); o = await ev(T("2035-03-10"));
    ok(o.result === "triggered" && o.announcementId === ex2.id, "SAFEGUARD expiry: an expired clip is never chosen by random announcements (the first ticked clip is expired)", o);
    ok((await logs("random_trigger")).some((l) => /1 expired clip\(s\) skipped/.test(l.detail ?? "")), "the trigger's audit line says an expired clip was skipped"); await finishAll();
    await arm(); o = await ev(T("2035-03-09"));
    ok(o.result === "triggered" && o.announcementId === ex1.id, "(control) on its last day the clip is still eligible"); await finishAll();
    await storage.updateAnnouncement(ex2.id, { expires_on: "2035-03-01" }); await arm(); o = await ev(T("2035-03-10"));
    ok(o.result === "blocked" && /expired clip/.test(o.reason) && (await storage.queueByStatus("pending")).length === 0, "when every ticked clip has expired nothing plays and the audited reason mentions expiry", o);
  } finally { kill(); await sleep(300); await testDb.cleanup().catch(() => {}); }
  console.log(`\n${n - failed} passed, ${failed} failed (${n} checks) on ${testDb.kind}`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { kill(); console.error(e); process.exit(1); });
