// C3/C4 + A3: no sideways scroll on any Control Room page at 360/768/1024/1366/1440/1920 px, content stays centred and capped on wide screens,
// the page shell fills the window (footer-less shell: main grows), and the mobile drawer can never leave the page inert:
// open the drawer at 390 px, widen the window to desktop width (matchMedia), and nothing may be inert or covered.
// Chromium against the production build (run `npm run build` first). PLAYWRIGHT_MODULE=/opt/npm-tools/node_modules/playwright npm run test:overflow:browser
import { spawn, spawnSync } from "node:child_process";
import { startAzuraStub } from "./azura-stub.mjs";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || "playwright");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-of-")), PW = "Test-Password-123!";
const port = Number(process.env.OF_PORT || 3288), url = `http://127.0.0.1:${port}`;
const azura = await startAzuraStub(); // AzuraCast must look connected, or the "not connected" layer covers every page
const env = { ...process.env, NODE_ENV: "production", DATA_DIR: tmp, DATABASE_URL: `file:${tmp}/cr.db`, SESSION_SECRET: "x".repeat(48), SEED_DEMO_DATA: "false", PUBLIC_WEBSITE_URL: "https://example.org/", AZURACAST_BASE_URL: azura.origin, AZURACAST_STATION_ID: "s" };
const made = spawnSync("npm", ["run", "create-admin", "--", "--username", "boss", "--role", "admin"], { env, input: PW + "\n", encoding: "utf8" });
for (const [u, role] of [["oper", "operator"], ["rjay", "rj"]]) spawnSync("npm", ["run", "create-admin", "--", "--username", u, "--role", role], { env, input: PW + "\n", encoding: "utf8" });
const app = spawn("node_modules/.bin/next", ["start", "-p", String(port), "-H", "127.0.0.1"], { env, detached: true, stdio: "ignore" });
let failed = 0, n = 0; const ok = (c, m, info) => { n++; console.log(`${c ? "PASS" : "FAIL"} ${m}${!c && info !== undefined ? " " + JSON.stringify(info) : ""}`); if (!c) failed++; };
const PAGES = ["/", "/announcements", "/library", "/schedule", "/monitoring", "/live", "/requests", "/random", "/logs", "/tts", "/emergency", "/content", "/users"];
const WIDTHS = [360, 768, 1024, 1366, 1440, 1920];
// Part 15 task 2: the compact footer. Scrolled to the bottom so a long page and a short page are judged the same way.
const footerInfo = (pg) => pg.evaluate(() => { const f = document.querySelector("[data-testid=app-footer]"), m = document.querySelector("main"); if (!f || !m) return null; m.scrollTop = m.scrollHeight;
  const fr = f.getBoundingClientRect(), mr = m.getBoundingClientRect(), a = f.querySelector("a");
  return { text: f.innerText, right: Math.round(fr.right), left: Math.round(fr.left), vw: document.documentElement.clientWidth, gap: Math.round(mr.bottom - fr.bottom), h: Math.round(fr.height), n: document.querySelectorAll("[data-testid=app-footer]").length, href: a?.getAttribute("href"), rel: a?.getAttribute("rel"), headerText: document.querySelector("header")?.innerText ?? "" }; });
