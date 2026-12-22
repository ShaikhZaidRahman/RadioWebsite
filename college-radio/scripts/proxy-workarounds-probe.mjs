// Manual probe (not part of the default suites): are the two workarounds in src/proxy.ts still needed?
// Usage: node scripts/proxy-workarounds-probe.mjs <url-of-normal-build> <url-of-build-without-the-two-guards>
// The second build is a copy of the app whose proxy() no longer calls badPath() and publicFileGuard(), built and started with `next start`.
// Exit 0 = the normal build answers 400/405/416 as expected AND the build without the guards answers 500 (workarounds still needed).
// Exit 3 = the build WITHOUT the guards already answers correctly (the workaround is no longer needed: remove it only with a passing test).
// Exit 1 = the normal build is wrong. Exit 2 = bad usage.
import http from "node:http";
const [withUrl, withoutUrl] = process.argv.slice(2);
if (!withUrl || !withoutUrl) { console.error("usage: node scripts/proxy-workarounds-probe.mjs <url-with> <url-without>"); process.exit(2); }
function req(base, method, path, headers = {}) {
  return new Promise((resolve) => {
    const u = new URL(base);
    const r = http.request({ host: u.hostname, port: u.port, method, path, headers }, (res) => { res.resume(); res.on("end", () => resolve(res.statusCode)); });
    r.on("error", () => resolve(0)); r.end();
  });
}
const FILE = "/demo/sample-episode.mp3";
const cases = [
  ["badPath", "GET", "/shows/%", {}, 400],
  ["badPath", "GET", "/shows/%E0%A4%A", {}, 400],
  ["badPath", "GET", "/rjs/%zz", {}, 400],
  ["publicFileGuard", "POST", FILE, {}, 405],
  ["publicFileGuard", "DELETE", FILE, {}, 405],
  ["publicFileGuard", "GET", FILE, { Range: "bytes=999999999-" }, 416],
];
let bad = 0, removable = new Set();
for (const [guard, m, p, h, want] of cases) {
  const a = await req(withUrl, m, p, h), b = await req(withoutUrl, m, p, h);
  const okA = a === want, stillNeeded = b !== want;
  if (!okA) bad++;
  if (!stillNeeded) removable.add(guard);
  console.log(`${okA ? "PASS" : "FAIL"} ${guard} ${m} ${p}${h.Range ? " [" + h.Range + "]" : ""}: with=${a} (want ${want}) without=${b} ${stillNeeded ? "(guard still needed)" : "(NOT needed any more)"}`);
}
for (const [m, p, h, want] of [["GET", "/", {}, 200], ["GET", FILE, {}, 200], ["GET", FILE, { Range: "bytes=0-9" }, 206]]) {
  const a = await req(withUrl, m, p, h); if (a !== want) { bad++; console.log(`FAIL normal ${m} ${p}: ${a} (want ${want})`); } else console.log(`PASS normal ${m} ${p}${h.Range ? " [" + h.Range + "]" : ""}: ${a}`);
}
if (bad) process.exit(1);
if (removable.size) { console.log("NOT NEEDED ANY MORE:", [...removable].join(", ")); process.exit(3); }
console.log("RESULT: both workarounds are still needed.");
