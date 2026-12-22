// The library tools in a real browser (Chromium), against a production build with the SIMULATED backend: nothing is broadcast.
// Needs `npm run build` and Playwright: PLAYWRIGHT_MODULE=/opt/npm-tools/node_modules/playwright npm run test:library:browser
// Covers, clicked through the pages themselves: library search and category filter; expiry date (set it, an expired clip is marked and refused);
// destination presets (save, change, use when sending, delete); pronunciation dictionary with the spoken-text preview and the generated preview;
// audit CSV download with filters applied (and a formula-neutralised cell); quiet dates and event days (add, refuse a past date, remove).
// Then what an operator and an RJ (non-administrators) see and cannot do. Fails on any console error that was not a deliberate refused call,
// and on any CSP violation. Never touches a real PA: the backend is simulated.
import { spawn, spawnSync } from "node:child_process";
import { startAzuraStub } from "./azura-stub.mjs";
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || "playwright");
const ROOT = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-lib-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0, failed = 0;
const ok = (c, m, info) => { n++; if (c) console.log("ok -", m); else { failed++; console.log("FAIL -", m, info === undefined ? "" : JSON.stringify(info)); } };
const kids = [];
const stop = () => kids.forEach((k) => { try { process.kill(-k.pid, "SIGKILL"); } catch { /* gone */ } });
const port = 6300 + Math.floor(Math.random() * 300), url = `http://127.0.0.1:${port}`;
const PASSWORD = "Correct-horse-battery-1";
const azura = await startAzuraStub(); // AzuraCast must look connected, or the "not connected" layer covers every page
const env = { ...process.env, NODE_ENV: "production", DATA_DIR: tmp, DATABASE_URL: process.env.CR_DATABASE_URL || `file:${path.join(tmp, "cr.db")}`,
  SESSION_SECRET: randomBytes(32).toString("hex"), WEBSITE_REQUESTS_TOKEN: "", WEBSITE_READ_TOKEN: "", SEED_DEMO_DATA: "false", AZURACAST_BASE_URL: azura.origin, AZURACAST_STATION_ID: "s", ANNOUNCEMENT_BACKEND: "simulated", TTS_ENGINE: "demo" };
