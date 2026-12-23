// Part 15 (third attempt): college facts and footer, in Chromium against TWO production builds (NEXT_PUBLIC_* is baked at build time).
//   A: default environment  -> the official-site facts show (About page "About the college", footer link to the college).
//   B: every NEXT_PUBLIC_COLLEGE_* set to EMPTY, plus a web address given as the station address -> no college section, no college link,
//      no raw URL shown as an address (the confirmed default address shows instead).
// Both: footer links answer 200 (internal) and have the right form (external ones https + noopener, mailto), no sideways scroll at 360 and 1366,
// the current page is marked aria-current, keyboard focus is visible, contact items appear only when set.
// Run: PLAYWRIGHT_MODULE=/opt/npm-tools/node_modules/playwright npm run test:college   (two builds, about 2-3 minutes). COLLEGE_E2E_SKIP_BUILD=1 reuses them.
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || "playwright");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0, failed = 0;
const ok = (c, m, info) => { n++; if (c) console.log("ok -", m); else { failed++; console.log("FAIL -", m, info === undefined ? "" : JSON.stringify(info)); } };
const kids = []; const stop = () => kids.forEach((k) => { try { process.kill(-k.pid, "SIGKILL"); } catch { /* gone */ } });
const EMPTY = Object.fromEntries(["FULL_NAME", "WEBSITE", "ESTABLISHED", "AFFILIATION", "PHONE", "EMAIL", "SUMMARY", "INSTAGRAM_URL", "FACEBOOK_URL", "YOUTUBE_URL", "LINKEDIN_URL"].map((k) => [`NEXT_PUBLIC_COLLEGE_${k}`, ""]));
const CLEAN = { ...process.env }; for (const k of Object.keys(CLEAN)) if (k.startsWith("NEXT_PUBLIC_")) delete CLEAN[k];
const VARIANTS = {
  A: { port: 3621, dist: ".next-facts-a", env: { NEXT_PUBLIC_STATION_YOUTUBE_URL: "https://www.youtube.com/@removed-station-link", NEXT_PUBLIC_COLLEGE_YOUTUBE_URL: "https://www.youtube.com/@removed-college-link" } }, // the old variable must have no effect
  B: { port: 3622, dist: ".next-facts-b", env: { ...EMPTY, NEXT_PUBLIC_STATION_ADDRESS: "https://www.google.com/maps/place/somewhere" } },
};
async function up(v) {
  const env = { ...CLEAN, NEXT_DIST_DIR: v.dist, ...v.env };
  if (!process.env.COLLEGE_E2E_SKIP_BUILD) { const b = spawnSync("npm", ["run", "build"], { env, encoding: "utf8", timeout: 280_000 }); if (b.status !== 0) throw new Error("build failed: " + (b.stdout + b.stderr).slice(-400)); }
  kids.push(spawn("node_modules/.bin/next", ["start", "-p", String(v.port), "-H", "127.0.0.1"], { env, detached: true, stdio: "ignore" }));
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://127.0.0.1:${v.port}/`)).ok) return; } catch { /* not up */ } await sleep(300); }
  throw new Error("server did not start");
}
const overflowX = (p) => p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
async function common(browser, name, base) {
  for (const w of [360, 1366]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: 900 } }); const page = await ctx.newPage(); const bad = [];
    page.on("pageerror", (e) => bad.push(e.message)); page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) bad.push(m.text()); });
    for (const p of ["/", "/about", "/listen", "/schedule"]) {
      await page.goto(base + (p === "/" ? "/#main" : p), { waitUntil: "networkidle" });
      ok(!(await overflowX(page)), `${name} ${w}px ${p}: no sideways scroll`);
      const f = page.getByTestId("site-footer"); ok(await f.count() === 1, `${name} ${w}px ${p}: one footer`);
    }
    await page.goto(base + "/about", { waitUntil: "networkidle" });
    const cur = await page.locator("[data-testid=site-footer] nav a[aria-current=page]").allInnerTexts();
    ok(cur.length === 1 && /About/.test(cur[0]), `${name} ${w}px: the footer marks the current page (About) with aria-current`, cur);
    ok(!bad.length, `${name} ${w}px: no page errors or console errors`, bad);
    await ctx.close();
  }
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } }); const page = await ctx.newPage();
  await page.goto(base + "/#main", { waitUntil: "networkidle" });
  const hrefs = await page.evaluate(() => [...document.querySelectorAll("[data-testid=site-footer] a")].map((a) => ({ h: a.getAttribute("href"), t: a.getAttribute("target"), r: a.getAttribute("rel") })));
  for (const l of hrefs.filter((x) => x.h.startsWith("/"))) { const r = await fetch(base + l.h); ok(r.status === 200, `${name}: footer link ${l.h} answers 200`, r.status); }
  for (const l of hrefs.filter((x) => /^https?:/.test(x.h))) ok(l.h.startsWith("https://") && l.t === "_blank" && /noopener/.test(l.r ?? ""), `${name}: external footer link ${l.h} is https, opens in a new tab with noopener`, l);
  ok(hrefs.some((l) => l.h === (name === "A" ? "https://www.youtube.com/@removed-station-link" : "https://www.youtube.com/@iLEADOn-AirStudio/shorts")), `${name}: the footer links the station YouTube address`, hrefs);
  ok(hrefs.every((l) => !/^javascript:/i.test(l.h)), `${name}: no javascript: links in the footer`);
  ok(hrefs.filter((l) => l.h.startsWith("mailto:")).every((l) => /^mailto:[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(l.h)), `${name}: mailto links are well formed`);
  const links = page.locator("[data-testid=site-footer] a"); const count = await links.count(); let seen = 0;
  for (let i = 0; i < count; i++) { await links.nth(i).focus(); const vis = await links.nth(i).evaluate((e) => { const s = getComputedStyle(e); return (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || s.textDecorationLine.includes("underline"); }); if (vis) seen++; }
  ok(count > 0 && seen === count, `${name}: all ${count} footer links show a focus indicator when focused`, { count, seen });
  const addr = await page.getByTestId("footer-address").innerText().catch(() => "");
  ok(!/https?:\/\//i.test(addr), `${name}: the footer address is text, never a web address`, addr);
  await ctx.close();
}
let browser;
try {
  await up(VARIANTS.A); await up(VARIANTS.B);
  browser = await chromium.launch();
  const a = `http://127.0.0.1:${VARIANTS.A.port}`, b = `http://127.0.0.1:${VARIANTS.B.port}`;
  await common(browser, "A", a); await common(browser, "B", b);
  { const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } }); const page = await ctx.newPage(); await page.goto(a + "/about", { waitUntil: "networkidle" });
    const sec = page.getByTestId("about-college"); ok(await sec.count() === 1, "A: the About page has the 'About the college' section");
    const t = await sec.innerText();
    ok(/Institute of Leadership, Entrepreneurship and Development/.test(t), "A: full college name shown");
    ok(/2010/.test(t) && /Maulana Abul Kalam Azad University of Technology/.test(t), "A: established 2010 and the affiliation are shown");
    ok(/\+91 9163122222/.test(t) && /contact@ilead\.net\.in/.test(t), "A: admissions phone and e-mail are shown");
    ok(await sec.locator("a[href='tel:+919163122222']").count() === 1 && await sec.locator("a[href='mailto:contact@ilead.net.in']").count() === 1, "A: phone and e-mail are real tel: and mailto: links");
    ok(await sec.locator("a[href='https://ilead.net.in/']").count() === 1, "A: the official website link is shown");
    ok(!/AICTE|UGC/.test(t), "A: no AICTE/UGC approval is claimed (not confirmed on the official pages)");
    ok(!/film, science|short professional/.test(t), "A: the summary does not mention things the About page does not say");
    ok(await page.locator("main a[href='https://www.youtube.com/@removed-station-link']").count() === 1, "A: the About page links the station YouTube address");
    ok(/Details as published on the college/.test(t), "A: the source note is shown");
    await page.goto(a + "/#main", { waitUntil: "networkidle" });
    ok(await page.locator("[data-testid=site-footer] a[href='https://ilead.net.in/']").count() === 1, "A: the footer links the college name to the official site");
    await ctx.close(); }
  { const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } }); const page = await ctx.newPage(); await page.goto(b + "/about", { waitUntil: "networkidle" });
    ok(await page.getByTestId("about-college").count() === 0, "B: with every college value set empty there is no 'About the college' section (no empty box, no placeholder)");
    ok(!/Institute of Leadership|Maulana Abul|9163122222|contact@ilead/.test(await page.locator("main").innerText()), "B: none of the college facts appear anywhere on the About page");
    await page.goto(b + "/#main", { waitUntil: "networkidle" });
    ok(await page.locator("[data-testid=site-footer] a[href^='https://ilead.net.in']").count() === 0, "B: the footer has no link to the college site");
    ok(/The student-run radio of iLEAD College, Kolkata\./.test(await page.getByTestId("footer-tagline").innerText()), "B: the footer still names the college (plain text)");
    const addr = await page.getByTestId("footer-address").innerText();
    ok(/Matheswartala/.test(addr) && !/google|http/i.test(addr), "B: a web address given as the station address is NOT shown; the confirmed address is", addr);
    await ctx.close(); }
} catch (e) { ok(false, String(e.message).split("\n")[0]); }
finally { await browser?.close(); stop(); await sleep(300); for (const d of [VARIANTS.A.dist, VARIANTS.B.dist]) if (!process.env.COLLEGE_E2E_KEEP) fs.rmSync(d, { recursive: true, force: true }); }
console.log(`${n - failed}/${n} checks passed`); process.exit(failed ? 1 : 0);
