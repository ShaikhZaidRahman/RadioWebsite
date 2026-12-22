// The Emergency page in a real browser (Chromium), against a production build with the SIMULATED backend: nothing is broadcast.
// Needs `npm run build` and Playwright: PLAYWRIGHT_MODULE=/opt/npm-tools/node_modules/playwright npm run test:emergency:browser
// Covers: the page renders under the CSP, starting is blocked while the output is off, the administrator picks a clip and switches it on,
// the start dialog refuses anything but the exact word EMERGENCY, a mistyped word starts nothing, the right word starts it, the page shows ACTIVE,
// stop asks for confirmation, and the events list and audit log show what happened. Never run on a real PA: it is a simulation only.
import { spawn, spawnSync } from "node:child_process";
import { startAzuraStub } from "./azura-stub.mjs";
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || "playwright");
const ROOT = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-emb-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0, failed = 0;
const ok = (c, m, info) => { n++; if (c) console.log("ok -", m); else { failed++; console.log("FAIL -", m, info === undefined ? "" : JSON.stringify(info)); } };
const kids = [];
const stop = () => kids.forEach((k) => { try { process.kill(-k.pid, "SIGKILL"); } catch { /* gone */ } });
const port = 5900 + Math.floor(Math.random() * 300), url = `http://127.0.0.1:${port}`;
const PASSWORD = "Correct-horse-battery-1";
const azura = await startAzuraStub(); // AzuraCast must look connected, or the "not connected" layer covers every page
const env = { ...process.env, NODE_ENV: "production", DATA_DIR: tmp, DATABASE_URL: process.env.CR_DATABASE_URL || `file:${path.join(tmp, "cr.db")}`,
  SESSION_SECRET: randomBytes(32).toString("hex"), WEBSITE_REQUESTS_TOKEN: "", WEBSITE_READ_TOKEN: "", SEED_DEMO_DATA: "false", AZURACAST_BASE_URL: azura.origin, AZURACAST_STATION_ID: "s", ANNOUNCEMENT_BACKEND: "simulated" };
const go = async (page, u) => { await page.goto(u, { waitUntil: "load" }); await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => {}); };

