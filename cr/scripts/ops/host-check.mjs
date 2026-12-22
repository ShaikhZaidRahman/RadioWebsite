#!/usr/bin/env node
// Host check: CPU load, memory, disk and network of the machine it runs on. One-shot, for cron / a systemd timer.
// Usage: node scripts/ops/host-check.mjs [--disk-path DIR ...] [--disk-min 15] [--mem-min 10] [--load-max 2] [--load-window 5]
//          [--net-iface NAME ...] [--net-err-max 1] [--listen PORT ...] [--root DIR] [--webhook URL] [--webhook-on-ok] [--json]
//   --disk-path   a directory on each volume to check (repeatable; default: the current directory). Free space in percent of the volume.
//   --disk-min    breach when less than this percent of a volume is free (default 15)
//   --mem-min     breach when MemAvailable is less than this percent of MemTotal (default 10)
//   --load-max    breach when the load average divided by the number of CPUs is above this (default 2)
//   --load-window 1, 5 or 15 minute load average (default 5)
//   --net-iface   an interface that must exist and be up (operstate up or unknown, as for lo / some virtual NICs); also breached when
//                 errors+drops are more than --net-err-max percent of packets since boot (default 1; ignored below 1000 packets)
//   --listen      a TCP port that must have a listening socket on this host (app, worker, Icecast); repeatable
//   --root        read /proc and /sys from <DIR>/proc and <DIR>/sys instead of the real ones (used by the tests; also lets you replay a saved host)
// Exit codes: 0 OK | 1 a threshold is breached | 2 usage error | 3 could not measure (a /proc file is missing or does not parse, a disk path cannot be read)
// Linux only (/proc, /sys, statfs). It sees only its own host: a dead host sends nothing, so an external uptime check is still needed.
// Webhook: same style as stream-monitor.mjs (CR_MONITOR_WEBHOOK, one retry, a failed webhook never changes the exit code). No state is kept.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EXIT, Usage, emit, num, parseCli, runMain, webhookUrl } from "./ops-common.mjs";

const USAGE = "usage: node scripts/ops/host-check.mjs [--disk-path DIR ...] [--disk-min 15] [--mem-min 10] [--load-max 2] [--load-window 5] [--net-iface NAME ...] [--net-err-max 1] [--listen PORT ...] [--root DIR] [--webhook URL] [--webhook-on-ok] [--json]";
class Unmeasurable extends Error {}
const read = (file) => { try { return fs.readFileSync(file, "utf8"); } catch (e) { throw new Unmeasurable(`cannot read ${file} (${e.code || e.message})`); } };

export function readLoad(procRoot, window) {
  const f = read(path.join(procRoot, "loadavg")).trim().split(/\s+/);
  const v = Number(f[window === 1 ? 0 : window === 5 ? 1 : 2]);
  if (!Number.isFinite(v)) throw new Unmeasurable("loadavg does not parse");
  return v;
}
export function readCpus(procRoot) {
  const n = (read(path.join(procRoot, "cpuinfo")).match(/^processor\s*:/gm) || []).length;
  if (n < 1) throw new Unmeasurable("cpuinfo lists no processors");
  return n;
}
export function readMem(procRoot) {
  const t = read(path.join(procRoot, "meminfo"));
  const kb = (k) => { const m = t.match(new RegExp(`^${k}:\\s+(\\d+)\\s*kB`, "m")); return m ? Number(m[1]) : null; };
  const total = kb("MemTotal"), avail = kb("MemAvailable");
  if (!total || avail === null) throw new Unmeasurable("meminfo has no MemTotal / MemAvailable");
  return { total, avail };
}
export function readNetDev(procRoot) {
  const rows = {};
  for (const line of read(path.join(procRoot, "net", "dev")).split("\n").slice(2)) {
    const m = line.match(/^\s*([^:\s]+):\s*(.*)$/); if (!m) continue;
    const f = m[2].trim().split(/\s+/).map(Number);
    if (f.length < 16 || f.some((x) => !Number.isFinite(x))) continue;
    rows[m[1]] = { rxPackets: f[1], rxErrs: f[2], rxDrop: f[3], txPackets: f[9], txErrs: f[10], txDrop: f[11] };
  }
  return rows;
}
export function listeningPorts(procRoot) {
  const ports = new Set(); let any = false;
  for (const name of ["tcp", "tcp6"]) {
    let t; try { t = fs.readFileSync(path.join(procRoot, "net", name), "utf8"); } catch { continue; }
    any = true;
    for (const line of t.split("\n").slice(1)) {
      const f = line.trim().split(/\s+/);
      if (f.length > 3 && f[3] === "0A") { const p = parseInt(f[1].split(":")[1], 16); if (Number.isFinite(p)) ports.add(p); }
    }
  }
  if (!any) throw new Unmeasurable(`cannot read ${path.join(procRoot, "net", "tcp")}`);
  return ports;
}