const checkFooter = (f, label) => { ok(f && f.n === 1, `${label}: exactly one footer`, f);
  if (!f) return;
  ok(/iLEAD Radio/.test(f.text) && /Control Room v\d+\.\d+\.\d+/.test(f.text) && new RegExp(String(new Date().getFullYear())).test(f.text) && /Staff only/.test(f.text), `${label}: footer shows station, Control Room + version, year and "Staff only"`, f.text);
  ok(f.href === "https://example.org/" && /noopener/.test(f.rel ?? "") && /noreferrer/.test(f.rel ?? ""), `${label}: the website link comes from PUBLIC_WEBSITE_URL and has rel=noopener noreferrer`, [f.href, f.rel]);
  ok(f.left >= 0 && f.right <= f.vw, `${label}: footer stays inside the window`, f);
  ok(f.gap >= 0 && f.gap <= 30, `${label}: footer sits at the bottom of the page area (gap ${f.gap}px)`, f);
  ok(f.h <= 90, `${label}: footer is compact (${f.h}px high)`, f);
  ok(!/SIMULATED/i.test(f.headerText), `${label}: the header no longer shows ANNOUNCEMENTS SIMULATED`, f.headerText); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let browser;
try {
  ok(made.status === 0, "admin created");
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`${url}/login`)).ok) break; } catch {} await sleep(300); }
  browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 } }); const page = await ctx.newPage(); page.setDefaultTimeout(8000);
  const problems = []; page.on("pageerror", (e) => problems.push(e.message));
  await page.goto(`${url}/login`, { waitUntil: "networkidle" });
  await page.fill("#username", "boss"); await page.fill("#password", PW); await page.press("#password", "Enter"); await page.waitForURL(`${url}/`);
  const SHOTS = process.env.SHOTS; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  for (const w of WIDTHS) {
    await page.setViewportSize({ width: w, height: 800 });
    for (const p of PAGES) {
      await page.goto(url + p, { waitUntil: "networkidle" }); await sleep(250);
      const g = await page.evaluate(() => {
        const bad = []; for (const el of [document.documentElement, document.body, document.querySelector("main")]) if (el && el.scrollWidth > el.clientWidth + 1) bad.push(`${el.tagName} ${el.scrollWidth}>${el.clientWidth}`);
        const c = document.querySelector("[data-testid=page-content]"), m = document.querySelector("main");
        const cr = c?.getBoundingClientRect(), mr = m?.getBoundingClientRect();
        return { bad, contentW: cr ? Math.round(cr.width) : null, mainW: mr ? Math.round(mr.width) : null, centred: cr && mr ? Math.abs((cr.left - mr.left) - (mr.right - cr.right)) <= 2 || cr.width >= mr.width - 2 : false, mainFillsHeight: m ? Math.abs(m.getBoundingClientRect().bottom - window.innerHeight) <= 2 : false };
      });
      ok(!g.bad.length, `${w}px ${p}: no sideways scroll`, g.bad);
      ok(g.centred && (g.contentW ?? 0) <= 1600 + 2, `${w}px ${p}: content is centred and capped at 100rem (${g.contentW}px)`, g);
      ok(g.mainFillsHeight, `${w}px ${p}: the shell fills the window (main reaches the bottom)`, g);
      checkFooter(await footerInfo(page), `admin ${w}px ${p}`);
      if (SHOTS && (p === "/" || p === "/library" || p === "/announcements")) await page.screenshot({ path: path.join(SHOTS, `cr_${w}_${p === "/" ? "home" : p.slice(1)}.png`) });
    }
  }
  // footer for the operator and the RJ (every page they can open; pages they may not open still render inside the shell)
  for (const [u] of [["oper"], ["rjay"]]) {
    const c2 = await browser.newContext({ viewport: { width: 1366, height: 800 } }); const pg = await c2.newPage(); pg.setDefaultTimeout(8000);
    await pg.goto(`${url}/login`, { waitUntil: "networkidle" }); await pg.fill("#username", u); await pg.fill("#password", PW); await pg.press("#password", "Enter"); await pg.waitForURL(`${url}/`);
    for (const w of [360, 1366, 1920]) { await pg.setViewportSize({ width: w, height: 800 });
      for (const p of PAGES) { await pg.goto(url + p, { waitUntil: "networkidle" }); await sleep(200);
        const bad = await pg.evaluate(() => { const b = []; for (const el of [document.documentElement, document.body, document.querySelector("main")]) if (el && el.scrollWidth > el.clientWidth + 1) b.push(el.tagName); return b; });
        ok(!bad.length, `${u} ${w}px ${p}: no sideways scroll`, bad);
        checkFooter(await footerInfo(pg), `${u} ${w}px ${p}`); } }
    await c2.close(); }
  // drawer, then widen: not inert, not covered
  await page.setViewportSize({ width: 390, height: 800 }); await page.goto(url + "/announcements", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /menu/i }).first().click(); await sleep(400);
  ok(await page.evaluate(() => document.querySelectorAll("[inert]").length) === 1, "390px: with the drawer open the page behind it is inert (focus is kept inside)");
  await page.setViewportSize({ width: 1366, height: 800 }); await sleep(500);
  ok(await page.evaluate(() => document.querySelectorAll("[inert]").length) === 0, "widening the window to desktop width clears inert");
  const cover = await page.evaluate(() => { const s = document.querySelector("select"); if (!s) return "no select"; s.scrollIntoView({ block: "center" }); const r = s.getBoundingClientRect(); const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return t === s ? "ok" : t?.tagName + "." + t?.className; });
  ok(cover === "ok" || cover === "no select", "after widening, nothing covers the dropdown", cover);
  // drawer closed by navigation
  await page.setViewportSize({ width: 390, height: 800 }); await sleep(300);
  await page.getByRole("button", { name: /menu/i }).first().click(); await sleep(300);
  await page.locator("#main-nav a", { hasText: "Audio library" }).click(); await page.waitForURL(`${url}/library`); await sleep(500);
  ok(await page.evaluate(() => document.querySelectorAll("[inert]").length) === 0, "after choosing a link in the drawer nothing stays inert");
  ok(!problems.length, "no page errors", problems.slice(0, 3));
} catch (e) { ok(false, e.message.split("\n")[0]); }
finally { await browser?.close(); try { process.kill(-app.pid); } catch {} fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(`${n - failed}/${n} checks passed`); process.exit(failed ? 1 : 0);
