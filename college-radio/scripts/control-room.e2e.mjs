// Both apps together: (1) a browser submits the website's form and an operator sees it on the Control Room's /requests page; (2) an admin creates an RJ and a show
// on the Control Room's /content page and the website shows them, hiding removes them, and with the Control Room stopped the website keeps serving the last data with a banner.
// The website's CONTROL_ROOM_READ_KEY is the Control Room's WEBSITE_READ_TOKEN; its requests key (CONTROL_ROOM_API_KEY) is a different token.
// Needs both projects built (CONTROL_ROOM_DIR, default ../cr) and Playwright with Chromium. Run: npm run test:control-room
// Uses a throwaway SQLite database, or CR_DATABASE_URL (an EMPTY PostgreSQL database). Announcements stay SIMULATED.
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || "playwright");
const CR = path.resolve(process.env.CONTROL_ROOM_DIR || "../cr");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "both-"));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0, failed = 0;
const ok = (c, m, info) => { n++; if (c) console.log("ok -", m); else { failed++; console.log("FAIL -", m, info === undefined ? "" : JSON.stringify(info)); } };
const kids = [];
const stop = () => kids.forEach(k => { try { process.kill(-k.pid, "SIGKILL"); } catch { /* gone */ } });
const base = 5600 + Math.floor(Math.random() * 300), crUrl = `http://127.0.0.1:${base}`, siteUrl = `http://127.0.0.1:${base + 1}`;
const TOKEN = randomBytes(32).toString("hex"), READ = randomBytes(32).toString("hex"), PASSWORD = "Correct-horse-battery-1";
const crEnv = { ...process.env, NODE_ENV: "production", DATA_DIR: tmp, DATABASE_URL: process.env.CR_DATABASE_URL || `file:${path.join(tmp, "cr.db")}`,
  SESSION_SECRET: randomBytes(32).toString("hex"), WEBSITE_REQUESTS_TOKEN: TOKEN, WEBSITE_READ_TOKEN: READ, SEED_DEMO_DATA: "false", ANNOUNCEMENT_BACKEND: "simulated" };

async function serve(dir, port, env, probe) {
  const log = path.join(tmp, `${port}.log`), out = fs.openSync(log, "a");
  kids.push(spawn(path.join(dir, "node_modules/.bin/next"), ["start", "-p", String(port), "-H", "127.0.0.1"], { cwd: dir, env, detached: true, stdio: ["ignore", out, out] }));
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://127.0.0.1:${port}${probe}`)).status === 200) return () => fs.readFileSync(log, "utf8"); } catch { /* not up */ } await sleep(300); }
  throw new Error(`${dir} did not start: ${fs.readFileSync(log, "utf8")}`);
}

