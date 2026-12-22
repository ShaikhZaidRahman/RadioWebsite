#!/usr/bin/env node
// Tests scripts/ops/scheduled-backup.mjs with REAL backups of a database made by the app code (scripts/backup-test-app.ts), a REAL rsync to a
// local directory (and to a read-only / missing / unusable destination), a fake rclone on PATH, retention, locking, the webhook rules, and the
// cron / systemd files in deploy/. Needs rsync. NOT ssh, NOT a real rclone remote, NOT an off-site store. Exit 2 = SKIPPED (rsync missing).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { has, startHook, run, check, summary } from "./ops-testkit.mjs";

if (!has("rsync")) { console.error("SKIPPED (not passed): needs rsync"); process.exit(2); }
const ROOT = path.resolve(import.meta.dirname, ".."), SB = path.join(ROOT, "scripts/ops/scheduled-backup.mjs");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-sbk-"));
const data = path.join(tmp, "data"); fs.mkdirSync(data, { recursive: true });
const url = `file:${path.join(data, "control-room.db")}`;
const seed = spawnSync(path.join(ROOT, "node_modules/.bin/tsx"), ["scripts/backup-test-app.ts", "seed"], { cwd: ROOT, encoding: "utf8", env: { ...process.env, DATA_DIR: data, DATABASE_URL: url, SEED_DEMO_DATA: "true", NODE_ENV: "development" } });
check("source database made by the app code", seed.status === 0, seed.stderr.slice(0, 300));
const base = ["--data-dir", data, "--database-url", url];
const sb = (args, env) => run("node", [SB, ...base, ...args], { cwd: ROOT, env: { ...process.env, ...(env ?? {}) } });
const dirs = (d) => (fs.existsSync(d) ? fs.readdirSync(d).filter((n) => /^cr-backup-/.test(n)).sort() : []);
const sleep1 = () => new Promise((r) => setTimeout(r, 1100)); // backup directory names have one-second resolution
const isRoot = process.getuid?.() === 0;

