// Part 15 (third attempt): the Quick announcement panel on /announcements, in Chromium against the production build (run `npm run build` first).
//   PLAYWRIGHT_MODULE=/opt/npm-tools/node_modules/playwright npm run test:quick:browser
// Administrator: panel present and labelled, demo note, counter, button disabled under 3 characters, normal send, priority needs the confirmation dialog (Cancel sends nothing),
// the message is honest ("not connected", "demo tone"), the old panels still there, no sideways scroll at 360 px, no CSP violation.
// Operator without the grant: no priority control. RJ: the panel is read-only and cannot send.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { createRequire } from "node:module";
import { startAzuraStub } from "./azura-stub.mjs";
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || "playwright");
const PW = "Test-Password-123!", sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, n = 0; const ok = (c, m, info) => { n++; console.log(`${c ? "PASS" : "FAIL"} ${m}${!c && info !== undefined ? " " + JSON.stringify(info) : ""}`); if (!c) failed++; };
const kids = [], tmps = [];
const stopAll = () => kids.forEach((k) => { try { process.kill(-k.pid, "SIGKILL"); } catch { /* gone */ } });
const port = 3400 + Math.floor(Math.random() * 80);
const url = `http://127.0.0.1:${port}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-quick-b-")); tmps.push(tmp);
let stub = null; // AzuraCast stand-in: without it the "AzuraCast is not connected" layer (part 15 task 3) covers the page and the background is inert
const env = { ...process.env, NODE_ENV: "production", DATA_DIR: tmp, DATABASE_URL: process.env.CR_BROWSER_DATABASE_URL || `file:${tmp}/cr.db`, SESSION_SECRET: "x".repeat(48), SEED_DEMO_DATA: "false", WORKER_MODE: "off",
  AZURACAST_BASE_URL: "@@ORIGIN@@", AZURACAST_STATION_ID: "s", AZURACAST_API_KEY: "STUB-KEY-123", TTS_ENGINE: "demo", ANNOUNCEMENT_BACKEND: "simulated" };
const mkUser = (u, role) => spawnSync("npm", ["run", "create-admin", "--", "--username", u, "--role", role], { env, input: PW + "\n", encoding: "utf8" }).status === 0;
async function login(browser, user, width = 1366) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } }); const page = await ctx.newPage(); page.setDefaultTimeout(9000);
  const bad = []; await page.addInitScript(() => { window.__csp = []; document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(e.effectiveDirective)); });
  page.on("pageerror", (e) => bad.push("pageerror: " + e.message));
  await page.goto(`${url}/login`, { waitUntil: "networkidle" });
  await page.fill("#username", user); await page.fill("#password", PW); await page.press("#password", "Enter"); await page.waitForURL(`${url}/`);
  return { ctx, page, bad };
}
// Typing before React has hydrated is lost (the state never sees it): retry until the counter shows the length.
const typeInto = async (page, text) => { const ta = page.locator("#quick-text"); for (let i = 0; i < 12; i++) { await ta.fill(text); await sleep(250); if ((await page.getByTestId("quick-announcement").innerText()).includes(`${text.length} / `)) return true; } return false; };
const csp = (page) => page.evaluate(() => window.__csp ?? []);
const overflowX = (page) => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
let browser;
try {
  stub = await startAzuraStub(); env.AZURACAST_BASE_URL = stub.origin;
  ok(mkUser("boss", "admin") && mkUser("opie", "operator") && mkUser("rjay", "rj"), "users created (administrator, operator, RJ)");
  kids.push(spawn("node_modules/.bin/next", ["start", "-p", String(port), "-H", "127.0.0.1"], { env, detached: true, stdio: "ignore" }));
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`${url}/login`)).ok) break; } catch { /* not up */ } await sleep(300); }
  browser = await chromium.launch();

  // ---------- the "not connected" layer also covers the panel when AzuraCast is down ----------
  {
    await stub.stop(); await sleep(300);
    const { ctx, page } = await login(browser, "boss");
    await page.goto(`${url}/announcements`, { waitUntil: "networkidle" });
    await page.locator("[data-testid=azura-gate-dialog]").waitFor({ timeout: 20000 });
    const typed = await page.locator("#quick-text").fill("Typed behind the layer", { timeout: 2000 }).then(() => page.locator("#quick-text").inputValue(), () => "");
    const hit = await page.evaluate(() => { const r = document.getElementById("quick-text").getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!e?.closest("[data-testid=azura-gate]"); });
    ok(hit || typed === "", "AzuraCast down: the Quick announcement panel is behind the layer and cannot be used", { hit, typed });
    await ctx.close();
    stub = await startAzuraStub(); // a new port: restart the app on it so the rest runs connected
    for (const k of kids) { try { process.kill(-k.pid, "SIGKILL"); } catch { /* gone */ } } kids.length = 0; await sleep(500);
    env.AZURACAST_BASE_URL = stub.origin;
    kids.push(spawn("node_modules/.bin/next", ["start", "-p", String(port), "-H", "127.0.0.1"], { env, detached: true, stdio: "ignore" }));
    for (let i = 0; i < 100; i++) { try { if ((await fetch(`${url}/login`)).ok) break; } catch { /* not up */ } await sleep(300); }
  }

  // ---------- administrator ----------
  {
    const { ctx, page, bad } = await login(browser, "boss");
    await page.goto(`${url}/announcements`, { waitUntil: "networkidle" });
    const panel = page.getByTestId("quick-announcement");
    await panel.waitFor();
    ok((await panel.getAttribute("aria-label")) === "Quick announcement", "panel is a labelled region 'Quick announcement'");
    ok((await page.getByRole("heading", { level: 1 }).count()) === 1, "the page still has exactly one h1", await page.getByRole("heading", { level: 1 }).count());
    const panels = await page.locator("section.panel, .panel").count();
    ok(panels >= 2, "the old panels are still there next to the new one", panels);
    await page.getByTestId("quick-demo-note").waitFor();
    ok(/not spoken|tone|demo/i.test(await page.getByTestId("quick-demo-note").innerText()), "the demo note says the sound is a tone, not speech");
    const ta = page.locator("#quick-text");
    ok((await page.locator("label[for=quick-text]").innerText()).length > 5 && !(await ta.isDisabled()), "the text box has a label and is enabled with demo TTS");
    const btn = panel.getByRole("button", { name: /Make announcement|Make priority announcement/ });
    ok(await btn.isDisabled(), "Send is disabled while the text is empty");
    await typeInto(page, "Hi"); ok(await btn.isDisabled(), "Send stays disabled under 3 characters");
    await typeInto(page, "Quiz night starts at six in the canteen.");
    ok(!(await btn.isDisabled()), "Send is enabled from 3 characters");
    { const pt = await panel.innerText(); ok(new RegExp(`${"Quiz night starts at six in the canteen.".length} / 500`).test(pt), "the counter shows the length and the maximum (n / 500)", pt.slice(-400)); }
    ok(/lowered to 5%/.test(await page.getByTestId("quick-duck-note").innerText()) && /few seconds/.test(await page.getByTestId("quick-duck-note").innerText()), "the note states the 5 percent ducking and the web delay");
    ok(/Not connected to the broadcast system/.test(await page.getByTestId("quick-duck-note").innerText()), "the note says honestly that nothing is broadcast (simulated backend)");
    ok(await page.evaluate(() => document.getElementById("quick-text").maxLength) === 500, "the text box stops at 500 characters");

    const posted = page.waitForResponse((r) => r.url().includes("/api/announcements/quick") && r.request().method() === "POST");
    await btn.click(); const resp = await posted;
    ok(resp.status() === 201, "normal send answers 201", resp.status());
    await page.getByText(/Announcement queued for/).first().waitFor();
    const toast = await page.getByText(/Announcement queued for/).first().innerText();
    ok(/demo tone \(not spoken words\)/.test(toast) && /nothing is broadcast/.test(toast), "the confirmation message is honest (demo tone, nothing broadcast)", toast);
    ok((await ta.inputValue()) === "", "the text box is cleared after sending");

    // priority: confirmation dialog
    const radio = panel.getByRole("radio", { name: /Priority/ });
    ok((await radio.count()) === 1, "administrator sees the Priority radio");
    ok(!/does not interrupt a live broadcast/.test(await panel.innerText()), "the panel does not carry the old 'does not interrupt a live broadcast' line next to the forced wording");
    await typeInto(page, "Fire drill in block C, please leave calmly.");
    await radio.click();
    const mk = panel.getByRole("button", { name: /Make priority announcement/ });
    ok(await mk.isVisible(), "choosing priority changes the button to 'Make priority announcement…'");
    ok(/replaces the music completely/.test(await page.getByTestId("quick-duck-note").innerText()), "the note switches to the forced wording (replaces the music completely)");
    let sent = 0; page.on("request", (rq) => { if (rq.url().includes("/api/announcements/quick") && rq.method() === "POST") sent++; });
    await mk.click();
    const dlg = page.getByRole("alertdialog");
    await dlg.waitFor();
    ok(/Send priority announcement\?/.test(await dlg.innerText()) && /Fire drill in block C/.test(await dlg.innerText()), "priority opens a confirmation dialog that quotes the text");
    await dlg.getByRole("button", { name: /Cancel|No|Back/i }).first().click(); await sleep(400);
    ok(sent === 0 && !(await dlg.isVisible().catch(() => false)), "Cancel closes the dialog and sends nothing");
    ok((await ta.inputValue()).startsWith("Fire drill"), "the typed text is kept after Cancel");
    await mk.click(); await dlg.waitFor();
    const posted2 = page.waitForResponse((r) => r.url().includes("/api/announcements/quick") && r.request().method() === "POST");
    await dlg.getByRole("button", { name: /Yes, send priority/ }).click(); const r2 = await posted2;
    ok(r2.status() === 201 && sent === 1, "confirming sends exactly once (201)", { s: r2.status(), sent });

    // the audit page shows the line
    await page.goto(`${url}/logs`, { waitUntil: "networkidle" });
    ok(/quick_announcement|Quick announcement/i.test(await page.locator("main").innerText()), "the activity log shows the quick announcement lines");

    // 360 px
    await page.setViewportSize({ width: 360, height: 800 }); await page.goto(`${url}/announcements`, { waitUntil: "networkidle" });
    await page.getByTestId("quick-announcement").waitFor();
    ok(!(await overflowX(page)), "no sideways scroll at 360 px with the new panel");
    const wide = await page.evaluate(() => { const r = document.querySelector("[data-testid=quick-announcement]").getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), w: innerWidth }; });
    ok(wide.l >= 0 && wide.r <= wide.w, "the panel fits inside the 360 px screen", wide);
    await typeInto(page, "x".repeat(60)); await sleep(100);
    ok(!(await overflowX(page)), "still no sideways scroll with text typed at 360 px");
    ok((await csp(page)).length === 0 && !bad.length, "administrator: no CSP violations and no page errors", { c: await csp(page), bad });
    await ctx.close();
  }

  // ---------- operator without the grant ----------
  {
    const { ctx, page, bad } = await login(browser, "opie");
    await page.goto(`${url}/announcements`, { waitUntil: "networkidle" });
    const panel = page.getByTestId("quick-announcement"); await panel.waitFor();
    ok(!(await panel.getByRole("button", { name: /Make priority announcement/ }).count()) && !(await panel.getByRole("radio", { name: /Priority/ }).count()), "operator without the grant: no priority control in the panel");
    await typeInto(page, "Canteen is open until nine tonight.");
    const posted = page.waitForResponse((r) => r.url().includes("/api/announcements/quick") && r.request().method() === "POST");
    await panel.getByRole("button", { name: "Make announcement" }).click(); const r = await posted;
    ok(r.status() === 201, "operator: a normal quick announcement is accepted", r.status());
    ok((await csp(page)).length === 0 && !bad.length, "operator: no CSP violations and no page errors", bad);
    await ctx.close();
  }

  // ---------- RJ ----------
  {
    const { ctx, page, bad } = await login(browser, "rjay");
    let requested = 0; page.on("request", (rq) => { if (rq.url().includes("/api/announcements/quick")) requested++; });
    await page.goto(`${url}/announcements`, { waitUntil: "networkidle" });
    const body = await page.locator("main").innerText();
    const panel = page.getByTestId("quick-announcement");
    await panel.waitFor();
    ok(/read-only/i.test(await panel.innerText()), "RJ: the panel says the role is read-only");
    ok((await panel.locator("#quick-text").count()) === 0 && (await panel.getByRole("button").count()) === 0, "RJ: the panel has no text box and no button at all (nothing to disable, nothing to misuse)");
    ok(requested === 0, "RJ: the page never asked /api/announcements/quick (no 403 in the console)", requested);
    const direct = await page.evaluate(async () => { const r = await fetch("/api/announcements/quick", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "Sneaky try", destination: "BOTH" }) }); return r.status; });
    ok(direct === 403, "RJ: a direct POST from the browser is denied (403)", direct);
    ok(!/Sneaky try/.test(body), "RJ: nothing typed leaks into the page");
    ok((await csp(page)).length === 0 && !bad.length, "RJ: no CSP violations and no page errors", bad);
    await ctx.close();
  }
} catch (e) { ok(false, String(e.message).split("\n")[0]); }
finally { await browser?.close(); await stub?.stop().catch(() => {}); stopAll(); await sleep(300); for (const t of tmps) fs.rmSync(t, { recursive: true, force: true }); }
console.log(`${n - failed}/${n} checks passed`); process.exit(failed ? 1 : 0);
