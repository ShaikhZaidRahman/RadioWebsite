// Part 15 (sixth pass): the "Go live" page's connection details (src/lib/liveSource.ts). Pure checks, no server. Run: npm run test:live
import { liveSourceInfo } from "../src/lib/liveSource";
import { micConfig } from "../src/lib/liveMic";
let pass = 0, fail = 0;
const ok = (c: boolean, m: string, d?: unknown) => { if (c) { pass++; console.log("ok - " + m); } else { fail++; console.log("FAIL - " + m, d ?? ""); } };
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

let i = liveSourceInfo({});
ok(eq(i, { host: null, port: null, mount: null, hostFrom: null }), "nothing set: every value is null (the page says to copy it from AzuraCast, no guessed number)", i);
i = liveSourceInfo({ AZURACAST_BASE_URL: "https://radio.example.org:8443/", LIVE_SOURCE_PORT: "8005", LIVE_SOURCE_MOUNT: "/" });
ok(i.host === "radio.example.org" && i.hostFrom === "AZURACAST_BASE_URL" && i.port === 8005 && i.mount === "/", "host falls back to the AzuraCast address; port and mount as set", i);
i = liveSourceInfo({ AZURACAST_BASE_URL: "https://radio.example.org", LIVE_SOURCE_HOST: "live.example.org" });
ok(i.host === "live.example.org" && i.hostFrom === "LIVE_SOURCE_HOST", "LIVE_SOURCE_HOST wins over AZURACAST_BASE_URL", i);
i = liveSourceInfo({ LIVE_SOURCE_HOST: "bad host;<script>", AZURACAST_BASE_URL: "https://radio.example.org" });
ok(i.host === null, "a malformed LIVE_SOURCE_HOST is dropped, not replaced by another host and not echoed", i);
for (const p of ["0", "65536", "80.5", "abc", "-1", ""]) ok(liveSourceInfo({ LIVE_SOURCE_PORT: p }).port === null, `port '${p}' is refused`);
ok(liveSourceInfo({ LIVE_SOURCE_PORT: "65535" }).port === 65535 && liveSourceInfo({ LIVE_SOURCE_PORT: "1" }).port === 1, "ports 1 and 65535 are accepted");
for (const m of ["live", "/a b", "/<x>", "/" + "a".repeat(200), "//x?y"]) ok(liveSourceInfo({ LIVE_SOURCE_MOUNT: m }).mount === null, `mount '${m.slice(0, 12)}' is refused`);
ok(liveSourceInfo({ LIVE_SOURCE_MOUNT: "/live.mp3" }).mount === "/live.mp3", "mount /live.mp3 accepted");
ok(!JSON.stringify(liveSourceInfo({ AZURACAST_BASE_URL: "https://u:secret@radio.example.org/", AZURACAST_API_KEY: "k" })).includes("secret"), "no credential from the AzuraCast address or key ends up in the result");
// micConfig(): the desk microphone is off until host, port, user and password are all set
const full = { LIVE_SOURCE_HOST: "live.example.org", LIVE_SOURCE_PORT: "8005", LIVE_SOURCE_USER: "dj", LIVE_SOURCE_PASSWORD: "pw-secret" };
let m = micConfig(full);
ok(m.ready && m.reason === null && m.mount === "/" && !m.tls && m.idleSec === 10 && m.maxMinutes === 240, "all four set: ready, with mount /, no TLS, idle 10 s, limit 240 min", { ...m, password: undefined });
for (const k of Object.keys(full)) { const c = micConfig({ ...full, [k]: "" }); ok(!c.ready && c.reason!.includes(k) && !c.reason!.includes("pw-secret"), `without ${k}: not ready, the reason names it and no secret`, c.reason); }
ok(!micConfig({ ...full, LIVE_SOURCE_USER: "   " }).ready, "a user name of spaces only counts as missing");
for (const v of ["1", "true", "YES"]) ok(micConfig({ ...full, LIVE_SOURCE_TLS: v }).tls, `LIVE_SOURCE_TLS=${v} turns TLS on`);
ok(!micConfig({ ...full, LIVE_SOURCE_TLS: "0" }).tls, "LIVE_SOURCE_TLS=0 leaves TLS off");
m = micConfig({ ...full, LIVE_MIC_IDLE_SEC: "3", LIVE_MIC_MAX_MINUTES: "1440" });
ok(m.idleSec === 3 && m.maxMinutes === 1440, "idle 3 s and limit 1440 min are accepted", [m.idleSec, m.maxMinutes]);
for (const [a, b] of [["2", "0"], ["121", "1441"], ["4.5", "abc"]]) { const c = micConfig({ ...full, LIVE_MIC_IDLE_SEC: a, LIVE_MIC_MAX_MINUTES: b }); ok(c.idleSec === 10 && c.maxMinutes === 240, `idle '${a}' and limit '${b}' fall back to 10 and 240`, [c.idleSec, c.maxMinutes]); }
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