let browser;
try {
  const made = spawnSync("npm", ["run", "create-admin", "--", "--username", "e2eboss", "--role", "admin"], { cwd: CR, env: crEnv, input: PASSWORD + "\n", encoding: "utf8" });
  ok(made.status === 0, "control room administrator created", made.stderr);
  const crLog = await serve(CR, base, crEnv, "/login");
  const siteLog = await serve(process.cwd(), base + 1, { ...process.env, NODE_ENV: "production", CONTROL_ROOM_API_URL: `${crUrl}/api/website`, CONTROL_ROOM_API_KEY: TOKEN, CONTROL_ROOM_READ_KEY: READ, CONTENT_CACHE_SECONDS: "2", CONTENT_STALE_SECONDS: "600", TRUST_PROXY: "false", DEMO_DATA_DIR: path.join(tmp, "site"), NEXT_PUBLIC_SITE_URL: siteUrl }, "/request");

  browser = await chromium.launch();
  const visitor = await (await browser.newContext()).newPage();
  const title = `E2E Anthem ${randomBytes(3).toString("hex")}`;
  await visitor.goto(`${siteUrl}/request`, { waitUntil: "networkidle" });
  await visitor.fill("#name", "Priya");
  await visitor.fill("#title", title);
  await visitor.fill("#artist", "The Testers");
  await visitor.fill("#message", "For hostel block C <script>alert(1)</script>");
  await visitor.fill("#email", "priya@example.edu");
  await visitor.getByRole("button", { name: "Send request" }).click();
  await visitor.getByText("Request received.").waitFor({ timeout: 10_000 });
  ok(true, "website form reports the request as received (not demo mode)");
  ok(!fs.existsSync(path.join(tmp, "site", "requests.json")), "nothing went to the website's demo store");

  const staff = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  let dialog = false; staff.on("dialog", d => { dialog = true; void d.dismiss(); });
  await staff.goto(`${crUrl}/login`, { waitUntil: "networkidle" });
  await staff.fill("#username", "e2eboss");
  await staff.fill("#password", PASSWORD);
  await staff.getByRole("button", { name: "Sign in" }).click();
  await staff.waitForURL(`${crUrl}/`);
  await staff.goto(`${crUrl}/requests`, { waitUntil: "networkidle" });
  await staff.getByText(title).waitFor({ timeout: 10_000 });
  const text = await staff.locator("main").innerText();
  ok(text.includes(title) && text.includes("The Testers") && text.includes("Priya"), "the request appears on the control room /requests page");
  ok(text.includes("priya@example.edu") && text.includes("For hostel block C"), "message and contact are shown to the moderator");
  ok(!dialog && !text.includes("<script>"), "markup in the message did not run and was stripped by the website");
  if (process.env.SCREENSHOT) await staff.screenshot({ path: process.env.SCREENSHOT, fullPage: true });
  await staff.getByRole("button", { name: /approve/i }).first().click();
  await sleep(1500);
  const rows = await staff.evaluate(async () => (await (await fetch("/api/requests")).json()).requests);
  ok(rows.length === 1 && rows[0].status === "approved" && rows[0].song === title, "the operator can approve it", rows);
  ok(!/priya@example\.edu/.test(crLog() + siteLog()) && !(crLog() + siteLog()).includes(TOKEN), "neither server logged the contact address or the token");

  // ---- (2) content: Control Room /content page -> website ----
  const siteGet = async p => { const r = await fetch(`${siteUrl}${p}`); return { status: r.status, body: (await r.text()).replace(/<!-- -->/g, "") }; };
  const until = async (fn, ms = 20_000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return null; await sleep(400); } };
  const crGet = (p, tok) => fetch(`${crUrl}/api/website${p}`, { headers: { Authorization: `Bearer ${tok}` } });
  ok((await crGet("/content", READ)).status === 200 && (await crGet("/content", TOKEN)).status === 401, "the read key reads /content; the requests key cannot");
  ok((await fetch(`${crUrl}/api/website/public/song-requests`, { method: "POST", headers: { Authorization: `Bearer ${READ}`, "Content-Type": "application/json" }, body: JSON.stringify({ title: "x", artist: "y" }) })).status === 401, "the read key cannot post song requests");
  const empty = await siteGet("/shows/e2e-live");
  ok(empty.status === 404, "an empty Control Room database: the show does not exist on the website yet (404)", empty.status);
  const emptyHome = await siteGet("/");
  ok(!/data-content-source="sample"/.test(emptyHome.body), "with the Control Room connected the website is not in sample mode, even with no content yet");
  await staff.goto(`${crUrl}/content`, { waitUntil: "networkidle" });
  await staff.getByRole("tab", { name: "RJs" }).click();
  await staff.getByRole("button", { name: /Add rj/ }).click();
  await staff.fill("#c-slug", "e2e-rj"); await staff.fill("#c-name", "Ravi Live"); await staff.fill("#c-bio", "Made on the control room page"); await staff.fill("#c-social", "Instagram https://instagram.com/ravi");
  await staff.getByRole("button", { name: "Create" }).click(); await staff.getByText("e2e-rj").first().waitFor({ timeout: 10_000 });
  await staff.getByRole("tab", { name: "Shows" }).click();
  await staff.getByRole("button", { name: /Add show/ }).click();
  await staff.fill("#c-slug", "e2e-live"); await staff.fill("#c-title", "Live From The Panel"); await staff.fill("#c-rj_slug", "e2e-rj"); await staff.fill("#c-category", "Talk");
  await staff.fill("#c-schedule_text", "Wed 10:00-11:00; Sat 21:00-23:00"); await staff.fill("#c-description", "A show an admin created in the control room.");
  await staff.fill("#c-social", "Podcast https://example.org/pod");
  await staff.getByRole("button", { name: "Create" }).click(); await staff.getByText("e2e-live").first().waitFor({ timeout: 10_000 });
  const shown = await until(async () => { const r = await siteGet("/shows/e2e-live"); return r.status === 200 ? r : null; });
  ok(!!shown && shown.body.includes("Live From The Panel") && shown.body.includes("A show an admin created") && shown.body.includes("Wednesday, 10:00 AM to 11:00 AM") && shown.body.includes("Saturday, 9:00 PM to 11:00 PM") && shown.body.includes("Podcast"), "a show created on the /content page appears on the website with its text, both slots and its link", shown?.status);
  const rjPage = await siteGet("/rjs/e2e-rj");
  ok(rjPage.status === 200 && rjPage.body.includes("Ravi Live") && rjPage.body.includes("Live From The Panel"), "the RJ created there appears too, linked to the show");
  const sched = await (await browser.newContext()).newPage();
  await sched.goto(`${siteUrl}/schedule`, { waitUntil: "networkidle" }); await sched.getByRole("button", { name: "Saturday" }).click();
  ok(await sched.getByText("Live From The Panel").first().isVisible() && await sched.getByText("9:00 PM to 11:00 PM").isVisible(), "the website's schedule tab shows the show's Saturday slot");
  await sched.close();
  const row = () => staff.locator("tr", { hasText: "e2e-live" });
  await row().getByRole("button", { name: "Hide" }).click(); await row().getByText("hidden").waitFor({ timeout: 10_000 });
  const gone = await until(async () => (await siteGet("/shows/e2e-live")).status === 404);
  ok(!!gone, "hiding the show in the Control Room makes it disappear from the website (404)");
  const sched2 = await siteGet("/rjs/e2e-rj");
  ok(sched2.status === 200 && !sched2.body.includes("Live From The Panel"), "the RJ page no longer lists the hidden show");
  await row().getByRole("button", { name: "Publish" }).click(); await row().getByText("published").waitFor({ timeout: 10_000 });
  const back = await until(async () => (await siteGet("/shows/e2e-live")).status === 200);
  ok(!!back, "publishing it again brings it back");
  const before = await siteGet("/");
  ok(!/data-content-source/.test(before.body), "no banner while the Control Room is up");
  process.kill(-kids[0].pid, "SIGKILL"); await sleep(300);
  const stale = await until(async () => { const r = await siteGet("/"); return /data-content-source="stale"/.test(r.body) ? r : null; }, 15_000);
  const still = await siteGet("/shows/e2e-live");
  ok(!!stale && /last saved shows/.test(stale.body), "Control Room stopped: the website shows the stale banner");
  ok(still.status === 200 && still.body.includes("Live From The Panel"), "Control Room stopped: the website still serves the last data");
  const all = crLog() + siteLog();
  ok(!all.includes(READ) && !all.includes(TOKEN), "neither server logged the read key or the requests key");
} catch (e) { failed++; console.error(e); }
finally { await browser?.close(); stop(); await sleep(300); fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(failed ? `${failed} of ${n} checks FAILED` : `all ${n} two-app checks passed`);
process.exit(failed ? 1 : 0);
