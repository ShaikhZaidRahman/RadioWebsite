#!/usr/bin/env node
// Tests scripts/ops/host-check.mjs (fake /proc + /sys root, real temp filesystem, real host "runs and parses"), site-check.mjs (a local
// HTTP server that is up, erroring, blank, slow, flaky, redirecting, hanging) and cdn-spend.mjs (CSV and JSON exports written here),
// including the webhook rules shared with stream-monitor.mjs. No network beyond 127.0.0.1. NOT a real server, CDN or billing export.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { startHook, run, check, summary } from "./ops-testkit.mjs";

const HC = "scripts/ops/host-check.mjs", SC = "scripts/ops/site-check.mjs", CS = "scripts/ops/cdn-spend.mjs";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-mon-"));
const node = (script, args, env) => run("node", [script, ...args], env ? { env: { ...process.env, ...env } } : {});
const json = (r) => { try { return JSON.parse(r.out); } catch { return {}; } };

// ---------------- host-check ----------------
let n = 0;
function fakeRoot({ cpus = 4, load = "0.50 0.40 0.30", memTotal = 8000000, memAvail = 4000000, dev = "", tcp = [], tcp6 = [], ifaces = { lo: "unknown", eth0: "up" }, skip = [] } = {}) {
  const root = path.join(tmp, `root${n++}`), w = (p, t) => { fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true }); fs.writeFileSync(path.join(root, p), t); };
  if (!skip.includes("loadavg")) w("proc/loadavg", `${load} 1/200 12345\n`);
  if (!skip.includes("cpuinfo")) w("proc/cpuinfo", Array.from({ length: cpus }, (_, i) => `processor\t: ${i}\nmodel name\t: fake\n\n`).join(""));
  if (!skip.includes("meminfo")) w("proc/meminfo", `MemTotal:       ${memTotal} kB\nMemFree:         100000 kB\nMemAvailable:   ${memAvail} kB\n`);
  const head = "Inter-|   Receive                                                |  Transmit\n face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed\n";
  w("proc/net/dev", head + dev);
  const sock = (rows) => "  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode\n" + rows.map(([port, st], i) => `   ${i}: 00000000:${port.toString(16).toUpperCase().padStart(4, "0")} 00000000:0000 ${st} 00000000:00000000 00:00000000 00000000     0        0 1\n`).join("");
  if (!skip.includes("tcp")) w("proc/net/tcp", sock(tcp));
  if (!skip.includes("tcp6")) w("proc/net/tcp6", sock(tcp6));
  for (const [i, st] of Object.entries(ifaces)) w(`sys/class/net/${i}/operstate`, st + "\n");
  return root;
}
const devLine = (name, pk, bad) => `  ${name}: 1000 ${pk} ${bad} 0 0 0 0 0 1000 ${pk} 0 0 0 0 0 0\n`;
const hc = (root, ...a) => node(HC, ["--root", root, "--disk-path", tmp, "--disk-min", "0", ...a]);