const go = async (page, u) => { await page.goto(u, { waitUntil: "load" }); await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => {}); };
/** Poll until fn() is truthy (fn may be async). Returns the last value. */
const until = async (fn, ms = 10_000) => { const t = Date.now(); let v; while (Date.now() - t < ms) { try { v = await fn(); if (v) return v; } catch { /* retry */ } await sleep(150); } return v; };
const addDays = (ymd, d) => { const t = new Date(`${ymd}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10); };
/** Minimal CSV reader for our own export: every cell quoted, quotes doubled, rows end with CRLF. */
const parseCsv = (s) => { const rows = []; let row = [], cell = "", q = false; s = s.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) { const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true; else if (c === ",") { row.push(cell); cell = ""; } else if (c === "\r") { /* skip */ } else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; } else cell += c; }
  if (cell || row.length) { row.push(cell); rows.push(row); } return rows; };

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
const libRows = (page) => page.locator("section[aria-label='Announcement library'] tbody tr");
const libTitles = async (page) => (await libRows(page).locator("td:first-child .font-medium").allInnerTexts()).map((s) => s.trim());

let browser;
try {
  for (const [u, role] of [["libboss", "admin"], ["libop", "operator"], ["librj", "rj"]]) {
    const made = spawnSync("npm", ["run", "create-admin", "--", "--username", u, "--role", role], { cwd: ROOT, env, input: PASSWORD + "\n", encoding: "utf8" });
    ok(made.status === 0, `${role} account '${u}' created`, made.stderr?.slice(-200));
  }
  const log = path.join(tmp, "cr.log"), out = fs.openSync(log, "a");
  kids.push(spawn(path.join(ROOT, "node_modules/.bin/next"), ["start", "-p", String(port), "-H", "127.0.0.1"], { cwd: ROOT, env, detached: true, stdio: ["ignore", out, out] }));
  let up = false; for (let i = 0; i < 100 && !up; i++) { try { up = (await fetch(`${url}/login`)).status === 200; } catch { /* not up */ } if (!up) await sleep(300); }
  ok(up, "control room (production, simulated backend) is up", fs.readFileSync(log, "utf8").slice(-300));
  const wav = path.join(tmp, "clip.wav");
  ok(spawnSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=2", "-ar", "22050", "-ac", "1", wav], { encoding: "utf8" }).status === 0, "test clip created with ffmpeg");

  browser = await chromium.launch();
  const admin = await newPage(browser, "admin");
  await login(admin, "libboss");

  // ---------- 1. library: upload through the page, search, category filter ----------
  await navTo(admin, "Audio library"); await admin.waitForURL(`${url}/library`, { timeout: 10_000 });
  await admin.getByRole("heading", { name: "Audio library" }).waitFor({ timeout: 10_000 });   // the route skeleton shows first
  ok(await admin.getByRole("heading", { name: "Audio library" }).isVisible(), "the sidebar link 'Audio library' opens the page");
  ok(await admin.getByText("The library is empty.").isVisible(), "an empty library says so");
  const CLIPS = [["Canteen closing notice", "Campus notice", "canteen shutters come down at nine"], ["Exam hall reminder", "Academic", "bring your hall ticket"],
    ["Fire drill notice", "Safety", "assemble at the north gate"], ["=SUM(1+1) giveaway", "Sponsor", "sponsor message"]];
  for (const [title, cat, desc] of CLIPS) {
    await admin.fill("#up-title", title); await admin.selectOption("#up-cat", cat); await admin.fill("#up-desc", desc); await admin.setInputFiles("#up-file", wav);
    await admin.getByRole("button", { name: "Upload as draft" }).click();
    await admin.getByText("Uploaded as a draft").first().waitFor({ timeout: 10_000 });
    await until(async () => (await libTitles(admin)).includes(title));
  }
  ok((await libTitles(admin)).length === 4, "four clips uploaded through the page are listed", await libTitles(admin));
  ok((await libRows(admin).locator(".badge:text-is('draft')").count()) === 4, "all four start as drafts");
  for (const [title] of CLIPS) {
    await libRows(admin).filter({ hasText: title }).getByRole("button", { name: "Activate" }).click();
    await until(async () => (await libRows(admin).filter({ hasText: title }).locator(".badge:text-is('active')").count()) === 1);
  }
  ok((await libRows(admin).locator(".badge:text-is('active')").count()) === 4, "Activate turns each draft into an active clip");

  await admin.fill("#lib-q", "canteen");
  ok(await until(async () => JSON.stringify(await libTitles(admin)) === JSON.stringify(["Canteen closing notice"])), "search 'canteen' (title) shows only the canteen clip", await libTitles(admin));
  await admin.fill("#lib-q", "HALL TICKET");
  ok(await until(async () => JSON.stringify(await libTitles(admin)) === JSON.stringify(["Exam hall reminder"])), "search matches the description, ignoring capitals", await libTitles(admin));
  await admin.fill("#lib-q", "zzzz-nothing");
  ok(await admin.getByText("No announcement matches these filters.").waitFor({ timeout: 8000 }).then(() => true, () => false), "a search with no match says so");
  await admin.fill("#lib-q", "");
  ok(await until(async () => (await libTitles(admin)).length === 4), "clearing the search brings all four back");
  await admin.selectOption("#lib-cat", "Safety");
  ok(await until(async () => JSON.stringify(await libTitles(admin)) === JSON.stringify(["Fire drill notice"])), "category filter 'Safety' shows only the fire drill clip", await libTitles(admin));
  await admin.fill("#lib-q", "canteen");
  ok(await admin.getByText("No announcement matches these filters.").waitFor({ timeout: 8000 }).then(() => true, () => false), "search and category combine (canteen is not in Safety)");
  await admin.getByRole("button", { name: "Clear", exact: true }).click();
  ok(await until(async () => (await libTitles(admin)).length === 4) && (await admin.inputValue("#lib-q")) === "" && (await admin.inputValue("#lib-cat")) === "", "Clear resets the search and the category");
  await admin.selectOption("#lib-st", "draft");
  ok(await admin.getByText("No announcement matches these filters.").waitFor({ timeout: 8000 }).then(() => true, () => false), "status filter 'draft' shows nothing (all four are active)");
  await admin.getByRole("button", { name: "Clear", exact: true }).click(); await until(async () => (await libTitles(admin)).length === 4);

  // ---------- 2. expiry date ----------
  const head = await admin.locator("section[aria-label='Announcement library'] .panel-h").first().innerText();
  const today = /today is (\d{4}-\d{2}-\d{2})/.exec(head)?.[1];
  ok(!!today && /expiry dates are in [A-Za-z_]+\/[A-Za-z_]+/.test(head), "the library header shows the station time zone and today's date", head);
  const yesterday = addDays(today, -1);
  const fire = libRows(admin).filter({ hasText: "Fire drill notice" });
  ok((await fire.getByTestId("expired-badge").count()) === 0, "a clip with no expiry date is not marked expired");
  await admin.getByLabel("Last day for Fire drill notice").fill(yesterday); await admin.getByLabel("Last day for Fire drill notice").blur();
  await admin.getByText(`Fire drill notice: expires after ${yesterday}`).waitFor({ timeout: 8000 });
  ok(await until(async () => (await fire.getByTestId("expired-badge").count()) === 1), "setting yesterday as the last day marks the clip 'expired'");
  ok((await libRows(admin).getByTestId("expired-badge").count()) === 1, "only that clip is marked expired");
  // refused: not offered on the Announcements page, and the server refuses it even when asked directly
  await navTo(admin, "Announcements"); await admin.waitForURL(`${url}/announcements`, { timeout: 10_000 });
  await admin.locator("#ann").waitFor({ timeout: 10_000 });
  await until(async () => !(await admin.locator("#ann option").allInnerTexts()).some((t) => /No active announcements/.test(t)));   // wait for the list to load
  const offered = await admin.locator("#ann option").allInnerTexts();
  ok(offered.length === 3 && !offered.some((t) => /Fire drill/.test(t)) && offered.some((t) => /Exam hall/.test(t)), "the expired clip is not offered to operators; the other three are", offered);
  const lib = await api(admin, "/api/announcements?q=Fire", {}); const fireId = JSON.parse(lib.body).announcements[0].id;
  const exp409 = await refused(admin, 409, "/api/queue", json("POST", { announcementId: fireId, destination: "BOTH", priority: "normal", confirmed: false }));
  ok(exp409.good && /expired after .* and cannot be played/.test(exp409.body), "sending the expired clip is refused by the server (409) with a plain message", exp409);
  // the last day itself still plays: today as the last day clears the badge
  await navTo(admin, "Audio library"); await admin.waitForURL(`${url}/library`, { timeout: 10_000 });
  await until(async () => (await libRows(admin).count()) === 4);
  await admin.getByLabel("Last day for Fire drill notice").fill(today); await admin.getByLabel("Last day for Fire drill notice").blur();
  await admin.getByText(`Fire drill notice: expires after ${today}`).waitFor({ timeout: 8000 });
  ok(await until(async () => (await libRows(admin).getByTestId("expired-badge").count()) === 0), "today as the last day is NOT expired (the expiry date is the last day it may play)");
  const oldBox = await admin.getByLabel("Last day for Fire drill notice").elementHandle();
  await admin.getByLabel("Last day for Fire drill notice").fill(""); await admin.getByLabel("Last day for Fire drill notice").blur();
  await admin.getByText("Fire drill notice: no expiry").waitFor({ timeout: 8000 });
  ok(await until(async () => !(await oldBox.evaluate((e) => e.isConnected))), "clearing the date removes the expiry");
  await admin.getByLabel("Last day for Fire drill notice").fill(yesterday); await admin.getByLabel("Last day for Fire drill notice").blur();
  await admin.getByText(`Fire drill notice: expires after ${yesterday}`).waitFor({ timeout: 8000 });
  await until(async () => (await libRows(admin).getByTestId("expired-badge").count()) === 1);   // the list itself, not only the message (an earlier one reads the same)

  // ---------- 3. destination presets ----------
  await navTo(admin, "Announcements"); await admin.waitForURL(`${url}/announcements`, { timeout: 10_000 });
  const presetsPanel = admin.locator("section[aria-label='Destination presets']");
  await presetsPanel.getByText("No presets yet.").waitFor({ timeout: 8000 });
  ok(await presetsPanel.getByText(/never carries priority/).isVisible(), "the presets panel says a preset never carries priority");
  ok(await presetsPanel.getByRole("button", { name: "Save preset" }).isDisabled(), "Save preset is disabled until a name is typed");
  await admin.fill("#pr-name", "Hostel speakers"); await admin.selectOption("#pr-dest", "PA_ONLY");
  await presetsPanel.getByRole("button", { name: "Save preset" }).click();
  await admin.getByText("Preset saved").first().waitFor({ timeout: 8000 });
  ok(await until(async () => await presetsPanel.getByText("Hostel speakers", { exact: true }).isVisible()) && (await admin.inputValue("#pr-name")) === "", "the preset is saved, listed, and the name box is cleared");
  const pdest = presetsPanel.getByLabel("Destination of preset Hostel speakers");
  ok((await pdest.inputValue()) === "PA_ONLY", "the saved preset holds the destination PA only");
  await pdest.selectOption("WEB_ONLY"); await admin.getByText('Preset "Hostel speakers" updated').first().waitFor({ timeout: 8000 });
  ok(await until(async () => (await pdest.inputValue()) === "WEB_ONLY"), "a preset's destination can be changed (the list shows Web radio only)");
  const toast = await admin.getByText('Preset "Hostel speakers" updated').count();
  await pdest.selectOption("PA_ONLY"); await until(async () => (await admin.getByText('Preset "Hostel speakers" updated').count()) > toast || true, 500);
  ok(await until(async () => (await pdest.inputValue()) === "PA_ONLY"), "and changed back to PA only");
  // use it when sending
  // a change made on this page reaches the Trigger panel at once (well inside its 30 s poll)
  await until(async () => (await admin.locator("#preset option").count()) === 2, 3000);
  ok((await admin.locator("#preset option").allInnerTexts()).some((t) => /Hostel speakers \(PA only\)/.test(t)), "the Trigger panel offers 'Hostel speakers (PA only)'");
  await admin.selectOption("#ann", { label: "Exam hall reminder (Academic)" });
  await admin.selectOption("#preset", { label: "Hostel speakers (PA only)" });
  if (process.env.LB_DEBUG) { console.log("DEBUG url", admin.url(), "radios", await admin.locator("[role=radio]").count(), "groups", await admin.locator("[role=radiogroup]").count(), "fieldsets", await admin.locator("fieldset").count()); console.log("DEBUG body", (await admin.locator("section[aria-label='Trigger announcement']").innerText()).slice(0, 900)); }
  const radio = (t) => admin.locator("section[aria-label=\"Trigger announcement\"] [role=radio]").filter({ hasText: t });
  ok((await radio("PA ONLY").getAttribute("aria-checked")) === "true" && (await radio("BOTH").getAttribute("aria-checked")) === "false", "choosing the preset selects the destination PA ONLY", await admin.locator("[role=radio]").evaluateAll((e) => e.map((x) => x.textContent + "=" + x.getAttribute("aria-checked"))));
  ok((await admin.getByRole("button", { name: "Queue announcement" }).isEnabled()), "priority stays 'normal': the button says Queue announcement, not Send priority");
  await admin.getByRole("button", { name: "Queue announcement" }).click();
  await admin.getByText(/Queued "Exam hall reminder" for PA only \(not connected to the broadcast system: nothing is broadcast\)/).first().waitFor({ timeout: 8000 });
  ok(true, "sending with the preset queues the clip for PA only, marked simulated");
  const q = JSON.parse((await api(admin, "/api/queue", {})).body);
  ok(JSON.stringify(q).includes("PA_ONLY") && /Exam hall reminder/.test(JSON.stringify(q)), "the queue holds that clip with destination PA_ONLY");
  const dup = await admin.evaluate(async () => (await fetch("/api/presets")).status);
  ok(dup === 200, "the presets list is readable by the signed-in administrator");

  // ---------- 4. pronunciation dictionary with preview ----------
  await navTo(admin, "Text-to-speech"); await admin.waitForURL(`${url}/tts`, { timeout: 10_000 });
  const dict = admin.locator("section[aria-label='Pronunciation dictionary']");
  await dict.getByText("No entries yet.").waitFor({ timeout: 8000 });
  await admin.fill("#tts-text", "Welcome NCC cadets to the hall. ncc parade at nine. NCCX is different.");
  await admin.getByRole("button", { name: "Show spoken text" }).click();
  await admin.getByTestId("spoken-text").waitFor({ timeout: 8000 });
  ok(/No dictionary entry matched/.test(await admin.getByTestId("spoken-text").innerText()), "with an empty dictionary the preview says no entry matched");
  ok(await dict.getByRole("button", { name: "Add or replace" }).isDisabled(), "Add or replace is disabled until both boxes are filled");
  await admin.fill("#pd-word", "NCC"); await admin.fill("#pd-spoken", "N C C");
  await dict.getByRole("button", { name: "Add or replace" }).click();
  await admin.getByText("Saved", { exact: true }).first().waitFor({ timeout: 8000 });
  ok(await until(async () => (await dict.getByText("N C C", { exact: true }).isVisible()) && /^Pronunciation dictionary\s*1 \/ \d+/.test((await dict.locator(".panel-h").innerText()).trim())), "the entry is listed (the word is stored in lower case: ncc → N C C) and the counter says 1", await dict.locator("ul").first().innerText());
  await admin.getByRole("button", { name: "Show spoken text" }).click();
  await until(async () => /N C C/.test(await admin.getByTestId("spoken-text").innerText()));
  const sp = await admin.getByTestId("spoken-text").innerText();
  ok(/Welcome N C C cadets to the hall\. N C C parade at nine\. NCCX is different\./.test(sp), "whole words are replaced, ignoring capitals; 'NCCX' is left alone", sp);
  ok(/ncc → N C C \(×2\)/.test(sp), "the preview lists what matched (ncc → N C C, twice; the dictionary stores words in lower case)", sp);
  await admin.getByLabel("Apply the pronunciation dictionary").uncheck();
  await admin.getByRole("button", { name: "Show spoken text" }).click();
  await until(async () => /dictionary switched off/.test(await admin.getByTestId("spoken-text").innerText()));
  ok(/Welcome NCC cadets/.test(await admin.getByTestId("spoken-text").innerText()), "with the dictionary switched off the text is used as written");
  await admin.getByLabel("Apply the pronunciation dictionary").check();
  await admin.getByRole("button", { name: "Generate preview" }).click();
  await admin.locator("audio").first().waitFor({ timeout: 15_000 });
  ok(await admin.getByText(/demo tone, not spoken text/).isVisible(), "Generate preview makes an audio preview, labelled as a demo tone (simulated engine)");
  ok(/Spoken as: Welcome N C C cadets/.test(await admin.getByText(/^Spoken as:/).innerText()), "the generated preview shows the text it spoke, with the dictionary applied");
  const prevSrc = await admin.locator("audio").first().getAttribute("src");
  const aud = await admin.evaluate(async (s) => { const r = await fetch(s); return { status: r.status, type: r.headers.get("content-type"), bytes: (await r.arrayBuffer()).byteLength }; }, prevSrc);
  ok(aud.status === 200 && /audio/.test(aud.type ?? "") && aud.bytes > 1000, "the preview audio is served to the signed-in page", aud);

  // ---------- 5. quiet dates and event days ----------
  await navTo(admin, "Random announcements"); await admin.waitForURL(`${url}/random`, { timeout: 10_000 });
  const dates = admin.locator("section[aria-label='Quiet dates and event days']");
  await dates.getByText(/today is \d{4}/).waitFor({ timeout: 8000 });
  ok((await dates.getByText("None.").count()) === 2, "both lists start empty ('None.')");
  ok(await dates.getByRole("button", { name: "Add", exact: true }).isDisabled() && await dates.getByRole("button", { name: "Save event day" }).isDisabled(), "Add and Save event day are disabled until a date (and a clip) is chosen");
  const quietDay = addDays(today, 3), eventDay = addDays(today, 5);
  await dates.getByLabel("Quiet date", { exact: true }).fill(quietDay); await dates.getByLabel("Note for the quiet date").fill("Founders Day holiday");
  await dates.getByRole("button", { name: "Add", exact: true }).click();
  await admin.getByText("Quiet date saved").first().waitFor({ timeout: 8000 });
  ok(await until(async () => await dates.getByText(quietDay).isVisible() && await dates.getByText("Founders Day holiday").isVisible()), "the quiet date is listed with its note");
  await dates.getByLabel("Event day", { exact: true }).fill(eventDay);
  await dates.getByLabel("Canteen closing notice").check();
  ok(await dates.getByRole("button", { name: "Save event day" }).isEnabled(), "Save event day is enabled once a date and a clip are chosen");
  await dates.getByRole("button", { name: "Save event day" }).click();
  await admin.getByText("Event day saved").first().waitFor({ timeout: 8000 });
  ok(await until(async () => await dates.getByText(eventDay).isVisible() && await dates.locator("li", { hasText: eventDay }).getByText("Canteen closing notice").isVisible()), "the event day is listed with its clip");
  // a past date is refused by the server even though the box lets you type it
  expectedErrors.push("admin: 400");
  await dates.getByLabel("Quiet date", { exact: true }).fill(addDays(today, -2));
  await dates.getByRole("button", { name: "Add", exact: true }).click();
  await admin.getByText(/is in the past/).first().waitFor({ timeout: 8000 });
  ok(!(await dates.getByText(addDays(today, -2)).count()), "a quiet date in the past is refused with a message and not saved");
  const dj = JSON.parse((await api(admin, "/api/random/dates", {})).body);
  ok(dj.quiet.length === 1 && dj.events.length === 1 && dj.events[0].clips[0].title === "Canteen closing notice", "the server holds exactly one quiet date and one event day", dj);

  // ---------- 6. audit log, filters, CSV download ----------
  await navTo(admin, "Activity log"); await admin.waitForURL(`${url}/logs`, { timeout: 10_000 });
  const logSection = admin.locator("section[aria-label='Activity log']");
  const logRows = () => logSection.locator("tbody tr");
  await until(async () => (await logRows().count()) > 10);
  const allCount = await logRows().count();
  ok(allCount > 10, "the activity log lists what the earlier steps did", allCount);
  await admin.selectOption("#f-act", "upload");
  ok(await until(async () => (await logRows().count()) === 4 && (await logRows().locator("td:nth-child(3)").allInnerTexts()).every((t) => t.trim() === "upload")), "action filter 'upload' shows the four uploads and nothing else", await logRows().count());
  const href = await logSection.getByTestId("csv-export").getAttribute("href");
  ok(/action=upload/.test(href ?? "") && !/limit=/.test(href ?? ""), "the Download CSV link carries the active filter (and no row limit)", href);
  let [dl] = await Promise.all([admin.waitForEvent("download", { timeout: 15_000 }), logSection.getByTestId("csv-export").click()]);
  ok(/^audit-log-\d{4}-\d{2}-\d{2}\.csv$/.test(dl.suggestedFilename()), "a CSV file is downloaded with a dated name", dl.suggestedFilename());
  let csv = fs.readFileSync(await dl.path(), "utf8");
  let rows = parseCsv(csv);
  ok(csv.startsWith("\uFEFF") && rows[0].join(",") === "id,time_utc,operator,action,announcement,destination,priority,status,detail", "the file has a byte-order mark and the expected column headings", rows[0]);
  ok(rows.length - 1 === 4 && rows.slice(1).every((r) => r[3] === "upload"), "with the 'upload' filter the file holds exactly the four upload rows", rows.length - 1);
  ok(rows.slice(1).some((r) => r[4] === "'=SUM(1+1) giveaway"), "a title that starts with '=' is written with a leading apostrophe (no spreadsheet formula)", rows.slice(1).map((r) => r[4]));
  // two filters together: operator + action. The file must match the table on screen.
  const bossName = (await logSection.locator("#f-op option").allInnerTexts()).find((t) => /libboss|Lib/i.test(t)) ?? (await logSection.locator("#f-op option").allInnerTexts())[1];
  await admin.selectOption("#f-op", bossName); await admin.selectOption("#f-act", "random_quiet_date");
  await until(async () => (await logRows().count()) === 1);
  const shown = await logRows().count();
  [dl] = await Promise.all([admin.waitForEvent("download", { timeout: 15_000 }), logSection.getByTestId("csv-export").click()]);
  rows = parseCsv(fs.readFileSync(await dl.path(), "utf8"));
  ok(shown >= 1 && rows.length - 1 === shown && rows.slice(1).every((r) => r[3] === "random_quiet_date" && r[2] === bossName), "operator + action filters together: the file has the same rows as the table", { shown, file: rows.length - 1, bossName });
  // the date filter is turned into an exact range
  await admin.selectOption("#f-op", ""); await admin.selectOption("#f-act", "");
  await admin.fill("#f-date", today);
  const href2 = await logSection.getByTestId("csv-export").getAttribute("href");
  ok(/from=/.test(href2 ?? "") && /to=/.test(href2 ?? ""), "a date filter becomes from= and to= in the download link", href2);
  // the export itself is audited, after its rows were read
  await admin.fill("#f-date", ""); await admin.selectOption("#f-act", "log_export");
  ok(await until(async () => (await logRows().count()) >= 2), "the two exports are in the activity log", await logRows().count());
  const exportDetails = (await logRows().locator("td:last-child").allInnerTexts()).join(" | ");
  ok(/filters: action=upload/.test(exportDetails) && /operator=/.test(exportDetails), "each export is logged with the filters used", exportDetails);
  ok(!rows.slice(1).some((r) => r[3] === "log_export"), "an export is not part of its own file");
  await admin.getByRole("button", { name: "Clear filters" }).click();
  ok(await until(async () => (await logRows().count()) > allCount), "Clear filters shows the whole log again");
  const logAll = (await logRows().locator("td:nth-child(3)").allInnerTexts()).map((s) => s.trim());
  ok(["random_quiet_date", "random_event_day", "upload", "log_export"].every((a) => logAll.includes(a)), "the log holds quiet-date, event-day, upload and export entries", [...new Set(logAll)]);
  await collectCsp(admin);

  // ---------- 7. an operator (not an administrator) ----------
  const op = await newPage(browser, "operator");
  await login(op, "libop");
  const opNav = await sidebar(op);
  ok(opNav.includes("Audio library") && opNav.includes("Announcements") && opNav.includes("Text-to-speech") && opNav.includes("Activity log") && opNav.includes("Random announcements"), "operator sidebar: library, announcements, text-to-speech, random, activity log", opNav);
  ok(!opNav.includes("Website content") && !opNav.includes("Users & permissions"), "operator sidebar has no Website content and no Users & permissions", opNav);
  await navTo(op, "Audio library"); await op.waitForURL(`${url}/library`, { timeout: 10_000 });
  await until(async () => (await libRows(op).count()) === 4);
  ok((await op.locator("form[aria-label='Upload announcement']").count()) === 0, "operator: no upload form");
  ok((await libRows(op).getByRole("button", { name: "Activate" }).count()) === 0 && (await op.getByRole("button", { name: /^(Archive|Delete|Restore) /i }).count()) === 0, "operator: no Activate, Archive, Restore or Delete buttons");
  ok((await op.locator("input[type=date]").count()) === 0, "operator: expiry dates are plain text, not editable");
  ok(await libRows(op).filter({ hasText: "Fire drill notice" }).getByText(yesterday).isVisible() && await libRows(op).filter({ hasText: "Fire drill notice" }).getByTestId("expired-badge").isVisible(), "operator: sees the expiry date and the 'expired' mark");
  await op.fill("#lib-q", "exam"); ok(await until(async () => JSON.stringify(await libTitles(op)) === JSON.stringify(["Exam hall reminder"])), "operator: search works"); await op.fill("#lib-q", "");
  await op.selectOption("#lib-cat", "Safety"); ok(await until(async () => JSON.stringify(await libTitles(op)) === JSON.stringify(["Fire drill notice"])), "operator: category filter works");
  const opPatch = await refused(op, 403, `/api/announcements/${fireId}`, json("PATCH", { action: "expiry", expires_on: null }));
  ok(opPatch.good, "operator: changing an expiry date through the API is refused (403)", opPatch);
  await navTo(op, "Announcements"); await op.waitForURL(`${url}/announcements`, { timeout: 10_000 });
  await until(async () => (await op.locator("#preset option").count()) === 2, 40_000);
  ok((await op.locator("section[aria-label='Destination presets']").count()) === 0, "operator: no 'Destination presets' management panel");
  ok((await op.locator("#preset option").allInnerTexts()).some((t) => /Hostel speakers \(PA only\)/.test(t)), "operator: can still pick the saved destination when sending");
  const opPreset = await refused(op, 403, "/api/presets", json("POST", { name: "Sneaky", destination: "BOTH" }));
  ok(opPreset.good, "operator: creating a preset through the API is refused (403)", opPreset);
  ok(await op.getByTestId("force-denied").isVisible(), "operator: told that forced announcements need a grant they do not have");
  await navTo(op, "Text-to-speech"); await op.waitForURL(`${url}/tts`, { timeout: 10_000 });
  const opDict = op.locator("section[aria-label='Pronunciation dictionary']");
  await opDict.getByText("N C C", { exact: true }).waitFor({ timeout: 8000 });
  ok((await op.locator("#pd-word").count()) === 0 && (await opDict.getByRole("button", { name: /Remove/ }).count()) === 0, "operator: the dictionary is read-only (no Word box, no Remove button)");
  await op.fill("#tts-text", "NCC march past"); await op.getByRole("button", { name: "Show spoken text" }).click();
  await until(async () => (await op.getByTestId("spoken-text").count()) === 1);
  ok(/N C C march past/.test(await op.getByTestId("spoken-text").innerText()), "operator: can preview the spoken text");
  const opDict403 = await refused(op, 403, "/api/tts/pronunciations", json("POST", { word: "X", spoken: "Y" }));
  ok(opDict403.good, "operator: adding a dictionary entry through the API is refused (403)", opDict403);
  await navTo(op, "Random announcements"); await op.waitForURL(`${url}/random`, { timeout: 10_000 });
  const opDates = op.locator("section[aria-label='Quiet dates and event days']");
  await opDates.getByText(quietDay).waitFor({ timeout: 8000 });
  ok(await opDates.getByText(eventDay).isVisible(), "operator: sees the quiet date and the event day");
  ok((await opDates.locator("input").count()) === 0 && (await opDates.getByRole("button").count()) === 0, "operator: no date boxes, no Add, no Remove, no Save event day");
  ok(await op.getByText(/Only an administrator can change the rules/).isVisible(), "operator: told that only an administrator changes the rules");
  const opDate403 = await refused(op, 403, "/api/random/dates", json("POST", { kind: "quiet", date: addDays(today, 9), note: "x" }));
  ok(opDate403.good, "operator: adding a quiet date through the API is refused (403)", opDate403);
  await navTo(op, "Activity log"); await op.waitForURL(`${url}/logs`, { timeout: 10_000 });
  await op.selectOption("#f-act", "upload");
  const opLogRows = op.locator("section[aria-label='Activity log'] tbody tr");
  await until(async () => (await opLogRows.count()) === 4);
  const [opDl] = await Promise.all([op.waitForEvent("download", { timeout: 15_000 }), op.getByTestId("csv-export").click()]);
  const opRows = parseCsv(fs.readFileSync(await opDl.path(), "utf8"));
  ok(opRows.length - 1 === 4 && opRows.slice(1).every((r) => r[3] === "upload"), "operator: can download the filtered audit CSV (logs:view)", opRows.length - 1);
  for (const p of ["/content", "/users"]) { await go(op, `${url}${p}`); ok(!new URL(op.url()).pathname.startsWith(p), `operator: ${p} sends them away`, op.url()); }
  await collectCsp(op);

  // ---------- 8. an RJ (read-only) ----------
  const rj = await newPage(browser, "rj");
  await login(rj, "librj");
  const rjNav = await sidebar(rj);
  ok(rjNav.includes("Audio library") && !rjNav.includes("Activity log") && !rjNav.includes("Text-to-speech") && !rjNav.includes("Random announcements") && !rjNav.includes("Website content"), "rj sidebar: library yes; activity log, text-to-speech, random, website content no", rjNav);
  await navTo(rj, "Audio library"); await rj.waitForURL(`${url}/library`, { timeout: 10_000 });
  await until(async () => (await libRows(rj).count()) === 4);
  ok((await rj.locator("form[aria-label='Upload announcement']").count()) === 0 && (await rj.locator("input[type=date]").count()) === 0, "rj: library is read-only (no upload, no editable expiry)");
  await rj.fill("#lib-q", "canteen"); ok(await until(async () => JSON.stringify(await libTitles(rj)) === JSON.stringify(["Canteen closing notice"])), "rj: can search the library");
  for (const p of ["/logs", "/tts", "/random"]) { await go(rj, `${url}${p}`); ok(!new URL(rj.url()).pathname.startsWith(p), `rj: ${p} sends them away`, rj.url()); }
  const rjCsv = await refused(rj, 403, "/api/logs/export", {});
  ok(rjCsv.good, "rj: the audit CSV is refused (403)", rjCsv);
  await collectCsp(rj);

  // ---------- 9. administrator removes what the test added ----------
  await navTo(admin, "Random announcements"); await admin.waitForURL(`${url}/random`, { timeout: 10_000 });
  await dates.getByText(quietDay).waitFor({ timeout: 8000 });
  await dates.locator("li", { hasText: quietDay }).getByRole("button", { name: "Remove" }).click();
  await admin.getByText(`${quietDay} is no longer quiet`).first().waitFor({ timeout: 8000 });
  await dates.locator("li", { hasText: eventDay }).getByRole("button", { name: "Remove" }).click();
  await admin.getByText(`${eventDay} is no longer an event day`).first().waitFor({ timeout: 8000 });
  ok(await until(async () => (await dates.getByText("None.").count()) === 2), "Remove clears the quiet date and the event day");
  await navTo(admin, "Announcements"); await admin.waitForURL(`${url}/announcements`, { timeout: 10_000 });
  await presetsPanel.getByLabel("Delete preset Hostel speakers").click();
  await admin.getByText('Preset "Hostel speakers" deleted').first().waitFor({ timeout: 8000 });
  ok(await until(async () => await presetsPanel.getByText("No presets yet.").isVisible()), "deleting the preset empties the list");
  await navTo(admin, "Text-to-speech"); await admin.waitForURL(`${url}/tts`, { timeout: 10_000 });
  await dict.getByLabel("Remove ncc").click(); await admin.getByText('Removed "ncc"').first().waitFor({ timeout: 8000 });
  ok(await until(async () => await dict.getByText("No entries yet.").isVisible()), "removing the dictionary entry empties the list");
  await collectCsp(admin);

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