let browser;
try {
  const made = spawnSync("npm", ["run", "create-admin", "--", "--username", "embboss", "--role", "admin"], { cwd: ROOT, env, input: PASSWORD + "\n", encoding: "utf8" });
  ok(made.status === 0, "administrator created", made.stderr);
  const log = path.join(tmp, "cr.log"), out = fs.openSync(log, "a");
  kids.push(spawn(path.join(ROOT, "node_modules/.bin/next"), ["start", "-p", String(port), "-H", "127.0.0.1"], { cwd: ROOT, env, detached: true, stdio: ["ignore", out, out] }));
  let up = false; for (let i = 0; i < 100 && !up; i++) { try { up = (await fetch(`${url}/login`)).status === 200; } catch { /* not up */ } if (!up) await sleep(300); }
  ok(up, "control room (production, simulated backend) is up", fs.readFileSync(log, "utf8").slice(-300));

  browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(() => { window.__csp = []; document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI || "inline"}`)); });
  const page = await ctx.newPage(); const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  const api = async (p, init) => page.evaluate(async ([p2, i]) => { const r = await fetch(p2, i); return { status: r.status, body: await r.text() }; }, [p, init]);

  await go(page, `${url}/login`);
  await page.fill("#username", "embboss"); await page.fill("#password", PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click(); await page.waitForURL(`${url}/`, { timeout: 15_000 });
  // A4 empty state: a fresh database has no clips. The page must say so and point to the Audio library, and offer an upload box.
  await go(page, `${url}/emergency`);
  await page.locator("#em-clip").waitFor({ timeout: 10_000 });
  ok(await page.getByText(/No clip can be chosen yet/).isVisible(), "A4: with no clips the page explains why the list is empty");
  ok((await page.locator("a[href='/library']", { hasText: "Audio library" }).count()) >= 1, "A4: the empty state links to the Audio library");
  ok(await page.locator("#em-up-file").isVisible() && await page.getByRole("button", { name: "Upload and choose" }).isVisible(), "A4: an upload box is on the page");
  // production refuses demo data, so make one clip: a 2 s tone WAV, uploaded through the signed-in page, then activated
  const wav = path.join(tmp, "clip.wav");
  ok(spawnSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=2", "-ar", "22050", "-ac", "1", wav], { encoding: "utf8" }).status === 0, "test clip created with ffmpeg");
  const wavB64 = fs.readFileSync(wav).toString("base64");
  const upl = await page.evaluate(async (b64) => { const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); const f = new FormData(); f.append("file", new File([bin], "clip.wav", { type: "audio/wav" })); f.append("title", "Browser test clip"); f.append("category", "General");
    const r = await fetch("/api/announcements", { method: "POST", body: f }); return { status: r.status, body: await r.json().catch(() => null) }; }, wavB64);
  ok(upl.status === 201, "clip uploaded", upl);
  const act = await page.evaluate(async (id) => { const r = await fetch(`/api/announcements/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "activate" }) }); return r.status; }, upl.body?.announcement?.id);
  ok(act === 200, "clip activated", act);
  await page.getByRole("link", { name: "Emergency output" }).click(); await page.waitForURL(`${url}/emergency`, { timeout: 10_000 });
  await page.getByRole("heading", { name: "Emergency output" }).waitFor({ timeout: 10_000 });   // the route skeleton shows first
  ok(await page.getByRole("heading", { name: "Emergency output" }).isVisible(), "the sidebar link 'Emergency output' opens the page");
  await page.getByText("Switched OFF", { exact: true }).waitFor({ timeout: 10_000 });
  ok(await page.getByText(/Not connected to the broadcast system: nothing is sent to any engine and nothing is broadcast/).isVisible(), "the page still says that no real broadcast happens (neutral wording, replaces the old \"SIMULATED: nothing is sent\" check)");
  ok((await page.locator("body").innerText()).indexOf("SIMULATED") === -1, "the old SIMULATED banner text is gone from the Emergency page");
  const startBtn = page.getByRole("button", { name: "Start emergency broadcast" });
  ok(await startBtn.isDisabled(), "Start is disabled while the output is switched off and no clip is chosen");
  ok(await page.getByRole("button", { name: "Stop" }).isDisabled(), "Stop is disabled while nothing is playing");
  ok(await page.getByRole("button", { name: "Switch on" }).isDisabled(), "Switch on is disabled until a clip is chosen");

  // the API refuses too, from the same signed-in browser session
  const direct = await api("/api/emergency/start", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirm: "EMERGENCY" }) });
  ok(direct.status >= 400 && direct.status < 500, "the start API refuses while the output is off", direct);

  // A4: upload a clip ON THIS PAGE (same validation as the library), and it is chosen in the list
  await page.fill("#em-up-title", "Uploaded here");
  await page.getByRole("button", { name: "Upload and choose" }).click();
  await page.getByText("Choose an audio file first.").waitFor({ timeout: 5000 });
  ok(true, "A4: pressing upload with no file gives a clear message");
  const bad = path.join(tmp, "fake.mp3"); fs.writeFileSync(bad, "MZ this is not audio at all, just a renamed program................");
  await page.setInputFiles("#em-up-file", bad);
  const errBefore = errors.length;
  const [badResp] = await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/announcements") && r.request().method() === "POST", { timeout: 8000 }),
    page.getByRole("button", { name: "Upload and choose" }).click(),
  ]);
  ok(badResp.status() === 415, "A4: the server answers 415 to the renamed file", badResp.status());
  await page.locator("[role=alert], [role=status]", { hasText: /audio|not a valid|accepted|could not/i }).first().waitFor({ timeout: 8000 }).catch(() => {});
  ok(await page.locator("#em-clip option", { hasText: "Uploaded here" }).count() === 0, "A4: a renamed non-audio file is refused and not added to the list");
  for (let i = 0; i < 40 && errors.length === errBefore; i++) await page.waitForTimeout(100);
  const refusedUpload = errors.splice(errBefore);   // asserted here, so the strict console check at the end stays as it was
  ok(refusedUpload.length === 1 && /status of 415/.test(refusedUpload[0]), "A4: the only console error from the refused upload is its 415", refusedUpload);
  await page.setInputFiles("#em-up-file", wav);
  await page.getByRole("button", { name: "Upload and choose" }).click();
  await page.getByText(/Clip uploaded and chosen/).waitFor({ timeout: 15_000 });
  const chosen = await page.locator("#em-clip").evaluate((el) => ({ v: el.value, t: el.selectedOptions[0]?.textContent }));
  ok(chosen.v !== "" && chosen.t === "Uploaded here", "A4: after the upload the new clip is selected in the list", chosen);
  await page.getByRole("button", { name: "Save clip" }).click();
  await page.getByText("Clip saved").waitFor({ timeout: 10_000 });
  ok(await page.locator("strong", { hasText: "Uploaded here" }).first().waitFor({ state: "visible", timeout: 8000 }).then(() => true, () => false), "A4: Save clip keeps it (the Clip: line shows the uploaded title)");

  // administrator picks a clip and switches it on
  const options = await page.locator("#em-clip option").evaluateAll((els) => els.map((e) => ({ v: e.value, t: e.textContent })).filter((o) => o.v));
  ok(options.length > 0, "the clip list offers at least one active announcement that is not in the random pool", options);
  await page.selectOption("#em-clip", options[0].v);
  await page.getByRole("button", { name: "Save clip" }).click();
  await page.getByText("Clip saved").waitFor({ timeout: 10_000 });
  // Session 39: wait for the settings to reload (the title is drawn after the toast) and look at the <strong> in the "Clip:" line, not at the hidden <option> that also holds the title.
  ok(await page.locator("strong", { hasText: options[0].t }).first().waitFor({ state: "visible", timeout: 8000 }).then(() => true, () => false), "after Save clip, the chosen clip title is shown");
  await page.getByRole("button", { name: "Switch on" }).click();
  await page.getByText("Switched ON", { exact: true }).waitFor({ timeout: 10_000 });
  ok(await startBtn.isEnabled(), "after switching on, Start is enabled");

  // start dialog: wrong words start nothing
  await startBtn.click();
  const dlg = page.getByRole("alertdialog");
  ok(await dlg.isVisible() && /Type EMERGENCY to confirm/.test(await dlg.innerText()), "the start dialog asks for the typed word");
  await page.fill("#em-type", "emergency");
  await dlg.getByRole("button", { name: "Start now" }).click(); await sleep(800);
  ok(await page.getByText(/ACTIVE since/).count() === 0 && (await api("/api/emergency")).body.includes('"active":null'), "lower case 'emergency' starts nothing");
  await page.fill("#em-type", "EMERGENCY ");
  await dlg.getByRole("button", { name: "Start now" }).click(); await sleep(800);
  ok(await page.getByText(/ACTIVE since/).count() === 0, "'EMERGENCY ' with a trailing space starts nothing");
  // cancel closes it and clears the word
  await dlg.getByRole("button", { name: /Cancel/ }).click();
  ok(await dlg.count() === 0, "Cancel closes the dialog");
  await startBtn.click(); ok(await page.inputValue("#em-type") === "", "reopening the dialog shows an empty word box (the word is not remembered)");

  // the right word starts it
  await page.fill("#em-type", "EMERGENCY");
  await page.getByRole("alertdialog").getByRole("button", { name: "Start now" }).click();
  await page.getByText("Emergency broadcast started").waitFor({ timeout: 10_000 });
  await page.getByText(/ACTIVE since/).waitFor({ timeout: 10_000 });
  ok(true, "typing EMERGENCY starts it and the page shows ACTIVE since ... started by embboss");
  ok(await startBtn.isDisabled(), "Start is disabled while active");
  ok(await page.getByRole("button", { name: "Save clip" }).isDisabled(), "settings cannot be changed while active");

  // stop asks for confirmation
  await page.getByRole("button", { name: "Stop" }).click();
  ok(await page.getByRole("alertdialog").getByText(/returns to its normal programme/).isVisible(), "Stop opens a confirmation dialog");
  await page.getByRole("alertdialog").getByRole("button", { name: /Cancel/ }).click();
  ok(await page.getByText(/ACTIVE since/).isVisible(), "cancelling the stop dialog leaves it active");
  await page.getByRole("button", { name: "Stop" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Stop" }).click();
  await page.getByText("Emergency broadcast stopped").waitFor({ timeout: 10_000 });
  await page.getByText("Ready. Nothing is playing.").waitFor({ timeout: 10_000 });
  ok(true, "confirming Stop ends it and the page returns to 'Ready. Nothing is playing.'");
  const ev = await page.locator("section[aria-label='Recent emergency events'] li").allInnerTexts();
  ok(ev.length >= 1 && ev.some((t) => /embboss/.test(t) && /\(simulated\)/.test(t)), "the events list shows the event, by embboss, marked simulated", ev);

  // audit trail
  const audit = await api("/api/logs?limit=100");
  ok(audit.status === 200 && /emergency/i.test(audit.body), "the activity log has emergency entries", audit.body.slice(0, 200));
  // the only console error allowed is the browser's note about the ONE refused call made on purpose above (HTTP 409: output is off)
  ok((await page.evaluate(() => window.__csp)).length === 0 && errors.length === 1 && /status of 409/.test(errors[0]), "no CSP violations; the only console error is the one deliberate refused call (409)", { v: await page.evaluate(() => window.__csp), errors: errors.slice(0, 3) });
} catch (e) {
  ok(false, "unexpected error: " + (e && e.stack || e));
} finally {
  try { await browser?.close(); } catch { /* gone */ }
  stop();
}
console.log(failed ? `\n${failed} FAILED of ${n}` : `\nall ${n} emergency browser checks passed`);
process.exit(failed ? 1 : 0);
