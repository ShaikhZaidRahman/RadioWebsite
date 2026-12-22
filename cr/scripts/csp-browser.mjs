// Control room pages under the per-request nonce CSP (src/proxy.ts), in a real browser. Needs a production build (npm run build) and Playwright
// with Chromium: PLAYWRIGHT_MODULE=/opt/npm-tools/node_modules/playwright npm run test:csp
// SQLite by default, or CR_DATABASE_URL=<EMPTY PostgreSQL database> (npm run test:csp:pg). Announcements stay SIMULATED.
import { spawn, spawnSync } from "node:child_process";
import { startAzuraStub } from "./azura-stub.mjs";
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || "playwright");
const ROOT = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-csp-"));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0, failed = 0;
const ok = (c, m, info) => { n++; if (c) console.log("ok -", m); else { failed++; console.log("FAIL -", m, info === undefined ? "" : JSON.stringify(info)); } };
const kids = [];
const stop = () => kids.forEach(k => { try { process.kill(-k.pid, "SIGKILL"); } catch { /* gone */ } });
const port = 5500 + Math.floor(Math.random() * 300), url = `http://127.0.0.1:${port}`;
const PASSWORD = "Correct-horse-battery-1";
const azura = await startAzuraStub(); // AzuraCast must look connected, or the "not connected" layer covers every page
const env = { ...process.env, NODE_ENV: "production", DATA_DIR: tmp, DATABASE_URL: process.env.CR_DATABASE_URL || `file:${path.join(tmp, "cr.db")}`,
  SESSION_SECRET: randomBytes(32).toString("hex"), WEBSITE_REQUESTS_TOKEN: "", WEBSITE_READ_TOKEN: "", SEED_DEMO_DATA: "false", AZURACAST_BASE_URL: azura.origin, AZURACAST_STATION_ID: "s", ANNOUNCEMENT_BACKEND: "simulated" };
const FIXED = "default-src 'none'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'";
const nonceOf = h => /'nonce-([^']+)'/.exec(h || "")?.[1];
const go = async (page, u) => { await page.goto(u, { waitUntil: "load" }); await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => {}); };

