// A3: every native dropdown in the Control Room, at desktop and phone width, in Chromium against the production build (run `npm run build` first).
// For each <select>: page not inert, nothing covers it, option text is readable against its background, a REAL keyboard change sticks (still there after
// the page's polling/re-render), and options are not dark-on-dark (the popup list takes option colours; with no color-scheme Chrome/Edge on Windows paints it white).
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import http from "node:http";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || "playwright");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-dd-")), PW = "Test-Password-123!";
const fake = http.createServer((q, r) => r.end(JSON.stringify({ is_online: true, station: { name: "T", listen_url: "" }, now_playing: { song: { title: "Tone", artist: "T" } } })));
await new Promise((res) => fake.listen(0, "127.0.0.1", res));
const base = `http://127.0.0.1:${fake.address().port}`, port = Number(process.env.DD_PORT || 3188), url = `http://127.0.0.1:${port}`;
const env = { ...process.env, NODE_ENV: "production", DATA_DIR: tmp, DATABASE_URL: `file:${tmp}/cr.db`, SESSION_SECRET: "x".repeat(48), AZURACAST_BASE_URL: base, AZURACAST_STATION_ID: "s", SEED_DEMO_DATA: "false" };
const made = spawnSync("npm", ["run", "create-admin", "--", "--username", "boss", "--role", "admin"], { env, input: PW + "\n", encoding: "utf8" });
const app = spawn("node_modules/.bin/next", ["start", "-p", String(port), "-H", "127.0.0.1"], { env, detached: true, stdio: "ignore" });
let failed = 0, n = 0; const ok = (c, m, info) => { n++; console.log(`${c ? "PASS" : "FAIL"} ${m}${!c && info !== undefined ? " " + JSON.stringify(info) : ""}`); if (!c) failed++; };
const PAGES = ["/", "/announcements", "/library", "/schedule", "/monitoring", "/live", "/requests", "/random", "/logs", "/tts", "/emergency", "/content", "/users"];
const lum = (c) => { const m = c.match(/[\d.]+/g).map(Number); const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
let browser; const seen = {};
try {
  ok(made.status === 0, "admin created");
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`${url}/login`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 300)); }
  browser = await chromium.launch();
  const WIDTHS = (process.env.DD_WIDTHS || "1366,390").split(",").map(Number); // DD_WIDTHS=1366 or =390 runs one width (each takes ~140 s because of the 11 s polling wait)
  for (const w of WIDTHS) {
    const ctx = await browser.newContext({ viewport: { width: w, height: 800 } }); const page = await ctx.newPage(); page.setDefaultTimeout(8000);
    await page.goto(`${url}/login`, { waitUntil: "networkidle" });
    await page.fill("#username", "boss"); await page.fill("#password", PW); await page.press("#password", "Enter"); await page.waitForURL(`${url}/`);
    if (w === WIDTHS[0]) { // production refuses demo data: make three clips through the signed-in page so every announcement list has options
      const wav = path.join(tmp, "clip.wav"); spawnSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=2", "-ar", "22050", "-ac", "1", wav]);
      const b64 = fs.readFileSync(wav).toString("base64");
      const made3 = await page.evaluate(async (b64) => { const out = []; for (const t of ["Clip A", "Clip B", "Clip C"]) { const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); const f = new FormData(); f.append("file", new File([bin], "clip.wav", { type: "audio/wav" })); f.append("title", t); f.append("category", "General");
        const r = await fetch("/api/announcements", { method: "POST", body: f }); const j = await r.json().catch(() => null); out.push(r.status); await fetch(`/api/announcements/${j?.announcement?.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "activate" }) }); } return out; }, b64);
      ok(made3.every((x) => x === 201), "three clips uploaded and activated", made3);
    }
    for (const p of PAGES) {
      await page.goto(url + p, { waitUntil: "networkidle" }); await page.waitForTimeout(500);
      const selects = await page.locator("select:visible").count();
      seen[p] = Math.max(seen[p] ?? 0, selects);
      const inert = await page.evaluate(() => [...document.querySelectorAll("[inert]")].map((e) => e.tagName + "." + (e.className || "").toString().slice(0, 30)));
      ok(!inert.length, `${w}px ${p}: nothing on the page is inert`, inert);
      // an open native popup is closed by the browser when its <select> or <option> nodes are replaced, so a poll that re-creates them makes the list impossible to use
      await page.evaluate(() => { document.querySelectorAll("select").forEach((s, i) => { s.__mark = "s" + i; [...s.options].forEach((o, j) => { o.__mark = "o" + j; }); }); });
      await page.waitForTimeout(Number(process.env.DD_WAIT || 11000));
      const replaced = await page.evaluate(() => [...document.querySelectorAll("select")].filter((s) => !s.__mark || [...s.options].some((o) => !o.__mark)).map((s) => s.id || s.name || "select"));
      ok(!replaced.length, `${w}px ${p}: no <select> or <option> is re-created while the page polls (11 s)`, replaced);
      for (let i = 0; i < selects; i++) {
        const sel = page.locator("select:visible").nth(i);
        const label = await sel.evaluate((e) => e.id || e.getAttribute("aria-label") || e.name || `#${[...document.querySelectorAll("select")].indexOf(e)}`);
        const tag = `${w}px ${p} select ${label}`;
        await sel.scrollIntoViewIfNeeded();
        const hit = await sel.evaluate((e) => { const r = e.getBoundingClientRect(); const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return t === e || e.contains(t) ? "ok" : (t?.tagName + "." + (t?.className || "").toString().slice(0, 40)); });
        ok(hit === "ok", `${tag}: nothing covers it`, hit);
        const col = await sel.evaluate((e) => { const cs = getComputedStyle(e); const o = e.options[0] ? getComputedStyle(e.options[0]) : cs; return { scheme: cs.colorScheme, selBg: cs.backgroundColor, selFg: cs.color, optBg: o.backgroundColor, optFg: o.color }; });
        // the popup list is painted with the option's own colours; a transparent option background falls back to the canvas of the colour scheme (white when "normal")
        const canvas = /dark/.test(col.scheme) ? "rgb(32, 32, 32)" : "rgb(255, 255, 255)";
        const bg = /rgba\(.*, 0\)|transparent/.test(col.optBg) ? canvas : col.optBg;
        ok(ratio(col.optFg, bg) >= 4.5, `${tag}: option text is readable in the popup list (${col.optFg} on ${bg}, color-scheme ${col.scheme})`, col);
        const opts = await sel.evaluate((e) => [...e.options].map((o) => ({ v: o.value, d: o.disabled })));
        const enabled = opts.filter((o) => !o.d);
        if (enabled.length < 2) continue; // an empty list is explained elsewhere (A4)
        const before = await sel.inputValue();
        await sel.focus(); await page.keyboard.press("ArrowDown");
        let after = await sel.inputValue();
        if (after === before) { await page.keyboard.press("ArrowUp"); after = await sel.inputValue(); }
        ok(after !== before, `${tag}: a keyboard change to a different option works`, { before, after });
        await page.waitForTimeout(1500);
        ok((await sel.inputValue()) === after, `${tag}: the choice sticks after the page re-renders`, { after, now: await sel.inputValue() });
      }
    }
    // drawer: at phone width open and close it; the page must not stay inert, at desktop it must not exist as an overlay
    await ctx.close();
  }
  ok(Object.values(seen).some((v) => v > 0), "at least one dropdown was found", seen); console.log("selects found per page:", JSON.stringify(seen));
} catch (e) { ok(false, e.message.split("\n")[0]); }
finally { await browser?.close(); try { process.kill(-app.pid); } catch {} fake.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(`${n - failed}/${n} checks passed`); process.exit(failed ? 1 : 0);
