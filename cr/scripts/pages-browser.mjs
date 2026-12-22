// Schedule, song requests, website content and users pages, clicked in Chromium against a production build with the SIMULATED backend.
// Needs `npm run build` and Playwright: PLAYWRIGHT_MODULE=/opt/npm-tools/node_modules/playwright npm run test:pages:browser
import { spawn, spawnSync } from "node:child_process";
import { startAzuraStub } from "./azura-stub.mjs";
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || "playwright");
const ROOT = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-pages-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0, failed = 0;
const ok = (c, m, info) => { n++; if (c) console.log("ok -", m); else { failed++; console.log("FAIL -", m, info === undefined ? "" : JSON.stringify(info)); } };
const kids = [];
const stop = () => kids.forEach((k) => { try { process.kill(-k.pid, "SIGKILL"); } catch { /* gone */ } });
const port = 6700 + Math.floor(Math.random() * 300), url = `http://127.0.0.1:${port}`;
const PASSWORD = "Correct-horse-battery-1";
const REQ_TOKEN = randomBytes(24).toString("hex"), READ_TOKEN = randomBytes(24).toString("hex");
const azura = await startAzuraStub(); // AzuraCast must look connected, or the "not connected" layer covers every page
const env = { ...process.env, NODE_ENV: "production", DATA_DIR: tmp, DATABASE_URL: process.env.CR_DATABASE_URL || `file:${path.join(tmp, "cr.db")}`,
  SESSION_SECRET: randomBytes(32).toString("hex"), WEBSITE_REQUESTS_TOKEN: REQ_TOKEN, WEBSITE_READ_TOKEN: READ_TOKEN, SEED_DEMO_DATA: "false", AZURACAST_BASE_URL: azura.origin, AZURACAST_STATION_ID: "s", ANNOUNCEMENT_BACKEND: "simulated", TTS_ENGINE: "demo" };