let browser;
try {
  const made = spawnSync("npm", ["run", "create-admin", "--", "--username", "cspboss", "--role", "admin"], { cwd: ROOT, env, input: PASSWORD + "\n", encoding: "utf8" });
  ok(made.status === 0, "administrator created", made.stderr);
  const log = path.join(tmp, "cr.log"), out = fs.openSync(log, "a");
  kids.push(spawn(path.join(ROOT, "node_modules/.bin/next"), ["start", "-p", String(port), "-H", "127.0.0.1"], { cwd: ROOT, env, detached: true, stdio: ["ignore", out, out] }));
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`${url}/login`)).status === 200) break; } catch { /* not up */ } await sleep(300); }

  // ---- headers and markup (no browser) ----
  const html = async p => { const r = await fetch(`${url}${p}`, { redirect: "manual" }); return { status: r.status, csp: r.headers.get("content-security-policy") || "", body: await r.text() }; };
  const a = await html("/login"), b = await html("/login");
  const script = /(?:^|;\s*)script-src ([^;]*)/.exec(a.csp)?.[1] || "";
  ok(a.status === 200 && !!nonceOf(a.csp) && script.includes("'strict-dynamic'") && !script.includes("'unsafe-inline'") && !script.includes("'unsafe-eval'"), "/login: script-src has a nonce and 'strict-dynamic', no unsafe-inline / unsafe-eval", script);
  ok(nonceOf(a.csp) && nonceOf(a.csp) !== nonceOf(b.csp), "/login: the nonce is different on every request (the page is no longer static)");
  const tags = [...a.body.matchAll(/<script\b([^>]*)>/g)].map(m => m[1]);
  ok(tags.length > 0 && tags.every(t => t.includes(`nonce="${nonceOf(a.csp)}"`)), `/login: every script tag carries this request's nonce (${tags.length} tags)`, tags.filter(t => !t.includes(`nonce="${nonceOf(a.csp)}"`)).slice(0, 3));
  const r1 = await fetch(`${url}/`, { redirect: "manual" });
  ok(r1.status === 307 && /\/login$/.test(r1.headers.get("location") || "") && r1.headers.get("content-security-policy") === FIXED, "a page without a session still redirects to /login (the redirect carries the fixed CSP)");
  const api = await fetch(`${url}/api/health`);
  ok(api.headers.get("content-security-policy") === FIXED && api.headers.get("x-frame-options") === "DENY", "/api/* keeps the fixed locked-down CSP");
  const api401 = await fetch(`${url}/api/requests`);
  ok(api401.status === 401 && api401.headers.get("content-security-policy") === FIXED, "an API error answer carries the fixed CSP too");

  // ---- browser ----
  browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(() => { window.__csp = []; document.addEventListener("securitypolicyviolation", e => window.__csp.push(`${e.violatedDirective} ${e.blockedURI || "inline"}`)); });
  const page = await ctx.newPage(); const errors = [];
  page.on("console", m => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });
  page.on("pageerror", e => errors.push(`pageerror: ${e.message}`));
  const viol = () => page.evaluate(() => window.__csp);

  await go(page, `${url}/login`);
  ok((await viol()).length === 0 && errors.length === 0, "login page: no violations, no console errors", { v: await viol(), errors });
  await page.fill("#username", "cspboss"); await page.fill("#password", PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click(); await page.waitForURL(`${url}/`, { timeout: 15_000 });
  ok(await page.getByRole("link", { name: "Website content" }).isVisible(), "login works under the CSP and the dashboard renders (client navigation present)");
  for (const [p, marker] of [["/", /./], ["/announcements", /./], ["/random", /Random announcements/i], ["/users", /Users & permissions/], ["/library", /./], ["/tts", /./], ["/schedule", /./], ["/requests", /./], ["/content", /Shows, RJs and podcasts/], ["/monitoring", /./], ["/live", /Go live/], ["/emergency", /./], ["/logs", /./]]) {
    errors.length = 0; await go(page, `${url}${p}`); await sleep(500);
    const text = await page.locator("main").innerText().catch(() => "");
    const v = await viol();
    ok(v.length === 0 && errors.length === 0 && marker.test(text) && text.length > 20, `${p}: renders with zero securitypolicyviolation events and zero console errors`, { v, errors: errors.slice(0, 3), text: text.slice(0, 80) });
  }
  // interactive: hydration really ran (client-side navigation and a form that needs JavaScript), on the new Website content page
  errors.length = 0; await go(page, `${url}/content`);
  { const w = page.getByTestId("schedule-source-warning"); // plan 6.1: one schedule source; the warning must be visible on the shows tab and absent on the other tabs
    ok(await w.isVisible() && /do NOT change what AzuraCast plays/i.test(await w.innerText()), "the Website content page (shows tab) shows the schedule-source warning");
    await page.getByRole("tab", { name: /RJ/ }).click(); ok(await w.count() === 0, "the schedule-source warning is not shown on the RJs tab");
    await page.getByRole("tab", { name: /Show/ }).click(); ok(await w.isVisible(), "the warning is shown again on the shows tab"); }
  await page.getByRole("button", { name: /Add show/ }).click();
  await page.fill("#c-slug", "csp-show"); await page.fill("#c-title", "CSP Show"); await page.fill("#c-schedule_text", "Mon-Fri 08:00-09:00"); await page.fill("#c-description", "created in a CSP test");
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByText("csp-show").waitFor({ timeout: 10_000 });
  ok(true, "the Website content page works under the CSP: a show was created from its form");
  await page.getByRole("link", { name: "Song requests" }).click(); await page.waitForURL(`${url}/requests`);
  ok((await viol()).length === 0 && errors.length === 0, "client-side navigation (sidebar link to Song requests) works, no violations", { v: await viol(), errors });
  const cookies = await ctx.cookies(); const ses = cookies.find(c => c.name === "cr_session");
  ok(!!ses && ses.httpOnly, "the session cookie is httpOnly");
  const authedRes = await ctx.request.get(`${url}/content`); const authedHtml = await authedRes.text(); const authedCsp = authedRes.headers()["content-security-policy"]; // one response: header and markup must match
  const t2 = [...authedHtml.matchAll(/<script\b([^>]*)>/g)].map(m => m[1]);
  ok(t2.length > 0 && t2.every(t => t.includes(`nonce="${nonceOf(authedCsp)}"`)), `/content (signed in): every script tag has the nonce (${t2.length} tags)`);

  // injected markup must not run; the real nonce is the control
  const inj = await ctx.newPage();
  await inj.route("**/logs", async route => {
    if (route.request().resourceType() !== "document") { await route.continue(); return; }
    const r = await route.fetch(); const nonce = nonceOf(r.headers()["content-security-policy"]);
    await route.fulfill({ response: r, body: (await r.text()).replace("</body>", `<script>window.__pwned=1</script><img src="/favicon.ico" onerror="window.__pwned2=1"><script nonce="${nonce}">window.__control=1</script></body>`) });
  });
  await go(inj, `${url}/logs`);
  const res = await inj.evaluate(() => ({ pwned: window.__pwned, pwned2: window.__pwned2, control: window.__control, v: window.__csp }));
  ok(res.pwned === undefined && res.pwned2 === undefined, "an injected inline script and an injected inline handler are blocked", res);
  ok(res.control === 1 && res.v.some(x => x.startsWith("script-src")), "control: the real nonce runs; the blocked injection is reported as a CSP violation", res);
  const logTxt = fs.readFileSync(log, "utf8");
  ok(!logTxt.includes(PASSWORD), "the server log does not contain the password");
} catch (e) { failed++; console.error(e); }
finally { await browser?.close(); stop(); await sleep(300); fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(failed ? `${failed} of ${n} checks FAILED` : `all ${n} control room CSP checks passed`);
process.exit(failed ? 1 : 0);
