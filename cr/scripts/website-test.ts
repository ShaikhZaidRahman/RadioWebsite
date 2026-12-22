// Website contract (E) against REAL `next start` processes (needs `npm run build` first). CR_TEST_DB=sqlite|postgres.
// Proves: bearer tokens (disabled when unset, independent, constant-time compare), validation and limits on the public POST,
// operator moderation (roles, transitions, compare-and-set, audit), admin-only content CRUD, what the read endpoint exposes,
// and that weak/identical tokens make production start exit non-zero. Run: npm run test:website / test:website:pg
import fs from "fs"; import os from "os"; import path from "path"; import crypto from "crypto";
import { spawn, ChildProcess } from "child_process";
import { setupTestDb } from "./testdb";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-web-"));
process.env.DATA_DIR = tmp; process.env.SEED_DEMO_DATA = "false";
const SECRET = crypto.randomBytes(32).toString("hex");
const RQ = crypto.randomBytes(24).toString("hex"), RD = crypto.randomBytes(24).toString("hex");
const PW = "Correct-horse-battery-1";
let n = 0;
const ok = (c: unknown, m: string) => { if (!c) throw new Error("FAIL: " + m); n++; console.log("ok -", m); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const kids: ChildProcess[] = [];
const kill = () => kids.forEach((k) => { try { process.kill(-k.pid!, "SIGKILL"); } catch { /* gone */ } });

function serve(port: number, extra: Record<string, string>) {
  const log = path.join(tmp, `next-${port}.log`);
  const c = spawn(path.resolve("node_modules/.bin/next"), ["start", "-p", String(port)], {
    env: { ...process.env, NODE_ENV: "production", SESSION_SECRET: SECRET, WORKER_MODE: "off", ...extra },
    detached: true, stdio: ["ignore", fs.openSync(log, "w"), fs.openSync(log, "a")] });
  kids.push(c);
  return { c, url: `http://127.0.0.1:${port}`, out: () => fs.readFileSync(log, "utf8") };
}
async function ready(url: string, ms = 30_000) { const t = Date.now(); while (Date.now() - t < ms) { try { if ((await fetch(url + "/login")).status === 200) return true; } catch { /* not up */ } await sleep(300); } return false; }
async function call(base: string, method: string, p: string, body?: unknown, o: { cookie?: string; bearer?: string; raw?: string; headers?: Record<string, string> } = {}) {
  const r = await fetch(base + p, { method, redirect: "manual",
    headers: { "content-type": "application/json", ...(o.cookie ? { cookie: o.cookie, ...(method !== "GET" ? { origin: base } : {}) } : {}), ...(o.bearer ? { authorization: `Bearer ${o.bearer}` } : {}), ...(o.headers ?? {}) },
    body: o.raw ?? (body !== undefined ? JSON.stringify(body) : undefined) });
  let json: any = null; try { json = await r.json(); } catch { /* not json */ }
  return { status: r.status, json, headers: r.headers, cookie: (r.headers.get("set-cookie") ?? "").split(";")[0] };
}
const login = async (base: string, u: string) => (await call(base, "POST", "/api/auth/login", { username: u, password: PW })).cookie;

async function main() {
  // The backlog-cap server gets its OWN database: the main server's pending requests would otherwise fill a cap of 1.
  const capDb = await setupTestDb(fs.mkdtempSync(path.join(os.tmpdir(), "cr-web-cap-")));
  const testDb = await setupTestDb(tmp); // last call: this one is what DATABASE_URL (and this process) uses
  const { storage } = await import("../src/lib/adapters/storage");
  const { hashPassword } = await import("../src/lib/crypto");
  const { safeEqual } = await import("../src/lib/website");
  const { can } = await import("../src/lib/permissions");
  for (const [u, role] of [["wadmin", "admin"], ["wop", "operator"], ["wrj", "rj"]] as const) await storage.createUser({ username: u, display_name: u, role, password_hash: hashPassword(PW) });
  const future = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
  await storage.createSchedule({ announcement_id: null, title: "Both soon", destination: "BOTH", priority: "normal", run_at: future(30), created_by: "SECRET-CREATOR" });
  await storage.createSchedule({ announcement_id: null, title: "PA only", destination: "PA_ONLY", priority: "normal", run_at: future(40), created_by: "x" });
  await storage.createSchedule({ announcement_id: null, title: "Web only", destination: "WEB_ONLY", priority: "normal", run_at: future(20), created_by: "x" });
  await storage.createSchedule({ announcement_id: null, title: "Past", destination: "BOTH", priority: "normal", run_at: future(-30), created_by: "x" });
  await (await import("../src/lib/db")).closeDb();

  // ---- unit-level ----
  ok(safeEqual("abc", "abc") && !safeEqual("abc", "abd") && !safeEqual("abc", "abcd") && !safeEqual("", "x"), "safeEqual: equal, different, different length, empty");
  ok(can("operator", "requests:moderate") && can("admin", "requests:view") && !can("rj", "requests:view") && !can("operator", "content:manage") && can("admin", "content:manage"), "permissions: requests for operator+admin, content only admin, rj none");

  const base = 4600 + Math.floor(Math.random() * 300);
  const S = serve(base, { WEBSITE_REQUESTS_TOKEN: RQ, WEBSITE_READ_TOKEN: RD });
  const OFF = serve(base + 1, {});                                              // tokens unset: endpoints disabled
  const CAP = serve(base + 2, { WEBSITE_REQUESTS_TOKEN: RQ, WEBSITE_MAX_PENDING_REQUESTS: "1", DATABASE_URL: capDb.url }); // tiny backlog cap, own DB
  const WEAK = serve(base + 3, { WEBSITE_REQUESTS_TOKEN: "short-token" });
  const SAME = serve(base + 4, { WEBSITE_REQUESTS_TOKEN: RQ, WEBSITE_READ_TOKEN: RQ });
  try {
    ok(await ready(S.url) && await ready(OFF.url) && await ready(CAP.url), `production servers started on ${testDb.kind}`);

    // ---- disabled when unset ----
    ok((await call(OFF.url, "POST", "/api/website/song-requests", { song: "x" }, { bearer: RQ })).status === 404, "requests token unset: POST is 404 (disabled), even with a token");
    ok((await call(OFF.url, "GET", "/api/website/content", undefined, { bearer: RD })).status === 404, "read token unset: GET is 404 (disabled)");

    // ---- bearer auth ----
    const P = (b: unknown, o = {}) => call(S.url, "POST", "/api/website/song-requests", b, o);
    const noTok = await P({ song: "A" });
    ok(noTok.status === 401 && /Bearer/.test(noTok.headers.get("www-authenticate") ?? ""), "POST without a token is 401 with WWW-Authenticate");
    ok((await P({ song: "A" }, { bearer: "x".repeat(40) })).status === 401, "POST with a wrong token is 401");
    ok((await P({ song: "A" }, { bearer: RD })).status === 401, "the READ token cannot post requests");
    ok((await call(S.url, "GET", "/api/website/content", undefined, { bearer: RQ })).status === 401, "the REQUESTS token cannot read content");
    ok((await call(S.url, "GET", "/api/website/content")).status === 401, "GET content without a token is 401 (no cookie needed to reach it, token still required)");

    // ---- create + validation ----
    const good = await P({ song: "Mr. Brightside", artist: "The Killers", name: "Sam", message: "for the 5pm show" }, { bearer: RQ });
    ok(good.status === 201 && good.json.status === "pending" && Number.isInteger(good.json.id), "valid request is accepted as pending (201)");
    ok((await P({ artist: "x" }, { bearer: RQ })).status === 400, "missing song is 400");
    ok((await P({ song: "x".repeat(121) }, { bearer: RQ })).status === 400, "song over 120 chars is 400");
    ok((await P({ song: "ok", message: "m".repeat(301) }, { bearer: RQ })).status === 400, "message over 300 chars is 400");
    ok((await P({ song: 42 }, { bearer: RQ })).status === 400, "non-text song is 400");
    ok((await call(S.url, "POST", "/api/website/song-requests", undefined, { bearer: RQ, raw: "not json" })).status === 400, "non-JSON body is 400");
    ok((await call(S.url, "POST", "/api/website/song-requests", undefined, { bearer: RQ, raw: JSON.stringify({ song: "a", message: "z".repeat(6000) }) })).status === 413, "body over 4 KB is 413");
    const odd = await P({ song: "Tab\tand\u0000nul <b>bold</b>", name: "<script>alert(1)</script>" }, { bearer: RQ });
    ok(odd.status === 201, "control characters are cleaned, markup is accepted as plain text");

    // ---- the website's own contract: path /public/song-requests, `title`, optional `contact` ----
    const web = await call(S.url, "POST", "/api/website/public/song-requests", { name: "Ira", title: "Kun Faya Kun", artist: "A R Rahman", message: "", contact: "ira@example.edu" }, { bearer: RQ });
    ok(web.status === 201 && Number.isInteger(web.json.id), "the website's request shape is accepted at /api/website/public/song-requests");
    ok((await call(S.url, "POST", "/api/website/public/song-requests", { title: "x", artist: "y" })).status === 401, "that path needs the token too");
    const opw = await login(S.url, "wop");
    const stored = (await call(S.url, "GET", "/api/requests", undefined, { cookie: opw })).json.requests.find((r: any) => r.id === web.json.id);
    ok(stored?.song === "Kun Faya Kun" && stored.contact === "ira@example.edu", "title and contact are stored and visible to the moderator");
    const al = await login(S.url, "wadmin");
    ok(!JSON.stringify((await call(S.url, "GET", "/api/logs", undefined, { cookie: al })).json).includes("ira@example.edu"), "contact details are not written to the activity log");

    // ---- per-listener limit (clientId): 5 per 10 min ----
    let last = 0; for (let i = 0; i < 6; i++) last = (await P({ song: `c${i}`, clientId: "visitor-1" }, { bearer: RQ })).status;
    ok(last === 429, "6th request from one clientId in 10 minutes is 429");
    ok((await P({ song: "other", clientId: "visitor-2" }, { bearer: RQ })).status === 201, "a different clientId is unaffected");

    // ---- backlog cap ----
    ok((await call(CAP.url, "POST", "/api/website/song-requests", { song: "one" }, { bearer: RQ })).status === 201, "backlog cap: first request accepted");
    ok((await call(CAP.url, "POST", "/api/website/song-requests", { song: "two" }, { bearer: RQ })).status === 503, "backlog cap: second is 503 while one is still pending");

    // ---- moderation ----
    const op = await login(S.url, "wop"), adm = await login(S.url, "wadmin"), rj = await login(S.url, "wrj");
    ok((await call(S.url, "GET", "/api/requests")).status === 401, "moderation list: not signed in is 401");
    ok((await call(S.url, "GET", "/api/requests", undefined, { cookie: rj })).status === 403, "moderation list: rj is 403");
    const list = await call(S.url, "GET", "/api/requests?status=pending", undefined, { cookie: op });
    const mine = list.json.requests.find((r: any) => r.id === good.json.id);
    ok(list.status === 200 && mine && mine.song === "Mr. Brightside" && mine.status === "pending", "operator sees the pending request");
    const odd1 = list.json.requests.find((r: any) => r.id === odd.json.id);
    ok(odd1 && odd1.song === "Tab and nul <b>bold</b>" && odd1.requester_name === "<script>alert(1)</script>", "stored as inert text (control chars removed, markup kept literally for React to escape)");
    const M = (id: number, from: string | undefined, status: string, cookie = op, hdr: Record<string, string> = {}) => call(S.url, "PATCH", `/api/requests/${id}`, { from, status }, { cookie, headers: hdr });
    ok((await M(good.json.id, "pending", "approved", rj)).status === 403, "rj cannot moderate (403)");
    ok((await M(good.json.id, "pending", "approved", op, { origin: "http://evil.example" })).status === 403, "cross-origin moderation is blocked (403)");
    ok((await M(good.json.id, "pending", "played")).status === 409, "pending cannot jump to played (409)");
    ok((await M(good.json.id, "pending", "bogus")).status === 400, "unknown status is 400");
    ok((await M(999999, "pending", "approved")).status === 404, "unknown request is 404");
    ok((await M(good.json.id, undefined, "approved")).status === 400, "moderation without `from` is 400");
    const a1 = await M(good.json.id, "pending", "approved");
    ok(a1.status === 200 && a1.json.request.status === "approved" && a1.json.request.moderated_by === "wop", "operator approves; moderator recorded");
    ok((await M(good.json.id, "approved", "pending")).status === 409, "approved cannot go back to pending (409)");
    ok((await M(good.json.id, "pending", "rejected")).status === 409, "a click on a stale pending row cannot overturn an approval (409)");
    ok((await M(good.json.id, "approved", "played", adm)).status === 200, "admin marks it played");
    ok((await M(good.json.id, "played", "rejected")).status === 409, "played is final (409)");
    // compare-and-set: two operators race on the same pending request
    const race = await P({ song: "Race", clientId: "race" }, { bearer: RQ });
    const [r1, r2] = await Promise.all([M(race.json.id, "pending", "approved"), M(race.json.id, "pending", "rejected", adm)]);
    ok([r1.status, r2.status].sort().join() === "200,409", `concurrent approve/reject: exactly one wins (${r1.status}, ${r2.status})`);

    // ---- audit ----
    const logs = (await call(S.url, "GET", "/api/logs?limit=200", undefined, { cookie: adm })).json.logs as any[];
    ok(logs.some((l) => l.action === "song_request" && l.operator === "website" && l.status === "pending"), "audit: website song_request recorded");
    ok(logs.some((l) => l.action === "request_moderate" && l.operator === "wop" && l.status === "approved"), "audit: operator moderation recorded");

    // ---- admin content CRUD ----
    const C = (m: string, p: string, b?: unknown, cookie = adm) => call(S.url, m, `/api/admin/content${p}`, b, { cookie });
    ok((await C("POST", "/shows", { slug: "x", title: "X" }, op)).status === 403, "content CRUD: operator is 403");
    ok((await C("GET", "/shows", undefined, rj)).status === 403, "content CRUD: rj is 403");
    ok((await call(S.url, "GET", "/api/admin/content/shows")).status === 401, "content CRUD: not signed in is 401");
    ok((await C("GET", "/nothing")).status === 404, "unknown content type is 404");
    const show = await C("POST", "/shows", { slug: "Morning-Mix", title: "Morning Mix", description: "Wake up", schedule_text: "Mon-Fri 08:00-09:00; Sat 21:00-23:00", rj_slug: "dj-ana", category: "Music", social: "Instagram https://instagram.com/mix", id: 1, status: "published", evil: "x" });
    ok(show.status === 201 && show.json.item.slug === "morning-mix" && show.json.item.schedule_text === "Mon-Fri 08:00-09:00; Sat 21:00-23:00", "admin creates a show (slug lower-cased, unknown fields ignored)");
    ok((await C("POST", "/shows", { slug: "morning-mix", title: "dup" })).status === 409, "duplicate slug is 409");
    ok((await C("POST", "/shows", { slug: "bad slug!", title: "x" })).status === 400, "bad slug is 400");
    ok((await C("POST", "/shows", { slug: "no-title" })).status === 400, "missing title is 400");
    ok((await C("POST", "/podcasts", { slug: "p1", title: "P", url: "javascript:alert(1)" })).status === 400, "podcast url must be http(s)");
    ok((await C("POST", "/podcasts", { slug: "p1", title: "Pod", url: "https://example.edu/feed.xml" })).status === 201, "admin creates a podcast");
    ok((await C("POST", "/rjs", { slug: "dj-ana", name: "DJ Ana", bio: "Indie" })).status === 201, "admin creates an RJ");
    const hidden = await C("POST", "/shows", { slug: "secret-show", title: "Hidden", status: "hidden" });
    ok(hidden.status === 201, "admin creates a hidden show");
    ok((await C("PATCH", `/shows/${show.json.item.id}`, { description: "Wake up slowly" })).json.item.description === "Wake up slowly", "admin edits a show");
    ok((await C("PATCH", `/shows/${show.json.item.id}`, {})).status === 400, "empty update is 400");
    ok((await C("PATCH", `/shows/${hidden.json.item.id}`, { slug: "morning-mix" })).status === 409, "renaming onto an existing slug is 409");
    ok((await C("PATCH", "/shows/99999", { title: "x" })).status === 404, "editing a missing item is 404");

    // ---- read endpoint ----
    const R = await call(S.url, "GET", "/api/website/content", undefined, { bearer: RD });
    ok(R.status === 200 && R.headers.get("cache-control") === "no-store", "read endpoint answers 200 with the read token");
    ok(R.json.shows.length === 1 && R.json.shows[0].slug === "morning-mix" && R.json.shows[0].scheduleText === "Mon-Fri 08:00-09:00; Sat 21:00-23:00", "hidden shows are not exposed; published shape includes slug/title/description/scheduleText");
    ok(R.json.rjs[0].name === "DJ Ana" && R.json.podcasts[0].url === "https://example.edu/feed.xml", "RJs and podcasts are listed");
    // session 11: structured fields for the public website, validated on write
    const sh = R.json.shows[0];
    ok(sh.slots.length === 6 && sh.slots[0].day === 0 && sh.slots[4].day === 4 && sh.slots[5].day === 5 && sh.slots[5].start === "21:00" && sh.slots[5].end === "23:00", "read endpoint: schedule text parsed into 5 weekday slots + Saturday");
    ok(sh.rjSlug === "dj-ana" && sh.category === "Music" && sh.social[0].label === "Instagram" && sh.social[0].href === "https://instagram.com/mix", "read endpoint: rjSlug, category and social links");
    for (const [what, b] of [["schedule without times", { schedule_text: "Mon-Fri morning" }], ["unknown day", { schedule_text: "Foo 08:00-09:00" }], ["25:00", { schedule_text: "Mon 25:00-26:00" }], ["start = end", { schedule_text: "Mon 08:00-08:00" }],
      ["javascript: link", { social: "Evil javascript:alert(1)" }], ["link without label", { social: "https://x.example" }], ["bad rj slug", { rj_slug: "Bad Slug!" }]] as const)
      ok((await C("POST", "/shows", { slug: "v-" + Math.random().toString(36).slice(2, 8), title: "V", ...b })).status === 400, `content validation: ${what} is 400`);
    ok((await C("POST", "/podcasts", { slug: "v1", title: "V", published_on: "2026-02-30" })).status === 400 && (await C("POST", "/podcasts", { slug: "v2", title: "V", duration_sec: "12 min" })).status === 400, "content validation: impossible date and non-numeric duration are 400");
    const ep = await C("POST", "/podcasts", { slug: "ep-1", title: "Episode 1", show_slug: "morning-mix", rj_slug: "dj-ana", category: "Campus", published_on: "2026-11-20", duration_sec: "2400", url: "https://cdn.example.edu/ep1.mp3", status: "hidden" });
    ok(ep.status === 201, "admin creates a hidden podcast episode");
    ok(!(await call(S.url, "GET", "/api/website/content", undefined, { bearer: RD })).json.podcasts.some((x: any) => x.slug === "ep-1"), "a hidden episode is not exposed");
    ok((await C("PATCH", `/podcasts/${ep.json.item.id}`, { status: "published" })).status === 200, "admin publishes the episode");
    const pe = (await call(S.url, "GET", "/api/website/content", undefined, { bearer: RD })).json.podcasts.find((x: any) => x.slug === "ep-1");
    ok(pe && pe.showSlug === "morning-mix" && pe.rjSlug === "dj-ana" && pe.publishedOn === "2026-11-20" && pe.durationSec === 2400 && pe.url === "https://cdn.example.edu/ep1.mp3", "read endpoint: episode has show, host, date, duration and audio address");
    const titles = R.json.schedule.map((e: any) => e.title);
    ok(titles.join() === "Web only,Both soon", `schedule: only future web-audible entries, soonest first (${titles.join()})`);
    ok(!JSON.stringify(R.json).includes("SECRET-CREATOR") && !("id" in R.json.shows[0]) && !("created_by" in R.json.schedule[0]), "no internal ids or creator names leak");
    ok((await C("DELETE", `/shows/${hidden.json.item.id}`)).status === 200 && (await C("DELETE", `/shows/${hidden.json.item.id}`)).status === 404, "admin deletes an item (second delete is 404)");
    const logs2 = (await call(S.url, "GET", "/api/logs?limit=200", undefined, { cookie: adm })).json.logs as any[];
    ok(["content_create", "content_update", "content_delete"].every((a) => logs2.some((l) => l.action === a)), "audit: content create/update/delete recorded");

    // ---- retention of song-request personal data (session 11) ----
    const pr = await P({ song: "Erase me", requester_name: "Ira Rao", contact: "ira-erase@example.edu", clientId: "ret-1" }, { bearer: RQ });
    ok(pr.status === 201, "retention: request with contact details accepted");
    const getOne = async (id: number) => ((await call(S.url, "GET", "/api/requests", undefined, { cookie: op })).json.requests as any[]).find((r) => r.id === id);
    ok((await call(S.url, "DELETE", `/api/requests/${pr.json.id}`, undefined, { cookie: rj })).status === 403, "erase now: rj is 403");
    ok((await call(S.url, "DELETE", `/api/requests/${pr.json.id}`, undefined, { cookie: op, headers: { origin: "http://evil.example" } })).status === 403, "erase now: cross-origin is 403");
    ok((await call(S.url, "DELETE", `/api/requests/${pr.json.id}`)).status === 401, "erase now: not signed in is 401");
    ok((await call(S.url, "DELETE", "/api/requests/999999", undefined, { cookie: op })).status === 404, "erase now: unknown request is 404");
    const er = await call(S.url, "DELETE", `/api/requests/${pr.json.id}`, undefined, { cookie: op });
    const after = await getOne(pr.json.id);
    ok(er.status === 200 && er.json.erased === true && after.contact === "" && after.requester_name === "" && after.song === "Erase me" && after.status === "pending", "erase now: contact and name are gone, song and status stay");
    ok((await call(S.url, "DELETE", `/api/requests/${pr.json.id}`, undefined, { cookie: op })).json.erased === false, "erase now: second call reports nothing left to erase");
    const el = (await call(S.url, "GET", "/api/logs?limit=200", undefined, { cookie: adm })).json.logs as any[];
    ok(el.some((l) => l.action === "request_erase") && !JSON.stringify(el).includes("ira-erase@example.edu"), "erase now is logged, and the log never holds the erased data");
    // automatic sweep: the real function, with the clock moved past the 30-day default
    const old = await P({ song: "Old one", requester_name: "Old Person", contact: "old@example.edu", clientId: "ret-2" }, { bearer: RQ });
    const { sweepRequestContacts } = await import("../src/lib/retention");
    const { config: crCfg } = await import("../src/lib/config");
    ok(crCfg.website.contactRetentionDays === 30, "retention default is 30 days");
    ok((await sweepRequestContacts(true, Date.now() + 29 * 86_400_000)) === 0 && (await getOne(old.json.id)).contact === "old@example.edu", "sweep at day 29 erases nothing");
    ok((await sweepRequestContacts(true, Date.now() + 31 * 86_400_000)) >= 1, "sweep at day 31 erases");
    const swept = await getOne(old.json.id);
    ok(swept.contact === "" && swept.requester_name === "" && swept.song === "Old one", "sweep: personal data gone, song kept");
    ok(((await call(S.url, "GET", "/api/logs?limit=200", undefined, { cookie: adm })).json.logs as any[]).some((l) => l.action === "request_retention"), "sweep is logged (count only)");
    await (await import("../src/lib/db")).closeDb();

    // ---- failed-auth rate limit (keeps working tokens working) ----
    let st = 0; for (let i = 0; i < 25; i++) st = (await call(S.url, "GET", "/api/website/content", undefined, { bearer: "y".repeat(40) })).status;
    ok(st === 429, "repeated wrong tokens are rate limited (429)");
    ok((await call(S.url, "GET", "/api/website/content", undefined, { bearer: RD })).status === 200, "the correct token still works while wrong guesses are throttled");

    // ---- unsafe token config stops production start ----
    for (const [name, s] of [["short WEBSITE_REQUESTS_TOKEN", WEAK], ["identical tokens", SAME]] as const) {
      const t0 = Date.now(); while (s.c.exitCode === null && Date.now() - t0 < 20_000) await sleep(200);
      ok(s.c.exitCode !== null && s.c.exitCode !== 0 && /Refusing to start in production/.test(s.out()), `production start with ${name} exits non-zero with the refusal message`);
    }
  } finally { kill(); await sleep(500); }
  await testDb.cleanup();
  await capDb.cleanup();
  console.log(`\n${n} checks passed`);
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); kill(); for (const f of fs.existsSync(tmp) ? fs.readdirSync(tmp).filter((x) => x.startsWith("next-")) : []) console.error(`--- ${f}\n` + fs.readFileSync(path.join(tmp, f), "utf8").slice(-800)); process.exit(1); });