const go = async (page, u) => { await page.goto(u, { waitUntil: "load" }); await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => {}); };
/** Poll until fn() is truthy (fn may be async). Returns the last value. */
const until = async (fn, ms = 10_000) => { const t = Date.now(); let v; while (Date.now() - t < ms) { try { v = await fn(); if (v) return v; } catch { /* retry */ } await sleep(150); } return v; };
const addDays = (ymd, d) => { const t = new Date(`${ymd}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10); };
// Console errors: the only ones allowed are the browser's note for a refused call WE made on purpose. Each is declared with its status code.
const expectedErrors = []; const seenErrors = []; const cspHits = [];
async function newPage(browser, label) {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 950 }, acceptDownloads: true });
  await ctx.addInitScript(() => { window.__csp = []; document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI || "inline"}`)); });
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") seenErrors.push(`${label}: ${m.text()}`); });
  page.on("pageerror", (e) => seenErrors.push(`${label}: pageerror: ${e.message}`));
  page.__label = label; page.__ctx = ctx; return page;
}
const collectCsp = async (page) => { cspHits.push(...(await page.evaluate(() => window.__csp).catch(() => []))); };
const api = (page, p, init) => page.evaluate(async ([p2, i]) => { const r = await fetch(p2, i); return { status: r.status, body: await r.text() }; }, [p, init]);
const json = (method, body) => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
/** A call that must be refused: declares the console error it will cause. */
async function refused(page, want, p, init) { expectedErrors.push(`${page.__label}: ${want}`); const r = await api(page, p, init); return { ...r, good: r.status === want }; }
async function login(page, username) {
  await go(page, `${url}/login`); await page.fill("#username", username); await page.fill("#password", PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click(); await page.waitForURL(`${url}/`, { timeout: 15_000 });
}
const navTo = (page, name) => page.getByRole("navigation", { name: "Main" }).getByRole("link", { name, exact: true }).click();
const sidebar = (page) => page.getByRole("navigation", { name: "Main" }).getByRole("link").allInnerTexts().then((t) => t.map((s) => s.trim()));

const rows = (page, label) => page.locator(`section[aria-label='${label}'] tbody tr`);
const path_ = (page) => new URL(page.url()).pathname;
const open = async (page, name, p) => { await navTo(page, name); await page.waitForURL(`${url}${p}`, { timeout: 10_000 }); };
const shows = (locator, ms = 8000) => locator.first().waitFor({ timeout: ms }).then(() => true, () => false);
const publicContent = async () => (await fetch(`${url}/api/website/content`, { headers: { authorization: `Bearer ${READ_TOKEN}` } })).json();

let browser;
try {
  for (const [u, role] of [["boss", "admin"], ["pageop", "operator"], ["pagerj", "rj"]]) {
    const made = spawnSync("npm", ["run", "create-admin", "--", "--username", u, "--role", role], { cwd: ROOT, env, input: PASSWORD + "\n", encoding: "utf8" });
    ok(made.status === 0, `${role} account '${u}' created`, made.stderr?.slice(-200));
  }
  const log = path.join(tmp, "cr.log"), out = fs.openSync(log, "a");
  kids.push(spawn(path.join(ROOT, "node_modules/.bin/next"), ["start", "-p", String(port), "-H", "127.0.0.1"], { cwd: ROOT, env, detached: true, stdio: ["ignore", out, out] }));
  let up = false; for (let i = 0; i < 100 && !up; i++) { try { up = (await fetch(`${url}/login`)).status === 200; } catch { /* not up */ } if (!up) await sleep(300); }
  ok(up, "control room (production, simulated backend) is up", fs.readFileSync(log, "utf8").slice(-300));
  const wav = path.join(tmp, "clip.wav");
  ok(spawnSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=2", "-ar", "22050", "-ac", "1", wav]).status === 0, "test clip created with ffmpeg");
  browser = await chromium.launch();
  const admin = await newPage(browser, "admin");
  await login(admin, "boss");

  // ---------- 1. schedule ----------
  await open(admin, "Audio library", "/library");
  await admin.fill("#up-title", "Lunch notice"); await admin.setInputFiles("#up-file", wav);
  await admin.getByRole("button", { name: "Upload as draft" }).click();
  await rows(admin, "Announcement library").filter({ hasText: "Lunch notice" }).getByRole("button", { name: "Activate" }).click();
  ok(await shows(rows(admin, "Announcement library").locator(".badge:text-is('active')")), "a clip is uploaded and activated");
  await open(admin, "Schedule", "/schedule");
  ok(await shows(admin.getByText("Nothing scheduled.")), "schedule: empty list says so");
  const add = admin.getByRole("button", { name: "Add to schedule" });
  ok(await add.isDisabled(), "schedule: cannot add without a time");
  await until(async () => (await admin.locator("#s-ann option").count()) === 1);
  const when = new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 16);
  await admin.fill("#s-at", when); await add.click();
  const sched = rows(admin, "Schedule");
  ok(await shows(sched.filter({ hasText: "Lunch notice" })) && (await sched.count()) === 1, "schedule: the entry is listed");
  await sched.first().getByRole("button", { name: "Cancel" }).click();
  ok(await shows(sched.locator(".badge:text-is('cancelled')")), "schedule: Cancel marks it cancelled");
  await admin.fill("#s-at", when); await admin.selectOption("#s-pri", "priority");
  await admin.getByRole("button", { name: /Add priority entry/ }).click();
  const dlg = admin.getByRole("alertdialog");
  ok(await shows(dlg), "schedule: a priority entry asks for confirmation");
  await dlg.getByRole("button", { name: "Cancel" }).click(); await sleep(500);
  ok((await dlg.count()) === 0 && (await sched.count()) === 1, "schedule: cancelling the dialog adds nothing");
  await admin.getByRole("button", { name: /Add priority entry/ }).click();
  await dlg.getByRole("button", { name: "Yes, schedule priority" }).click();
  ok(await shows(sched.locator(".badge:text-is('Priority')")) && (await sched.count()) === 2, "schedule: confirming adds a priority entry");

  // ---------- 2. song requests ----------
  const sent = await fetch(`${url}/api/website/song-requests`, { method: "POST", headers: { authorization: `Bearer ${REQ_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ song: "Test Song <b>x</b>", artist: "Some Artist", name: "Asha", contact: "asha@example.org", message: "for hostel 2" }) });
  ok(sent.ok, "a request arrives from the website endpoint", sent.status);
  await open(admin, "Song requests", "/requests");
  const reqs = rows(admin, "Song requests"), row = reqs.filter({ hasText: "Test Song" });
  ok(await shows(row) && (await row.innerText()).includes("<b>x</b>"), "requests: listed as pending, markup shown as plain text");
  await row.getByRole("button", { name: "Approve" }).click();
  ok(await shows(admin.getByText('No requests with status "pending".')), "requests: an approved request leaves the pending list");
  await admin.selectOption("[aria-label='Filter by status']", "approved");
  ok(await shows(row), "requests: the approved filter shows it");
  await row.getByRole("button", { name: "Mark played" }).click();
  await admin.selectOption("[aria-label='Filter by status']", "");
  ok(await shows(row.locator(".badge:text-is('played')")), "requests: marked played");
  admin.once("dialog", (d) => d.dismiss()); await row.getByRole("button", { name: "Erase contact" }).click(); await sleep(600);
  ok((await row.innerText()).includes("asha@example.org"), "requests: dismissing the erase question keeps the contact");
  admin.once("dialog", (d) => d.accept()); await row.getByRole("button", { name: "Erase contact" }).click();
  ok(await until(async () => !(await row.innerText()).includes("asha@example.org") && (await row.innerText()).includes("anonymous")), "requests: accepting erases name and contact");

  // ---------- 3. website content ----------
  await open(admin, "Website content", "/content");
  const content = rows(admin, "Website content");
  await admin.getByRole("tab", { name: "RJs" }).click(); await admin.getByRole("button", { name: "Add rj" }).click();
  await admin.fill("#c-slug", "asha"); await admin.fill("#c-name", "RJ Asha"); await admin.fill("#c-bio", "Evening host");
  await admin.getByRole("button", { name: "Create" }).click();
  ok(await shows(content.filter({ hasText: "RJ Asha" })), "content: an RJ is created");
  ok((await publicContent()).rjs.some((r) => r.slug === "asha"), "content: the website can read the published RJ");
  await content.filter({ hasText: "RJ Asha" }).getByRole("button", { name: "Hide" }).click();
  ok(await shows(content.locator(".badge:text-is('hidden')")) && !(await publicContent()).rjs.some((r) => r.slug === "asha"), "content: a hidden RJ is not sent to the website");
  await content.filter({ hasText: "RJ Asha" }).getByRole("button", { name: "Publish" }).click();
  ok(await shows(content.locator(".badge:text-is('published')")), "content: published again");
  await content.filter({ hasText: "RJ Asha" }).getByRole("button", { name: "Edit" }).click();
  await admin.fill("#c-name", "RJ Asha Sen"); await admin.getByRole("button", { name: "Save changes" }).click();
  ok(await shows(content.filter({ hasText: "RJ Asha Sen" })), "content: an edit is saved");
  await admin.getByRole("tab", { name: "Shows" }).click();
  ok(await shows(admin.getByTestId("schedule-source-warning")), "content: the Shows tab warns about the AzuraCast schedule");
  await admin.getByRole("button", { name: "Add show" }).click();
  await admin.fill("#c-slug", "evening"); await admin.fill("#c-title", "Evening Show"); await admin.fill("#c-rj_slug", "asha"); await admin.fill("#c-schedule_text", "Mon-Fri 18:00-19:00");
  await admin.getByRole("button", { name: "Create" }).click();
  ok(await shows(content.filter({ hasText: "Evening Show" })), "content: a show is created");
  await admin.getByRole("tab", { name: "Podcasts" }).click();
  await admin.getByRole("button", { name: "Add podcast" }).click();
  await admin.fill("#c-slug", "ep-one"); await admin.fill("#c-title", "Episode One"); await admin.getByRole("button", { name: "Create" }).click();
  ok(await shows(content.filter({ hasText: "Episode One" })), "content: a podcast is created");
  admin.once("dialog", (d) => d.dismiss()); await content.filter({ hasText: "Episode One" }).getByRole("button", { name: "Delete" }).click(); await sleep(600);
  ok((await content.filter({ hasText: "Episode One" }).count()) === 1, "content: dismissing the delete question keeps the item");
  admin.once("dialog", (d) => d.accept()); await content.filter({ hasText: "Episode One" }).getByRole("button", { name: "Delete" }).click();
  ok(await shows(admin.getByText("Nothing here yet.")), "content: accepting deletes it");

  // ---------- 4. users and permissions ----------
  const op = await newPage(browser, "operator");
  await login(op, "pageop");
  await open(op, "Announcements", "/announcements");
  ok(await shows(op.getByTestId("force-denied")), "operator starts without the forced-announcement permission");
  await open(admin, "Users & permissions", "/users");
  ok(await shows(admin.locator("tr[data-user='pagerj']").getByText("Not available for this role")), "users: an RJ cannot be granted it");
  const box = admin.getByLabel("pageop may send forced announcements");
  await box.click();
  ok(await shows(admin.locator("tr[data-user='pageop']").getByText("Allowed", { exact: true })) && (await box.isChecked()), "users: granted to the operator");
  await go(op, `${url}/announcements`);
  ok(await shows(op.getByTestId("force-allowed")), "the operator now holds it");
  await box.click();
  ok(await shows(admin.locator("tr[data-user='pageop']").getByText("Not allowed")), "users: revoked");
  await go(op, `${url}/announcements`);
  ok(await shows(op.getByTestId("force-denied")), "the operator no longer holds it");

  // ---------- 5. what other roles see ----------
  await open(op, "Schedule", "/schedule");
  ok(await shows(rows(op, "Schedule").filter({ hasText: "Lunch notice" })) && (await op.locator("#s-at").count()) === 0 && (await op.locator("section[aria-label='Schedule'] tbody button").count()) === 0, "operator: schedule is read-only");
  ok((await refused(op, 403, "/api/schedule", json("POST", {}))).good, "operator: adding to the schedule is refused (403)");
  await open(op, "Song requests", "/requests");
  await op.selectOption("[aria-label='Filter by status']", "");
  ok(await shows(rows(op, "Song requests").filter({ hasText: "Test Song" })), "operator: sees song requests");
  for (const p of ["/content", "/users"]) { await go(op, `${url}${p}`); ok(path_(op) !== p, `operator: ${p} sends them away`, op.url()); }
  ok((await refused(op, 403, "/api/users", {})).good, "operator: the user list is refused (403)");
  const rj = await newPage(browser, "rj");
  await login(rj, "pagerj");
  for (const p of ["/content", "/users", "/requests"]) { await go(rj, `${url}${p}`); ok(path_(rj) !== p, `rj: ${p} sends them away`, rj.url()); }
  ok((await refused(rj, 403, "/api/requests", {})).good, "rj: song requests are refused (403)");
  await collectCsp(admin); await collectCsp(op); await collectCsp(rj);
  // ---------- 10. console errors and CSP ----------
  const code = (s) => /status of (\d{3})/.exec(s)?.[1];
  const seenCodes = seenErrors.map((s) => `${s.split(":")[0]}: ${code(s) ?? "OTHER"}`).sort();
  const wantCodes = [...expectedErrors].sort();
  ok(JSON.stringify(seenCodes) === JSON.stringify(wantCodes), "the only console errors are the browser's notes for the refused calls made on purpose", { seen: seenErrors, expected: wantCodes });
  ok(cspHits.length === 0, "no Content-Security-Policy violation on any page", cspHits);
  await browser.close(); browser = null;
} catch (e) {
  ok(false, "test aborted: " + (e && e.stack ? e.stack.split("\n").slice(0, 4).join(" / ") : e));
  console.log("seen console errors:", seenErrors);
  try { console.log("server log tail:", fs.readFileSync(path.join(tmp, "cr.log"), "utf8").slice(-600)); } catch { /* none */ }
} finally {
  if (browser) await browser.close().catch(() => {});
  stop(); await sleep(300);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
}
console.log(`\n${n - failed} passed, ${failed} failed (${n} checks)`);
process.exit(failed ? 1 : 0);
