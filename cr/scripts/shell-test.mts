// Part 15: the small server-side helpers behind the footer and the "AzuraCast not connected" layer.
// Run: npm run test:shell   (no server, no database)
process.env.AZURACAST_BASE_URL = "http://user:pw@host.example:8080/api/";
process.env.AZURACAST_STATION_ID = "s";
process.env.AZURACAST_API_KEY = "KEY-123-SECRET";
let n = 0, failed = 0; const ok = (c: boolean, m: string, info?: unknown) => { n++; console.log(`${c ? "PASS" : "FAIL"} ${m}${!c && info !== undefined ? " " + JSON.stringify(info) : ""}`); if (!c) failed++; };
const cfg = await import("../src/lib/config.ts");
ok(cfg.azuraOrigin() === "http://host.example:8080", "azuraOrigin: scheme + host + port only, no credentials, no path", cfg.azuraOrigin());
ok(cfg.azuraConfigured() === true, "azuraConfigured is true with both values set");
ok(cfg.safeReason("Could not reach AzuraCast: Request cannot be constructed from a URL that includes credentials: http://user:pw@host.example:8080/api") === "Could not reach AzuraCast: Request cannot be constructed from a URL that includes credentials: http://host.example:8080/api", "safeReason strips credentials inside a URL");
ok(cfg.safeReason("bad KEY-123-SECRET here") === "bad [hidden] here", "safeReason hides the API key");
ok(cfg.safeReason(null) === null && cfg.safeReason("AzuraCast responded with HTTP 503") === "AzuraCast responded with HTTP 503", "safeReason leaves ordinary reasons alone");
const url = (v: string | undefined) => { if (v === undefined) delete process.env.PUBLIC_WEBSITE_URL; else process.env.PUBLIC_WEBSITE_URL = v; return cfg.publicWebsiteUrl(); };
ok(url(undefined) === "" && url("") === "" && url("   ") === "", "publicWebsiteUrl: unset or blank gives nothing (no invented link)");
ok(url("https://example.org") === "https://example.org/", "publicWebsiteUrl: a valid https address is kept");
ok(url("javascript:alert(1)") === "" && url("ftp://x.org") === "" && url("not a url") === "", "publicWebsiteUrl: only http(s) addresses are accepted");
ok(url("https://u:p@example.org/") === "", "publicWebsiteUrl: an address with credentials is refused");
// Part 15 task 6: music ducking settings (src/lib/duck.ts). Nonsense falls back to the default and is reported, never half-applied.
const duck = await import("../src/lib/duck.ts");
const dk = (e: Record<string, string>) => duck.parseDuck(e);
const D = duck.DUCK_DEFAULTS;
ok(D.levelPercent === 5 && D.fadeDownSec === 1 && D.fadeUpSec === 2, "duck defaults: 5 percent, 1 s down, 2 s up", D);
ok(JSON.stringify({ ...dk({}), warnings: 0 }) === JSON.stringify({ ...D, warnings: 0 }) && dk({}).warnings.length === 0, "duck: nothing set gives the defaults and no warning");
ok(dk({ CR_DUCK_LEVEL_PERCENT: "10", CR_DUCK_FADE_DOWN_SEC: "0.5", CR_DUCK_FADE_UP_SEC: "3" }).levelPercent === 10 && dk({ CR_DUCK_FADE_DOWN_SEC: "0.5" }).fadeDownSec === 0.5 && dk({ CR_DUCK_FADE_UP_SEC: "3" }).fadeUpSec === 3, "duck: valid values are used");
const bad = dk({ CR_DUCK_LEVEL_PERCENT: "abc", CR_DUCK_FADE_DOWN_SEC: "-1", CR_DUCK_FADE_UP_SEC: "9999" });
ok(bad.levelPercent === 5 && bad.fadeDownSec === 1 && bad.fadeUpSec === 2 && bad.warnings.length === 3, "duck: text, negative and huge values fall back to the defaults, one warning each", bad);
ok(dk({ CR_DUCK_LEVEL_PERCENT: "0" }).levelPercent === 5 && dk({ CR_DUCK_LEVEL_PERCENT: "80" }).levelPercent === 5 && dk({ CR_DUCK_LEVEL_PERCENT: "NaN" }).levelPercent === 5 && dk({ CR_DUCK_LEVEL_PERCENT: "Infinity" }).levelPercent === 5, "duck: level 0 (mute), above 50 (hardly a duck), NaN and Infinity are rejected");
ok(dk({ CR_DUCK_LEVEL_PERCENT: "  7 " }).levelPercent === 7 && dk({ CR_DUCK_LEVEL_PERCENT: "" }).warnings.length === 0, "duck: spaces are trimmed, an empty value means default without a warning");
ok(Math.abs(duck.percentToDb(5) + 26.02) < 0.01 && Math.abs(duck.percentToDb(20) + 13.98) < 0.01, "percentToDb: 5 percent = -26.0 dB, 20 percent = -14.0 dB");
console.log(`${n - failed}/${n} checks passed`); process.exit(failed ? 1 : 0);