async function hostTests() {
  console.log("host-check");
  let r = await hc(fakeRoot()); const j0 = json(await hc(fakeRoot(), "--json"));
  check("healthy fake host -> exit 0", r.code === 0 && /OK host-check/.test(r.out), r.out + r.err);
  check("--json: status OK, load per CPU 0.1 (0.40 on 4 CPUs, 5 min), memory 50%", j0.status === "OK" && j0.exit_code === 0 && j0.facts.load.per_cpu === 0.1 && j0.facts.memory_available_pct === 50, JSON.stringify(j0));
  r = await hc(fakeRoot({ load: "12.00 9.00 3.00" }));
  check("load 9 on 4 CPUs (2.25 per CPU, 5 min) -> exit 1 and says so", r.code === 1 && /CPU load 2\.25 per CPU/.test(r.out), r.out);
  r = await hc(fakeRoot({ load: "12.00 9.00 3.00" }), "--load-window", "15");
  check("--load-window 15 uses the 15 minute value (0.75/CPU) -> exit 0", r.code === 0, r.out);
  r = await hc(fakeRoot({ load: "12.00 9.00 3.00" }), "--load-max", "2.5");
  check("--load-max 2.5 raises the limit -> exit 0", r.code === 0, r.out);
  r = await hc(fakeRoot({ load: "4.00 4.00 4.00", cpus: 2 }));
  check("CPU count comes from cpuinfo (4.0 on 2 CPUs = 2.0, exactly the limit) -> exit 0", r.code === 0, r.out);
  r = await hc(fakeRoot({ memAvail: 400000 }));
  check("memory 5% available (limit 10) -> exit 1", r.code === 1 && /memory available 5\.0%/.test(r.out), r.out);
  r = await hc(fakeRoot({ memAvail: 400000 }), "--mem-min", "4");
  check("--mem-min 4 -> exit 0", r.code === 0, r.out);
  r = await hc(fakeRoot({ load: "40 40 40", memAvail: 1 }));
  check("two problems are both listed", r.code === 1 && /2 problem/.test(r.out) && /CPU load/.test(r.out) && /memory/.test(r.out), r.out);

  // disk: a real temp filesystem; 0 can never be breached, 100 always is once the volume holds anything
  fs.writeFileSync(path.join(tmp, "filler"), Buffer.alloc(1 << 20, 1));
  r = await node(HC, ["--root", fakeRoot(), "--disk-path", tmp, "--disk-min", "100"]);
  check("--disk-min 100 on a volume that holds data -> exit 1 'disk ... free'", r.code === 1 && /disk .*% free/.test(r.out), r.out);
  r = await node(HC, ["--root", fakeRoot(), "--disk-path", tmp, "--disk-min", "0"]);
  check("--disk-min 0 -> exit 0", r.code === 0, r.out);
  r = await node(HC, ["--root", fakeRoot(), "--disk-path", path.join(tmp, "nope"), "--disk-min", "0"]);
  check("disk path that does not exist -> exit 3 (could not measure), not a false OK", r.code === 3 && /cannot read the disk/.test(r.out), r.out);

  // network
  const dev = devLine("eth0", 5000, 0) + devLine("lo", 10, 0);
  r = await hc(fakeRoot({ dev }), "--net-iface", "eth0", "--net-iface", "lo");
  check("interfaces up, no errors -> exit 0", r.code === 0, r.out);
  r = await hc(fakeRoot({ dev, ifaces: { eth0: "down" } }), "--net-iface", "eth0");
  check("interface down -> exit 1", r.code === 1 && /eth0 is down/.test(r.out), r.out);
  r = await hc(fakeRoot({ dev }), "--net-iface", "wlan9");
  check("interface that does not exist -> exit 1", r.code === 1 && /wlan9 does not exist/.test(r.out), r.out);
  r = await hc(fakeRoot({ dev: devLine("eth0", 5000, 400) }), "--net-iface", "eth0");
  check("400 errors in 10000 packets (4%, limit 1%) -> exit 1", r.code === 1 && /4\.00% of packets/.test(r.out), r.out);
  r = await hc(fakeRoot({ dev: devLine("eth0", 5000, 400) }), "--net-iface", "eth0", "--net-err-max", "5");
  check("--net-err-max 5 -> exit 0", r.code === 0, r.out);
  r = await hc(fakeRoot({ dev: devLine("eth0", 100, 50) }), "--net-iface", "eth0");
  check("50% errors but under 1000 packets total is ignored", r.code === 0, r.out);

  // listening ports (tcp and tcp6, state 0A only)
  const sockets = fakeRoot({ tcp: [[3000, "0A"], [9999, "01"]], tcp6: [[8000, "0A"]] });
  r = await hc(sockets, "--listen", "3000", "--listen", "8000");
  check("ports listening on tcp and tcp6 -> exit 0", r.code === 0, r.out);
  r = await hc(sockets, "--listen", "3000", "--listen", "9999", "--listen", "8001");
  check("port with a non-listening socket (9999) and a missing one (8001) -> both reported", r.code === 1 && /9999/.test(r.out) && /8001/.test(r.out) && !/port 3000/.test(r.out), r.out);

  // could not measure
  for (const s of ["loadavg", "cpuinfo", "meminfo", "tcp+tcp6"]) {
    r = await hc(fakeRoot({ skip: s.split("+") }), ...(s === "tcp+tcp6" ? ["--listen", "3000"] : []));
    check(`missing /proc file (${s}) -> exit 3`, r.code === 3 && /COULD_NOT_MEASURE/.test(r.out), r.out + r.err);
  }
  r = await hc(fakeRoot({ skip: ["tcp"], tcp6: [[8000, "0A"]] }), "--listen", "8000");
  check("only tcp6 present (no tcp file) still measures -> exit 0", r.code === 0, r.out + r.err);
  const bad = fakeRoot(); fs.writeFileSync(path.join(bad, "proc/meminfo"), "garbage\n");
  r = await hc(bad);
  check("meminfo that does not parse -> exit 3", r.code === 3, r.out);
  const bad2 = fakeRoot(); fs.writeFileSync(path.join(bad2, "proc/loadavg"), "x y z\n");
  r = await hc(bad2);
  check("loadavg that does not parse -> exit 3", r.code === 3, r.out);

  // usage
  for (const [label, args] of [["unknown option", ["--nope"]], ["positional argument", ["x"]], ["--load-window 7", ["--load-window", "7"]], ["--mem-min 150", ["--mem-min", "150"]],
    ["--listen 0", ["--listen", "0"]], ["--net-iface with a slash", ["--net-iface", "../etc"]], ["option without value", ["--disk-min"]], ["non-http webhook", ["--webhook", "file:///x"]]]) {
    r = await node(HC, args); check(`usage error (${label}) -> exit 2`, r.code === 2, `${r.code} ${r.err}`);
  }

  // real host: runs and parses (no thresholds are judged)
  r = await node(HC, ["--load-max", "1000", "--mem-min", "0", "--disk-min", "0", "--net-iface", "lo", "--json"]);
  const jr = json(r);
  check("real /proc and /sys on this machine: runs, parses, exit 0", r.code === 0 && jr.facts?.load?.cpus >= 1 && jr.facts.memory_available_pct > 0, r.out + r.err);

  // webhook
  const hook = await startHook();
  r = await hc(fakeRoot({ load: "40 40 40" }), "--webhook", hook.url);
  check("breach posts one webhook with tool, status, findings, host", r.code === 1 && hook.hits.length === 1 && hook.hits[0].tool === "host-check" && hook.hits[0].status === "BREACHED" && hook.hits[0].findings.length === 1 && hook.hits[0].host, JSON.stringify(hook.hits));
  hook.hits.length = 0;
  r = await hc(fakeRoot(), "--webhook", hook.url);
  check("OK posts nothing", r.code === 0 && hook.hits.length === 0);
  r = await hc(fakeRoot(), "--webhook", hook.url, "--webhook-on-ok");
  check("--webhook-on-ok posts on OK", hook.hits.length === 1 && hook.hits[0].status === "OK", JSON.stringify(hook.hits));
  hook.hits.length = 0;
  r = await hc(fakeRoot({ skip: ["cpuinfo"] }), "--webhook", hook.url);
  check("could-not-measure also alerts (exit 3)", r.code === 3 && hook.hits[0]?.status === "COULD_NOT_MEASURE", JSON.stringify(hook.hits));
  hook.state.status = 500; hook.hits.length = 0;
  r = await hc(fakeRoot({ load: "40 40 40" }), "--webhook", hook.url);
  check("webhook answering 500: WEBHOOK FAILED on stderr, exit code still 1, retried once", r.code === 1 && /WEBHOOK FAILED/.test(r.err) && hook.hits.length === 2, `${r.code} ${r.err} ${hook.hits.length}`);
  r = await hc(fakeRoot({ load: "40 40 40" }), "--webhook", "http://hookuser:hookpass@127.0.0.1:1/h");
  check("unreachable webhook with a password: failure reported, password not printed, exit still 1", r.code === 1 && /WEBHOOK FAILED/.test(r.err) && !/hookpass/.test(r.out + r.err), r.out + r.err);
  hook.state.status = 200; hook.hits.length = 0;
  r = await node(HC, ["--root", fakeRoot({ load: "40 40 40" }), "--disk-path", tmp, "--disk-min", "0"], { CR_MONITOR_WEBHOOK: hook.url });
  check("CR_MONITOR_WEBHOOK works and the URL is not printed", r.code === 1 && hook.hits.length === 1 && !(r.out + r.err).includes(hook.url));
  await hook.close();
}