try {
  // ---- a normal run: backup + copy + checks ----
  const out = path.join(tmp, "local"), off = path.join(tmp, "offsite");
  let r = await sb(["--out", out, "--copy-to", off, "--keep", "3"]);
  check("backup + copy to a second directory -> exit 0", r.code === 0 && /OK scheduled-backup/.test(r.out) && /rsync of cr-backup-\S+ verified by checksum/.test(r.out), r.out + r.err);
  check("the backup exists in both places with the same name", dirs(out).length === 1 && dirs(off).length === 1 && dirs(out)[0] === dirs(off)[0], `${dirs(out)} | ${dirs(off)}`);
  check("no .partial directory is left at the destination", !fs.readdirSync(off).some((n) => n.endsWith(".partial")));
  const a = path.join(out, dirs(out)[0]), b = path.join(off, dirs(off)[0]);
  check("every file of the copy is byte-identical (cmp)", fs.readdirSync(a).every((f) => spawnSync("cmp", [path.join(a, f), path.join(b, f)]).status === 0));
  check("lock file is removed after the run", !fs.existsSync(path.join(out, ".scheduled-backup.lock")));

  // ---- retention ----
  for (let i = 0; i < 4; i++) { await sleep1(); r = await sb(["--out", out, "--copy-to", off, "--keep", "3"]); if (r.code !== 0) break; }
  check("five runs with --keep 3: local keeps the 3 newest", r.code === 0 && dirs(out).length === 3, `${dirs(out).length} ${r.out}${r.err}`);
  check("the second location is not pruned without --dest-keep (5 copies)", dirs(off).length === 5, String(dirs(off).length));
  const newestLocal = dirs(out)[2];
  await sleep1(); r = await sb(["--out", out, "--copy-to", off, "--keep", "3", "--dest-keep", "2"]);
  check("--dest-keep 2 prunes the second location to the 2 newest, local stays at 3", r.code === 0 && dirs(off).length === 2 && dirs(out).length === 3 && dirs(off).includes(dirs(out)[2]), `${dirs(off)} ${r.out}`);
  check("the newest backup is never the one removed", dirs(out).includes(newestLocal) || dirs(out).length === 3);

  // retention leaves foreign things and incomplete backups alone
  fs.mkdirSync(path.join(out, "notes"), { recursive: true }); fs.writeFileSync(path.join(out, "notes", "keep.txt"), "x");
  fs.mkdirSync(path.join(out, "cr-backup-19990101T000000Z")); // looks like a backup but has no manifest: not complete, not counted, not deleted
  fs.writeFileSync(path.join(out, "cr-backup-19990101T000000Z", "half.bin"), "x");
  fs.mkdirSync(path.join(out, "cr-backup-old-not-a-stamp"));
  await sleep1(); r = await sb(["--out", out, "--keep", "1"]);
  check("--keep 1 without --copy-to: exit 0 and warns that the only copy is on this machine", r.code === 0 && /no --copy-to/.test(r.out), r.out + r.err);
  check("only one COMPLETE backup remains", fs.readdirSync(out).filter((n) => /^cr-backup-\d{8}T\d{6}Z$/.test(n) && fs.existsSync(path.join(out, n, "manifest.json"))).length === 1);
  check("directories that are not complete backups, or not named cr-backup-<UTC>, are untouched", fs.existsSync(path.join(out, "notes/keep.txt")) && fs.existsSync(path.join(out, "cr-backup-19990101T000000Z/half.bin")) && fs.existsSync(path.join(out, "cr-backup-old-not-a-stamp")));

  // ---- failed copy: alert, exit 1, retention skipped ----
  const hook = await startHook();
  const out2 = path.join(tmp, "local2");
  await sb(["--out", out2]); await sleep1(); await sb(["--out", out2]); await sleep1(); // two older backups to be protected
  const before = dirs(out2).length;
  const blocker = path.join(tmp, "blocker"); fs.writeFileSync(blocker, "a file, not a directory");
  r = await sb(["--out", out2, "--keep", "1", "--copy-to", path.join(blocker, "sub"), "--webhook", hook.url]);
  check("destination that cannot be created -> exit 1 COPY_FAILED", r.code === 1 && /COPY_FAILED/.test(r.out) && /NOT copied/.test(r.out), r.out + r.err);
  check("a failed copy sends the webhook (status COPY_FAILED, tool scheduled-backup)", hook.hits.length === 1 && hook.hits[0].status === "COPY_FAILED" && hook.hits[0].tool === "scheduled-backup", JSON.stringify(hook.hits));
  check("a failed copy skips retention: all old local backups are still there (+1 new)", dirs(out2).length === before + 1, `${before} -> ${dirs(out2).length}`);
  hook.hits.length = 0; hook.state.status = 500;
  r = await sb(["--out", out2, "--copy-to", path.join(blocker, "sub"), "--webhook", hook.url]); await sleep1();
  check("failed copy AND failing webhook: WEBHOOK FAILED on stderr, exit code still 1", r.code === 1 && /WEBHOOK FAILED/.test(r.err), r.err);
  hook.state.status = 200; hook.hits.length = 0;
  r = await sb(["--out", out2, "--copy-to", "/proc/cr-cannot-write-here"]); await sleep1();
  check("destination that cannot be written even by root (/proc) -> exit 1 COPY_FAILED", r.code === 1 && /COPY_FAILED/.test(r.out), r.out + r.err);
  if (isRoot) console.log("  skip read-only (chmod 555) destination check (running as root, permissions do not apply)");
  else {
    const ro = path.join(tmp, "ro"); fs.mkdirSync(ro); fs.chmodSync(ro, 0o555);
    r = await sb(["--out", out2, "--copy-to", ro]); await sleep1();
    check("read-only destination -> exit 1 COPY_FAILED", r.code === 1 && /COPY_FAILED/.test(r.out), r.out + r.err);
    fs.chmodSync(ro, 0o755);
  }
  // a copy that differs from the source is caught by the second (checksum) pass: a fake rsync that copies, then damages the copy
  const fakeBin = path.join(tmp, "fakebin"); fs.mkdirSync(fakeBin);
  const realRsync = spawnSync("sh", ["-c", "command -v rsync"], { encoding: "utf8" }).stdout.trim();
  fs.writeFileSync(path.join(fakeBin, "rsync"), `#!/bin/sh\nif echo "$@" | grep -q -- --dry-run; then exec ${realRsync} "$@"; fi\n${realRsync} "$@" || exit $?\nfor last; do :; done\nf="$last"; [ -f "$f/audio.tgz" ] && printf 'X' >> "$f/audio.tgz"\nexit 0\n`, { mode: 0o755 });
  r = await sb(["--out", out2, "--copy-to", path.join(tmp, "damaged")], { PATH: `${fakeBin}:${process.env.PATH}` }); await sleep1();
  check("a copy that does not match the source (damaged in transit) -> exit 1 COPY_FAILED 'differs'", r.code === 1 && /COPY_FAILED/.test(r.out) && /differs/.test(r.out), r.out + r.err);
  check("and the damaged copy is not left under a valid backup name", dirs(path.join(tmp, "damaged")).length === 0, String(fs.readdirSync(path.join(tmp, "damaged"))));

  // ---- tools missing / rclone ----
  const emptyBin = path.join(tmp, "emptybin"); fs.mkdirSync(emptyBin);
  const nodeBin = process.execPath;
  r = await run(nodeBin, [SB, ...base, "--out", out2, "--copy-to", "rclone:remote:cr", "--webhook", hook.url], { cwd: ROOT, env: process.env }); await sleep1(); // (no real rclone is installed here; the check below is skipped if one is)
  if (has("rclone")) console.log("  skip 'rclone missing' check (a real rclone is installed)"); else check("rclone target but rclone not installed -> exit 3 COPY_TOOL_MISSING, alert sent, local retention skipped", r.code === 3 && /COPY_TOOL_MISSING/.test(r.out) && hook.hits[0]?.status === "COPY_TOOL_MISSING", `${r.code} ${r.out} ${r.err}`);
  hook.hits.length = 0;
  const rcLog = path.join(tmp, "rclone.log");
  fs.writeFileSync(path.join(fakeBin, "rclone"), `#!/bin/sh\necho "$@" >> ${rcLog}\nexit 0\n`, { mode: 0o755 });
  r = await sb(["--out", out2, "--keep", "2", "--copy-to", "rclone:offsite:cr/radio"], { PATH: `${fakeBin}:${process.env.PATH}` }); await sleep1();
  const log = fs.existsSync(rcLog) ? fs.readFileSync(rcLog, "utf8") : "";
  check("rclone target: 'rclone copy' then 'rclone check --one-way' to offsite:cr/radio/<name>, exit 0", r.code === 0 && /^copy -- \S+ offsite:cr\/radio\/cr-backup-/m.test(log) && /^check --one-way -- /m.test(log), `${r.code} ${r.out} | ${log}`);
  fs.writeFileSync(path.join(fakeBin, "rclone"), `#!/bin/sh\nif [ "$1" = check ]; then echo "1 differences found" >&2; exit 1; fi\nexit 0\n`, { mode: 0o755 });
  r = await sb(["--out", out2, "--copy-to", "rclone:offsite:cr"], { PATH: `${fakeBin}:${process.env.PATH}` }); await sleep1();
  check("rclone check reports a difference -> exit 1 COPY_FAILED", r.code === 1 && /COPY_FAILED/.test(r.out) && /rclone check/.test(r.out), r.out);

  // ---- backup itself fails ----
  r = await run("node", [SB, "--data-dir", path.join(tmp, "nodata"), "--database-url", `file:${path.join(tmp, "nodata/missing.db")}`, "--out", path.join(tmp, "local3"), "--webhook", hook.url], { cwd: ROOT });
  check("database that does not exist -> exit 1 BACKUP_FAILED + webhook", r.code === 1 && /BACKUP_FAILED/.test(r.out) && hook.hits[0]?.status === "BACKUP_FAILED", r.out + r.err);
  check("a failed backup leaves no cr-backup directory behind", dirs(path.join(tmp, "local3")).length === 0);
  hook.hits.length = 0;
  r = await sb(["--out", path.join(tmp, "local4"), "--core-tables", "no_such_table"]);
  check("core table that is empty or missing in the backup -> exit 1 VERIFY_FAILED", r.code === 1 && /VERIFY_FAILED/.test(r.out) && /core tables/.test(r.out), r.out + r.err);

  // ---- lock ----
  const out5 = path.join(tmp, "local5"); fs.mkdirSync(out5);
  fs.writeFileSync(path.join(out5, ".scheduled-backup.lock"), String(process.pid)); // this test process is alive
  r = await sb(["--out", out5, "--webhook", hook.url]);
  check("another run still going (live pid in the lock) -> exit 3 ALREADY_RUNNING + alert, nothing written", r.code === 3 && /ALREADY_RUNNING/.test(r.out) && hook.hits[0]?.status === "ALREADY_RUNNING" && dirs(out5).length === 0, r.out + r.err);
  check("the other run's lock is not removed", fs.existsSync(path.join(out5, ".scheduled-backup.lock")));
  fs.writeFileSync(path.join(out5, ".scheduled-backup.lock"), "999999999");
  r = await sb(["--out", out5]);
  check("lock left by a dead process is replaced -> exit 0", r.code === 0 && dirs(out5).length === 1, r.out + r.err);
  hook.hits.length = 0;

  // ---- webhook on OK, json ----
  await sleep1(); r = await sb(["--out", out5, "--webhook", hook.url]);
  check("OK run sends no webhook", r.code === 0 && hook.hits.length === 0);
  await sleep1(); r = await sb(["--out", out5, "--webhook", hook.url, "--webhook-on-ok", "--json"]);
  const j = (() => { try { return JSON.parse(r.out); } catch { return {}; } })();
  check("--webhook-on-ok sends on OK; --json parses (tool, status, backup name)", hook.hits.length === 1 && hook.hits[0].status === "OK" && j.status === "OK" && /^cr-backup-/.test(j.backup), r.out + JSON.stringify(hook.hits));
  await hook.close();

  // ---- usage ----
  for (const [label, args] of [["--keep 0", ["--keep", "0"]], ["--dest-keep with an rclone target", ["--copy-to", "rclone:a:b", "--dest-keep", "2"]], ["--dest-keep without --copy-to", ["--dest-keep", "2"]],
    ["--copy-to starting with '-'", ["--copy-to", "-e"]], ["--copy-to rclone without a remote", ["--copy-to", "rclone:nothing"]], ["--copy-to equal to --out", ["--out", out, "--copy-to", out]],
    ["positional argument", ["extra"]], ["unknown option", ["--nope"]], ["bad webhook", ["--webhook", "ftp://x"]]]) {
    r = await run("node", [SB, ...args], { cwd: ROOT }); check(`usage error (${label}) -> exit 2`, r.code === 2, `${r.code} ${r.err}`);
  }

  // ---- the schedule files in deploy/ ----
  const files = (d) => (fs.existsSync(path.join(ROOT, d)) ? fs.readdirSync(path.join(ROOT, d)) : []);
  const timers = files("deploy/systemd").filter((f) => f.endsWith(".timer")), services = files("deploy/systemd").filter((f) => f.endsWith(".service"));
  check("deploy/systemd has a timer and a service for backup, host, site, cdn and db-check", ["cr-backup", "cr-host-check", "cr-site-check", "cr-cdn-spend", "cr-db-check"].every((n) => timers.includes(`${n}.timer`) && services.includes(`${n}.service`)), `${timers} ${services}`);
  const unit = (f) => fs.readFileSync(path.join(ROOT, "deploy/systemd", f), "utf8");
  check("every timer has OnCalendar, Persistent=true and names its service", timers.every((t) => /^OnCalendar=\S/m.test(unit(t)) && /^Persistent=true/m.test(unit(t)) && fs.existsSync(path.join(ROOT, "deploy/systemd", t.replace(".timer", ".service")))));
  check("every service is Type=oneshot, runs node on an existing script, and does not run as root", services.every((s) => { const u = unit(s); const m = /^ExecStart=\S*node (\S+\.mjs)/m.exec(u); return /^Type=oneshot/m.test(u) && m && fs.existsSync(path.join(ROOT, m[1].replace(/^\/opt\/cr\//, ""))) && /^User=(?!root\b)\S+/m.test(u); }));
  check("a service that fails does not hide it: SuccessExitStatus is not widened", services.every((s) => !/SuccessExitStatus/.test(unit(s))));
  if (has("systemd-analyze")) {
    const v = spawnSync("systemd-analyze", ["calendar", ...timers.map((t) => /^OnCalendar=(.+)$/m.exec(unit(t))[1].trim())], { encoding: "utf8" });
    check("systemd-analyze calendar accepts every OnCalendar expression", v.status === 0, v.stdout + v.stderr);
  }
  const cronFile = path.join(ROOT, "deploy/cron/cr-ops");
  check("deploy/cron/cr-ops exists", fs.existsSync(cronFile));
  const cron = fs.existsSync(cronFile) ? fs.readFileSync(cronFile, "utf8").split("\n").filter((l) => l.trim() && !l.startsWith("#") && !/^[A-Z_]+=/.test(l)) : [];
  check("each cron line is: 5 time fields, a non-root user, a command on an existing script (>= 5 lines)", cron.length >= 5 && cron.every((l) => { const m = /^(\S+\s+\S+\s+\S+\s+\S+\s+\S+)\s+(\S+)\s+.*node \S*?(scripts\/ops\/\S+\.mjs)/.exec(l); return m && m[2] !== "root" && fs.existsSync(path.join(ROOT, m[3])); }), cron.join("\n"));
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
process.exit(summary("ops-scheduled-backup-test") ? 0 : 1);
