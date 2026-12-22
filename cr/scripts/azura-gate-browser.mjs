// Part 15 task 3: the "AzuraCast is not connected" layer, in Chromium against the production build (run `npm run build` first).
//   PLAYWRIGHT_MODULE=/opt/npm-tools/node_modules/playwright npm run test:azura-gate:browser
// A: AzuraCast not configured -> message (a). B: configured but down -> message (b) with the origin and the reason; stub up -> the layer goes by itself
// (no reload, focus restored) within one poll; stub down again -> it returns only after 2 failed polls. Never shows demo data behind it.
import { spawn, spawnSync } from "node:child_process";
import { startAzuraStub } from "./azura-stub.mjs";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || "playwright");
const PW = "Test-Password-123!", sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, n = 0; const ok = (c, m, info) => { n++; console.log(`${c ? "PASS" : "FAIL"} ${m}${!c && info !== undefined ? " " + JSON.stringify(info) : ""}`); if (!c) failed++; };
const kids = [], tmps = [];
const stopAll = () => kids.forEach((k) => { try { process.kill(-k.pid, "SIGKILL"); } catch { /* gone */ } });
const baseEnv = (tmp, extra) => ({ ...process.env, NODE_ENV: "production", DATA_DIR: tmp, DATABASE_URL: `file:${tmp}/cr.db`, SESSION_SECRET: "x".repeat(48), SEED_DEMO_DATA: "false", AZURACAST_BASE_URL: "", AZURACAST_STATION_ID: "", AZURACAST_API_KEY: "", ...extra });
async function startApp(port, extra) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-gate-")); tmps.push(tmp); const env = baseEnv(tmp, extra);
  const made = spawnSync("npm", ["run", "create-admin", "--", "--username", "boss", "--role", "admin"], { env, input: PW + "\n", encoding: "utf8" });
  kids.push(spawn("node_modules/.bin/next", ["start", "-p", String(port), "-H", "127.0.0.1"], { env, detached: true, stdio: "ignore" }));
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/login`)).ok) break; } catch {} await sleep(300); }
  return { url: `http://127.0.0.1:${port}`, adminOk: made.status === 0 };
}
const DEMO = ["Morning Quad", "Late Submission", "Monsoon Bus Ride", "Quiet Zone", "Mess Hall Blues", "Campus Rotation", "iLEAD Radio (demo)"];
async function login(browser, url, width = 1366) {
  const ctx = await browser.newContext({ viewport: { width, height: 800 } }); const page = await ctx.newPage(); page.setDefaultTimeout(9000);
  const csp = []; await page.addInitScript(() => { window.__csp = []; document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(e.effectiveDirective)); });
  page.on("pageerror", (e) => csp.push("pageerror: " + e.message));
  await page.goto(`${url}/login`, { waitUntil: "networkidle" });
  await page.fill("#username", "boss"); await page.fill("#password", PW); await page.press("#password", "Enter"); await page.waitForURL(`${url}/`);
  return { ctx, page, csp };
}
const gateVisible = (page) => page.locator("[data-testid=azura-gate-dialog]").isVisible();
let browser;
try {
  const stub = await startAzuraStub();
  await stub.stop(); // down from the start: the port is known, nothing answers
  const A = await startApp(3391, {});
  const B = await startApp(3392, { AZURACAST_BASE_URL: stub.origin, AZURACAST_STATION_ID: "s", AZURACAST_API_KEY: "SECRET-KEY-VALUE-123" });
  ok(A.adminOk && B.adminOk, "admins created");
  browser = await chromium.launch();

  // ---------- A. not configured ----------
  {
    const { ctx, page, csp } = await login(browser, A.url);
    await page.locator("[data-testid=azura-gate-dialog]").waitFor();
    const msg = await page.locator("[data-testid=azura-gate-message]").innerText();
    ok(/^AzuraCast is not connected\. Set AZURACAST_BASE_URL and AZURACAST_STATION_ID in cr\/\.env\.local and restart\.$/.test(msg), "A: unconfigured text (a) is shown", msg);
    const dlg = page.locator("[data-testid=azura-gate-dialog]");
    ok((await dlg.getAttribute("role")) === "dialog" && (await dlg.getAttribute("aria-modal")) === "true", "A: role=dialog and aria-modal=true");
    const labelled = await page.evaluate(() => { const d = document.querySelector("[data-testid=azura-gate-dialog]"); const t = document.getElementById(d.getAttribute("aria-labelledby")); return t?.textContent; });
    ok(labelled === "AzuraCast is not connected", "A: the dialog is labelled by its heading", labelled);
    ok(await page.evaluate(() => document.querySelector("[data-testid=azura-gate-dialog]").contains(document.activeElement)), "A: focus moved into the dialog");
    for (let i = 0; i < 4; i++) { await page.keyboard.press("Tab"); const inside = await page.evaluate(() => document.querySelector("[data-testid=azura-gate-dialog]").contains(document.activeElement)); if (!inside) { ok(false, `A: focus left the dialog after Tab #${i + 1}`); break; } if (i === 3) ok(true, "A: focus stays inside the dialog while Tab is pressed"); }
    await page.keyboard.press("Escape"); await sleep(300);
    ok(await gateVisible(page), "A: Escape does not close it (a status, not a dismissable dialog)");
    ok((await page.locator("[data-testid=azura-gate-dialog] button").count()) === 1 && /Sign out/.test(await page.locator("[data-testid=azura-gate-dialog] button").innerText()), "A: the only control is Sign out (no close button)");
    // background is not clickable or focusable
    const bg = await page.evaluate(() => { const a = [...document.querySelectorAll("main a")].find((x) => /Open announcements/.test(x.textContent)); const r = a.getBoundingClientRect(); const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { inert: !!document.querySelector("main").closest("[inert]"), hitInGate: !!hit?.closest("[data-testid=azura-gate]") }; });
    ok(bg.inert && bg.hitInGate, "A: the page behind is inert and a click at a link lands on the dim layer", bg);
    const clicked = await page.getByRole("link", { name: "Open announcements" }).click({ timeout: 1500 }).then(() => true, () => false);
    ok(!clicked && new URL(page.url()).pathname === "/", "A: clicking a background link does nothing");
    // no demo content on the dashboard
    const text = await page.evaluate(() => document.querySelector("main").textContent);
    ok(DEMO.every((d) => !text.includes(d)), "A: no demo now-playing / playlist / station name anywhere on the dashboard", DEMO.filter((d) => text.includes(d)));
    ok(/Not connected to AzuraCast\. No now-playing information\./.test(text) && /Not connected to AzuraCast\. No station data is shown\./.test(text), "A: the cards say not connected instead");
    ok(!/DEMO DATA/.test(text), "A: no 'DEMO DATA' badge");
    // other screens are covered too
    for (const p of ["/announcements", "/library", "/live"]) { await page.goto(A.url + p, { waitUntil: "networkidle" }); await page.locator("[data-testid=azura-gate-dialog]").waitFor(); ok(true, `A: the layer also covers ${p}`); }
    // REPLACED (owner decision, 21 Dec 2026): the layer used to cover /emergency too; it is now excluded (the page does not depend on AzuraCast).
    await page.goto(A.url + "/emergency", { waitUntil: "networkidle" }); await page.waitForTimeout(2500);
    ok(await page.locator("[data-testid=azura-gate]").count() === 0, "A: the layer does NOT cover /emergency");
    ok(await page.evaluate(() => !document.querySelector("main")?.closest("[inert]")), "A: /emergency is not inert (it can be used while AzuraCast is down)");
    await page.goto(A.url + "/announcements", { waitUntil: "networkidle" }); await page.locator("[data-testid=azura-gate-dialog]").waitFor(); ok(true, "A: leaving /emergency, the layer is back on the next screen");
    // 360 px
    await page.setViewportSize({ width: 360, height: 640 }); await page.goto(A.url + "/", { waitUntil: "networkidle" }); await page.locator("[data-testid=azura-gate-dialog]").waitFor();
    const o = await page.evaluate(() => { const r = document.querySelector("[data-testid=azura-gate-dialog]").getBoundingClientRect(); return { sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, l: Math.round(r.left), r: Math.round(r.right), vw: innerWidth, t: Math.round(r.top), b: Math.round(r.bottom), vh: innerHeight }; });
    ok(o.sw <= o.cw && o.l >= 0 && o.r <= o.vw && o.t >= 0 && o.b <= o.vh, "A: no sideways scroll and the dialog fits the screen at 360 px", o);
    // sign out stays reachable
    await page.locator("[data-testid=azura-gate-dialog]").getByRole("button", { name: "Sign out" }).click(); await page.waitForURL(`${A.url}/login`);
    ok(true, "A: Sign out in the layer works (staff are never locked in)");
    ok((await page.evaluate(() => window.__csp ?? [])).length === 0 && !csp.length, "A: no CSP violations and no page errors", csp);
    await ctx.close();
  }

  // ---------- B. configured, stub down -> up -> down ----------
  {
    const { ctx, page, csp } = await login(browser, B.url);
    await page.locator("[data-testid=azura-gate-dialog]").waitFor();
    const msg = await page.locator("[data-testid=azura-gate-message]").innerText();
    ok(msg === `AzuraCast is not reachable at ${stub.origin}. Check that it is running.`, "B: unreachable text (b) names the origin", msg);
    const reason = await page.locator("[data-testid=azura-gate-reason]").innerText().catch(() => "");
    ok(reason.length > 0 && !/SECRET-KEY-VALUE-123/.test(reason), "B: a short reason is shown and it never contains the API key", reason);
    const all = await page.evaluate(() => document.documentElement.outerHTML);
    ok(!/SECRET-KEY-VALUE-123/.test(all), "B: the API key is nowhere in the page");
    const api = await page.evaluate(async () => JSON.stringify(await (await fetch("/api/station")).json()));
    ok(!/SECRET-KEY-VALUE-123/.test(api) && JSON.parse(api).azuraOrigin === stub.origin, "B: /api/station exposes only the origin, never the key", api.slice(0, 120));
    // HTTP error from AzuraCast (reachable but answering 503)
    await stub.start(); stub.setMode("error");
    await page.waitForFunction(() => /HTTP 503/.test(document.querySelector("[data-testid=azura-gate-reason]")?.textContent ?? ""), null, { timeout: 15000 });
    ok(true, "B: an HTTP error answer shows its status as the reason (HTTP 503)");
    // comes up: the layer goes by itself
    await page.evaluate(() => { window.__sameDoc = "yes"; });
    const t0 = Date.now(); stub.setMode("up");
    await page.locator("[data-testid=azura-gate-dialog]").waitFor({ state: "detached", timeout: 12000 });
    const dt = Date.now() - t0; console.log(`INFO modal disappeared ${dt} ms after AzuraCast came up (poll interval 5000 ms)`);
    ok(dt <= 8000, `B: the layer disappears within one poll interval after AzuraCast is up (${dt} ms)`, dt);
    ok((await page.evaluate(() => window.__sameDoc)) === "yes", "B: no page reload happened");
    await page.waitForFunction(() => !document.querySelector("main").closest("[inert]"));
    const text = await page.evaluate(() => document.querySelector("main").textContent);
    ok(/Tone/.test(text) && /Stub Station/.test(text), "B: the real (stub) now-playing and station name are shown once connected");
    const link = page.getByRole("link", { name: "Open announcements" }); await link.click({ trial: true });
    ok(true, "B: the page behind is clickable again");
    // focus restored
    await link.focus(); ok(await page.evaluate(() => /Open announcements/.test(document.activeElement?.textContent ?? "")), "B: a background link has focus before the outage");
    // outage: one failed poll must not show the layer, two must
    let demoSeen = 0, visibleAtFirst = null, visibleAtSecond = null;
    page.on("response", async (r) => { if (!r.url().endsWith("/api/station")) return; try { const j = await r.json(); if (j.station.mode === "demo") { demoSeen++; await sleep(150); const v = await gateVisible(page); if (demoSeen === 1) visibleAtFirst = v; if (demoSeen === 2) visibleAtSecond = v; } } catch {} });
    await stub.stop();
    await page.locator("[data-testid=azura-gate-dialog]").waitFor({ timeout: 25000 });
    await sleep(300);
    ok(demoSeen >= 2 && visibleAtFirst === false && visibleAtSecond === true, "B: one failed poll shows nothing; the layer appears after the second (debounce 2)", { demoSeen, visibleAtFirst, visibleAtSecond });
    await stub.start();
    await page.locator("[data-testid=azura-gate-dialog]").waitFor({ state: "detached", timeout: 12000 });
    await sleep(200);
    ok(await page.evaluate(() => /Open announcements/.test(document.activeElement?.textContent ?? "")), "B: focus is restored to the element that had it before the layer");
    ok((await page.evaluate(() => window.__csp ?? [])).length === 0 && !csp.length, "B: no CSP violations and no page errors through all of it", csp);
    await ctx.close();
  }
} catch (e) { ok(false, e.message.split("\n")[0]); }
finally { await browser?.close(); stopAll(); await sleep(300); for (const t of tmps) fs.rmSync(t, { recursive: true, force: true }); }
console.log(`${n - failed}/${n} checks passed`); process.exit(failed ? 1 : 0);