export function checkHost(o) {
  const proc = o.root ? path.join(o.root, "proc") : "/proc";
  const sys = o.root ? path.join(o.root, "sys") : "/sys";
  const findings = [], facts = {};
  const cpus = readCpus(proc), load = readLoad(proc, o.loadWindow), perCpu = load / cpus;
  facts.load = { avg: load, cpus, per_cpu: Number(perCpu.toFixed(2)) };
  if (perCpu > o.loadMax) findings.push(`CPU load ${perCpu.toFixed(2)} per CPU (${load} on ${cpus} CPUs, ${o.loadWindow} min) is above ${o.loadMax}`);

  const mem = readMem(proc), memPct = (mem.avail / mem.total) * 100;
  facts.memory_available_pct = Number(memPct.toFixed(1));
  if (memPct < o.memMin) findings.push(`memory available ${memPct.toFixed(1)}% (${Math.round(mem.avail / 1024)} MB of ${Math.round(mem.total / 1024)} MB) is below ${o.memMin}%`);

  facts.disks = [];
  for (const d of o.diskPaths.length ? o.diskPaths : ["."]) {
    let s; try { s = fs.statfsSync(d); } catch (e) { throw new Unmeasurable(`cannot read the disk at ${d} (${e.code || e.message})`); }
    if (!s.blocks) throw new Unmeasurable(`${d} reports a volume of size 0`);
    const freePct = (s.bavail / s.blocks) * 100;
    facts.disks.push({ path: d, free_pct: Number(freePct.toFixed(1)) });
    if (freePct < o.diskMin) findings.push(`disk ${d}: ${freePct.toFixed(1)}% free (${Math.round((s.bavail * s.bsize) / 1048576)} MB) is below ${o.diskMin}%`);
  }

  if (o.ifaces.length) {
    const dev = readNetDev(proc); facts.network = [];
    for (const i of o.ifaces) {
      const st = (() => { try { return fs.readFileSync(path.join(sys, "class", "net", i, "operstate"), "utf8").trim(); } catch { return null; } })();
      if (!dev[i] && st === null) { findings.push(`network interface ${i} does not exist`); continue; }
      if (st !== null && st !== "up" && st !== "unknown") findings.push(`network interface ${i} is ${st}`);
      const r = dev[i];
      if (r) {
        const pk = r.rxPackets + r.txPackets, bad = r.rxErrs + r.rxDrop + r.txErrs + r.txDrop, pct = pk ? (bad / pk) * 100 : 0;
        facts.network.push({ iface: i, state: st, packets: pk, errors_and_drops: bad, bad_pct: Number(pct.toFixed(3)) });
        if (pk >= 1000 && pct > o.netErrMax) findings.push(`network ${i}: ${pct.toFixed(2)}% of packets had errors or were dropped (limit ${o.netErrMax}%)`);
      }
    }
  }
  if (o.ports.length) {
    const open = listeningPorts(proc);
    for (const p of o.ports) if (!open.has(p)) findings.push(`nothing is listening on TCP port ${p}`);
    facts.listening_checked = o.ports;
  }
  return { findings, facts };
}

async function main() {
  const a = parseCli(process.argv.slice(2), { "disk-path": "multi", "disk-min": "value", "mem-min": "value", "load-max": "value", "load-window": "value", "net-iface": "multi", "net-err-max": "value", listen: "multi", root: "value", webhook: "value", "webhook-on-ok": "flag", json: "flag", help: "flag" });
  if (a.help) { console.log(USAGE); process.exit(0); }
  if (a._.length) throw new Usage("no positional arguments are accepted");
  const o = {
    diskPaths: a["disk-path"], diskMin: num("disk-min", a["disk-min"] ?? "15", 0, 100), memMin: num("mem-min", a["mem-min"] ?? "10", 0, 100),
    loadMax: num("load-max", a["load-max"] ?? "2", 0.01, 1000), loadWindow: num("load-window", a["load-window"] ?? "5", 1, 15),
    ifaces: a["net-iface"], netErrMax: num("net-err-max", a["net-err-max"] ?? "1", 0, 100),
    ports: a.listen.map((p) => num("listen", p, 1, 65535)), root: a.root,
  };
  if (![1, 5, 15].includes(o.loadWindow)) throw new Usage("--load-window must be 1, 5 or 15");
  for (const i of o.ifaces) if (!/^[A-Za-z0-9_.:@-]{1,32}$/.test(i)) throw new Usage("--net-iface has characters that are not allowed");
  const hook = webhookUrl(a);
  let res;
  try {
    const r = checkHost(o);
    res = r.findings.length
      ? { tool: "host-check", status: "BREACHED", exit: EXIT.BREACHED, detail: `${r.findings.length} problem(s)`, findings: r.findings, extra: { facts: r.facts } }
      : { tool: "host-check", status: "OK", exit: EXIT.OK, detail: `load ${r.facts.load.per_cpu}/CPU, memory ${r.facts.memory_available_pct}% available, ${r.facts.disks.map((d) => `${d.path} ${d.free_pct}% free`).join(", ")}`, extra: { facts: r.facts } };
  } catch (e) {
    if (!(e instanceof Unmeasurable)) throw e;
    res = { tool: "host-check", status: "COULD_NOT_MEASURE", exit: EXIT.COULD_NOT_MEASURE, detail: e.message };
  }
  await emit(res, a, hook);
  process.exit(res.exit);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) runMain(USAGE, main);