// ---------------- site-check ----------------
async function siteTests() {
  console.log("site-check");
  let flaky = 0;
  const server = http.createServer((req, res) => {
    const u = req.url;
    if (u === "/ok") { res.setHeader("content-type", "text/html"); res.end("<h1>Radio</h1> hello listeners"); }
    else if (u === "/err") { res.statusCode = 500; res.end("boom"); }
    else if (u === "/blank") res.end("");
    else if (u === "/slow") setTimeout(() => res.end("slow but fine"), 1500);
    else if (u === "/hang") { /* never answers */ }
    else if (u === "/flaky") { if (flaky++ === 0) { res.statusCode = 503; res.end("warming up"); } else res.end("back"); }
    else if (u === "/redir") { res.statusCode = 302; res.setHeader("location", "/ok"); res.end(); }
    else if (u === "/auth") { if (req.headers.authorization === "Basic " + Buffer.from("u:p4ss").toString("base64")) res.end("in"); else { res.statusCode = 401; res.end("no"); } }
    else if (u === "/teapot") { res.statusCode = 418; res.end("tea"); }
    else { res.statusCode = 404; res.end("none"); }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const sc = (...a) => node(SC, ["--retries", "0", ...a]);
  let r = await sc("--url", `site=${base}/ok`, "--url", `cr=${base}/redir`);
  check("two healthy targets (one behind a redirect) -> exit 0, both named", r.code === 0 && /site \d+ ms, cr \d+ ms/.test(r.out), r.out + r.err);
  r = await sc("--url", `site=${base}/ok`, "--url", `cr=${base}/err`);
  check("one target answering 500 -> exit 1 naming that target and the status", r.code === 1 && /cr \(.*\): HTTP 500/.test(r.out) && !/site \(/.test(r.out), r.out);
  r = await sc("--url", `x=${base}/nothing-here`);
  check("404 -> exit 1", r.code === 1 && /HTTP 404/.test(r.out), r.out);
  r = await sc("--url", `x=${base}/teapot`, "--expect-status", "418");
  check("--expect-status 418 accepts 418", r.code === 0, r.out);
  r = await sc("--url", `x=${base}/ok`, "--contains", "x=hello listeners");
  check("--contains found -> exit 0", r.code === 0, r.out);
  r = await sc("--url", `x=${base}/blank`, "--contains", "x=Radio");
  check("blank 200 page with --contains -> exit 1 'does not contain'", r.code === 1 && /does not contain/.test(r.out), r.out);
  r = await sc("--url", `x=${base}/slow`, "--slow-ms", "500");
  check("answer in 1.5 s with --slow-ms 500 -> exit 1 'slower'", r.code === 1 && /slower than 500 ms/.test(r.out), r.out);
  r = await sc("--url", `x=${base}/slow`, "--slow-ms", "5000");
  check("same page under a 5 s limit -> exit 0", r.code === 0, r.out);
  r = await sc("--url", `x=${base}/hang`, "--timeout", "1");
  check("server that never answers -> exit 1 'no answer within 1s'", r.code === 1 && /no answer within 1s/.test(r.out), r.out);
  r = await sc("--url", "x=http://127.0.0.1:1/");
  check("connection refused -> exit 1 'cannot connect'", r.code === 1 && /cannot connect/.test(r.out), r.out);
  r = await node(SC, ["--retries", "1", "--retry-delay-ms", "100", "--url", `x=${base}/flaky`]);
  check("one failed try then success with --retries 1 -> exit 0", r.code === 0, r.out + r.err);
  r = await sc("--url", `x=http://u:p4ss@${base.slice(7)}/auth`);
  check("credentials in the URL become a Basic header and are masked in the output", r.code === 0 && !/p4ss/.test(r.out + r.err), r.out + r.err);
  r = await sc("--url", `x=http://u:wrong@${base.slice(7)}/auth`);
  check("wrong password -> exit 1 (401), password not printed", r.code === 1 && /401/.test(r.out) && !/wrong/.test(r.out + r.err), r.out);
  const f = path.join(tmp, "urls.txt"); fs.writeFileSync(f, `# watched\nsite=${base}/ok   # public\n\ncr=${base}/ok\n`);
  r = await sc("--urls-file", f);
  check("--urls-file with comments and blank lines -> exit 0, two targets", r.code === 0 && /site .*cr /.test(r.out), r.out + r.err);
  r = await sc("--urls-file", path.join(tmp, "missing.txt"));
  check("--urls-file that cannot be read -> exit 3", r.code === 3, r.out + r.err);
  r = await sc("--url", `a=${base}/ok`, "--json");
  const j = json(r);
  check("--json parses: tool, status OK, results[0].ok", j.tool === "site-check" && j.status === "OK" && j.results?.[0]?.ok === true, r.out);
  for (const [label, args] of [["no target", []], ["bad target", ["--url", "nonsense"]], ["ftp target", ["--url", "x=ftp://h/"]], ["duplicate names", ["--url", `a=${base}/ok`, "--url", `a=${base}/ok`]],
    ["--contains for an unknown target", ["--url", `a=${base}/ok`, "--contains", "b=x"]], ["--timeout 0", ["--url", `a=${base}/ok`, "--timeout", "0"]], ["unknown option", ["--url", `a=${base}/ok`, "--bogus"]]]) {
    r = await node(SC, args); check(`usage error (${label}) -> exit 2`, r.code === 2, `${r.code} ${r.err}`);
  }
  const hook = await startHook();
  r = await sc("--url", `cr=${base}/err`, "--webhook", hook.url);
  check("down target posts a webhook (status DOWN, findings)", r.code === 1 && hook.hits.length === 1 && hook.hits[0].status === "DOWN" && /cr \(/.test(hook.hits[0].findings[0]), JSON.stringify(hook.hits));
  hook.hits.length = 0; hook.state.status = 500;
  r = await sc("--url", `cr=${base}/err`, "--webhook", hook.url);
  check("webhook failing: WEBHOOK FAILED, exit code still 1", r.code === 1 && /WEBHOOK FAILED/.test(r.err), r.err);
  await hook.close(); server.closeAllConnections?.(); server.close();
}

// ---------------- cdn-spend ----------------
async function cdnTests() {
  console.log("cdn-spend");
  const w = (name, text) => { const f = path.join(tmp, name); fs.writeFileSync(f, text); return f; };
  const cs = (file, ...a) => node(CS, ["--file", file, "--month", "2026-11", ...a]);
  const csv = w("a.csv", 'date,service,cost\n2026-11-01,cdn,"$1,000.50"\n2026-11-15,cdn,200\n2026-10-31,cdn,9999\n2026-12-01,cdn,9999\n2026-11-20,credit,-100.50\n');
  let r = await cs(csv, "--budget", "5000");
  check("CSV: November total 1100.00 (other months ignored, credit subtracted) -> exit 0", r.code === 0 && /1100\.00 of 5000\.00 \(22\.0%\), 3 rows/.test(r.out), r.out + r.err);
  r = await cs(csv, "--budget", "1300");
  check("1100 of 1300 = 84.6% is at/over the default 80% alert -> exit 1 NEAR_BUDGET", r.code === 1 && /NEAR_BUDGET/.test(r.out), r.out);
  r = await cs(csv, "--budget", "1300", "--alert-pct", "100");
  check("--alert-pct 100: under budget -> exit 0", r.code === 0, r.out);
  r = await cs(csv, "--budget", "1000", "--alert-pct", "100");
  check("over budget -> exit 1 OVER_BUDGET", r.code === 1 && /OVER_BUDGET/.test(r.out), r.out);
  r = await cs(csv, "--budget", "1100", "--alert-pct", "100");
  check("spend exactly equal to the budget counts as reached -> exit 1", r.code === 1, r.out);
  r = await cs(csv, "--budget", "5000", "--currency", "USD", "--json");
  const j = json(r);
  check("--json: spend, budget, percent, currency in the text", j.status === "OK" && j.spend === 1100 && j.budget === 5000 && j.percent === 22 && /USD/.test(j.detail), r.out);
  const semi = w("semi.csv", "Usage Date;Total\n2026-11-02;1.234,50\n2026-11-03;10,5\n");
  r = await cs(semi, "--budget", "5000", "--date-column", "usage date", "--cost-column", "total");
  check("semicolon CSV with decimal commas and named columns: 1234.50 + 10.50 = 1245.00", r.code === 0 && /1245\.00/.test(r.out), r.out + r.err);
  const jarr = w("a.json", JSON.stringify([{ day: "2026-11-02T10:00:00Z", amount: 12.5 }, { day: "2026-11-03", amount: "7.5" }]));
  r = await cs(jarr, "--budget", "100");
  check("JSON array (day / amount, ISO timestamp, string number): 20.00", r.code === 0 && /20\.00 of 100\.00/.test(r.out), r.out + r.err);
  const jobj = w("o.json", JSON.stringify({ data: [{ date: "2026-11-02", cost: 3 }] }));
  r = await cs(jobj, "--budget", "100");
  check("JSON {data: [...]}: 3.00", r.code === 0 && /3\.00 of 100\.00/.test(r.out), r.out);

  // could not measure (3)
  const cases = [
    ["file does not exist", path.join(tmp, "none.csv"), /cannot read/],
    ["no rows for the month", w("old.csv", "date,cost\n2026-01-01,5\n"), /no rows for 2026-11/],
    ["a cost that is not a number", w("badcost.csv", "date,cost\n2026-11-01,abc\n"), /not a number/],
    ["no date column", w("nodate.csv", "when_,cost\n2026-11-01,5\n"), /cannot find the date column/],
    ["no cost column", w("nocost.csv", "date,widgets\n2026-11-01,5\n"), /cannot find the cost column/],
    ["no readable dates", w("baddates.csv", "date,cost\nyesterday,5\n"), /no row has a readable date/],
    ["broken JSON", w("broken.json", "[{\"date\": "), /does not parse/],
    ["JSON that is not rows", w("scalar.json", "{\"a\":1}"), /array of objects/],
    ["unclosed quote", w("quote.csv", 'date,cost\n"2026-11-01,5\n'), /unclosed quote/],
    ["header only", w("head.csv", "date,cost\n"), /no data rows/],
  ];
  for (const [label, file, re] of cases) { r = await cs(file, "--budget", "100"); check(`could not measure: ${label} -> exit 3`, r.code === 3 && re.test(r.out), `${r.code} ${r.out}`); }

  // staleness only for the current month
  const now = new Date(), month = now.toISOString().slice(0, 7), day = now.getUTCDate();
  const first = w("cur.csv", `date,cost\n${month}-01,5\n`);
  if (day > 3) {
    r = await node(CS, ["--file", first, "--budget", "100"]);
    check("current month, newest row older than 3 days -> exit 3 'not being refreshed'", r.code === 3 && /not being refreshed/.test(r.out), r.out);
    r = await node(CS, ["--file", first, "--budget", "100", "--max-stale-days", "0"]);
    check("--max-stale-days 0 turns the stale check off -> exit 0", r.code === 0, r.out);
  } else console.log("  skip stale-export check (it is day 1 to 3 of the month, nothing can be 3 days old)");
  const fresh = w("fresh.csv", `date,cost\n${now.toISOString().slice(0, 10)},5\n`);
  r = await node(CS, ["--file", fresh, "--budget", "100"]);
  check("current month with today's row -> exit 0", r.code === 0, r.out);

  for (const [label, args] of [["no --file", ["--budget", "5"]], ["no --budget", ["--file", csv]], ["budget 0", ["--file", csv, "--budget", "0"]], ["budget text", ["--file", csv, "--budget", "lots"]],
    ["bad month", ["--file", csv, "--budget", "5", "--month", "2026-13"]], ["alert-pct 0", ["--file", csv, "--budget", "5", "--alert-pct", "0"]], ["unknown option", ["--file", csv, "--budget", "5", "--x"]], ["bad currency", ["--file", csv, "--budget", "5", "--currency", "US D;"]]]) {
    r = await node(CS, args); check(`usage error (${label}) -> exit 2`, r.code === 2, `${r.code} ${r.err}`);
  }
  const hook = await startHook();
  r = await cs(csv, "--budget", "1000", "--webhook", hook.url);
  check("over budget posts a webhook (status, spend, budget)", r.code === 1 && hook.hits[0]?.status === "OVER_BUDGET" && hook.hits[0].spend === 1100 && hook.hits[0].budget === 1000, JSON.stringify(hook.hits));
  hook.hits.length = 0; hook.state.status = 500;
  r = await cs(csv, "--budget", "1000", "--webhook", hook.url);
  check("webhook 500: WEBHOOK FAILED, exit still 1", r.code === 1 && /WEBHOOK FAILED/.test(r.err), r.err);
  hook.hits.length = 0; hook.state.status = 200;
  r = await cs(path.join(tmp, "none.csv"), "--budget", "5", "--webhook", hook.url);
  check("could-not-measure alerts too", r.code === 3 && hook.hits[0]?.status === "COULD_NOT_MEASURE", JSON.stringify(hook.hits));
  await hook.close();
}

try { await hostTests(); await siteTests(); await cdnTests(); }
finally { fs.rmSync(tmp, { recursive: true, force: true }); }
process.exit(summary("ops-monitoring-test") ? 0 : 1);
