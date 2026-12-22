#!/usr/bin/env node
// Scheduled backup: make a backup, check it, copy it to a SECOND location, then prune old local backups. One-shot, for cron / a systemd timer.
// Usage: node scripts/ops/scheduled-backup.mjs [--out DIR] [--keep 14] [--copy-to DEST] [--dest-keep N] [--copy-timeout-sec 3600]
//          [--core-tables users,schema_migrations] [--data-dir DIR] [--database-url URL] [--webhook URL] [--webhook-on-ok] [--json]
//   --out        local backup folder (default ./backups); each run adds cr-backup-<UTC time>/ (see backup.mjs)
//   --keep       keep this many newest COMPLETE local backups, delete older ones (default 14; minimum 1)
//   --copy-to    the second location. A directory on another disk or a mounted share (/mnt/offsite/cr), an rsync-over-ssh target
//                (user@host:/path/cr; key login only, BatchMode), or rclone:REMOTE:PATH (rclone copy). Without it nothing is copied
//                and the script says so on every run (a single copy on the same machine is not a safe backup).
//   --dest-keep  also prune the second location down to this many backups; ONLY for a plain directory (ssh and rclone targets are left
//                to the destination's own retention)
//   --core-tables  tables that must not be empty in the new backup (default users,schema_migrations; "" = none)
// Steps and what makes each one fail: (1) backup.mjs (any error) (2) the new backup is re-read: manifest, SHA256SUMS, core tables
//   (3) copy by rsync -a (or rclone copy) and a second checksum comparison of source and copy (a plain-directory copy is also
//   verified with the same checks as db-backup-check.mjs and only appears under its final name after it passed) (4) retention.
// Retention is skipped when the backup, its check or the copy failed, so a bad night never deletes the last good backups. A backup that is
//   not complete (no manifest.json or no SHA256SUMS) and any directory not named cr-backup-<UTC> is never touched.
// Exit codes: 0 OK | 1 backup, check, copy or retention failed | 2 usage error | 3 could not run (rsync/rclone not installed, another run is
//   still going). Every non-OK result goes to the webhook (stream-monitor.mjs style: CR_MONITOR_WEBHOOK, one retry; a failed webhook never
//   changes the exit code). Nothing is uploaded unless you give --copy-to. Secrets are never printed (URLs are masked).
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { backup } from "./backup.mjs";
import { checkBackups } from "./db-backup-check.mjs";
import { MANIFEST, SUMS, mkdirp } from "./backup-lib.mjs";
import { EXIT, Usage, emit, maskUrl, num, parseCli, runMain, webhookUrl } from "./ops-common.mjs";

const USAGE = "usage: node scripts/ops/scheduled-backup.mjs [--out DIR] [--keep 14] [--copy-to DEST] [--dest-keep N] [--copy-timeout-sec 3600] [--core-tables a,b] [--data-dir DIR] [--database-url URL] [--webhook URL] [--webhook-on-ok] [--json]";
const DIR_RE = /^cr-backup-\d{8}T\d{6}Z$/;
/** db-backup-check's checkBackups, folded into { ok, detail, name } (freshness is only meaningful right after the backup). */
async function verifyNewest(root, opts) {
  const r = await checkBackups(root, opts);
  const bad = r.checks.filter((c) => !c.ok);
  return { ok: bad.length === 0, name: r.newest, detail: bad.length ? bad.map((c) => `${c.name}: ${c.detail}`).join("; ") : r.checks.map((c) => c.detail).slice(0, 2).join("; ") };
}
class ToolMissing extends Error {}

function exec(cmd, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] }); let out = "", err = "", timedOut = false;
    const k = setTimeout(() => { timedOut = true; p.kill("SIGKILL"); }, timeoutMs);
    p.stdout.on("data", (d) => { out += d; if (out.length > 2e6) out = out.slice(-1e6); });
    p.stderr.on("data", (d) => { err += d; if (err.length > 1e5) err = err.slice(-5e4); });
    p.on("error", (e) => { clearTimeout(k); e.code === "ENOENT" ? reject(new ToolMissing(`${cmd} is not installed or not on PATH`)) : reject(e); });
    p.on("close", (code) => { clearTimeout(k); resolve({ code, out, err, timedOut }); });
  });
}

export function parseDest(dest) {
  if (!dest || /^-/.test(dest) || /[\0\n\r]/.test(dest)) throw new Usage("--copy-to is empty or starts with '-'");
  if (/^rclone:/i.test(dest)) { const t = dest.slice(7); if (!/^[A-Za-z0-9_.-]+:/.test(t) || /^-/.test(t)) throw new Usage("--copy-to rclone:REMOTE:PATH needs a remote name"); return { kind: "rclone", target: t }; }
  if (/^[^/.\\][^/]*:/.test(dest) && !/^[A-Za-z]:[\\/]/.test(dest)) return { kind: "ssh", target: dest.replace(/\/+$/, "") };
  return { kind: "dir", target: path.resolve(dest) };
}
const ssh = "ssh -o BatchMode=yes -o ConnectTimeout=20 -o ServerAliveInterval=15";

export function completeBackups(root) {
  let names; try { names = fs.readdirSync(root); } catch { return []; }
  return names.filter((n) => DIR_RE.test(n)).filter((n) => {
    const p = path.join(root, n);
    try { return fs.lstatSync(p).isDirectory() && fs.existsSync(path.join(p, MANIFEST)) && fs.existsSync(path.join(p, SUMS)); } catch { return false; }
  }).sort().reverse(); // newest first (the name is a UTC time)
}
/** Deletes all but the `keep` newest complete backups in root. Never deletes `protect`. Returns the removed names. */
export function prune(root, keep, protect) {
  const removed = [];
  for (const n of completeBackups(root).slice(keep)) { if (n === protect) continue; fs.rmSync(path.join(root, n), { recursive: true, force: true }); removed.push(n); }
  return removed;
}

async function copyOne(dir, dest, timeoutMs) {
  try { return await copyOneInner(dir, dest, timeoutMs); }
  catch (e) {
    // a plain-directory destination never keeps a half copy (it would be re-used by the next run and could mask a problem)
    if (dest.kind === "dir") fs.rmSync(path.join(dest.target, `${path.basename(dir)}.partial`), { recursive: true, force: true });
    throw e;
  }
}
async function copyOneInner(dir, dest, timeoutMs) {
  const name = path.basename(dir), ms = timeoutMs;
  if (dest.kind === "rclone") {
    const to = `${dest.target.replace(/\/+$/, "")}/${name}`;
    const c = await exec("rclone", ["copy", "--", dir, to], ms);
    if (c.timedOut) throw new Error(`rclone copy did not finish within ${ms / 1000}s`);
    if (c.code !== 0) throw new Error(`rclone copy failed (exit ${c.code}): ${maskUrl(c.err.trim().split("\n").slice(-2).join(" | "))}`);
    const v = await exec("rclone", ["check", "--one-way", "--", dir, to], ms);
    if (v.code !== 0) throw new Error(`rclone check found a difference after the copy: ${maskUrl(v.err.trim().split("\n").slice(-2).join(" | "))}`);
    return `rclone copy + check of ${name}`;
  }
  const isDir = dest.kind === "dir";
  if (isDir) mkdirp(dest.target);
  const finalPath = isDir ? path.join(dest.target, name) : `${dest.target}/${name}`;
  const into = isDir ? `${finalPath}.partial` : finalPath;          // a plain directory only shows the final name after it passed the checks
  const base = ["-a", "--partial", ...(isDir ? [] : ["-e", ssh, "--timeout=60"])];
  const c = await exec("rsync", [...base, "--", `${dir}/`, `${into}/`], ms);
  if (c.timedOut) throw new Error(`rsync did not finish within ${ms / 1000}s`);
  if (c.code !== 0) throw new Error(`rsync failed (exit ${c.code}): ${maskUrl(c.err.trim().split("\n").slice(-2).join(" | "))}`);
  const v = await exec("rsync", [...base, "--checksum", "--dry-run", "--itemize-changes", "--delete", "--", `${dir}/`, `${into}/`], ms);
  if (v.code !== 0 || v.out.trim()) throw new Error(`the copy differs from the source after rsync${v.out.trim() ? `: ${v.out.trim().split("\n").slice(0, 3).join(" | ")}` : ` (exit ${v.code})`}`);
  if (isDir) {
    fs.rmSync(finalPath, { recursive: true, force: true });
    fs.renameSync(into, finalPath);
    const chk = await verifyNewest(dest.target, { maxAgeHours: 24 * 3650, coreTables: [] }); // freshness is not the point of a copy check
    if (!chk.ok) { fs.rmSync(finalPath, { recursive: true, force: true }); throw new Error(`the copy failed the backup check: ${chk.detail}`); }
  }
  return `rsync of ${name} verified by checksum`;
}

/** The whole run. Returns { status, exit, detail, findings, extra }. */
export async function scheduledBackup(o) {
  const out = path.resolve(o.out ?? "./backups"); mkdirp(out);
  const lock = path.join(out, ".scheduled-backup.lock");
  try { fs.writeFileSync(lock, String(process.pid), { flag: "wx", mode: 0o600 }); }
  catch (e) {
    if (e.code !== "EEXIST") throw e;
    let pid = NaN; try { pid = Number(fs.readFileSync(lock, "utf8")); } catch { /* gone */ }
    let alive = false; if (Number.isInteger(pid) && pid > 0) { try { process.kill(pid, 0); alive = true; } catch (k) { alive = k.code === "EPERM"; } }
    if (alive) return { status: "ALREADY_RUNNING", exit: EXIT.COULD_NOT_MEASURE, detail: `another scheduled backup is still running (pid ${pid}); the previous run is taking longer than the timer interval` };
    fs.rmSync(lock, { force: true }); fs.writeFileSync(lock, String(process.pid), { flag: "wx", mode: 0o600 });
  }
  const findings = [];
  try {
    let r;
    try { r = await backup({ out, "data-dir": o["data-dir"], "database-url": o["database-url"] }); }
    catch (e) { return { status: "BACKUP_FAILED", exit: EXIT.BREACHED, detail: maskUrl(e.message).slice(0, 300) }; }
    const name = path.basename(r.dir);
    if (r.warnings) findings.push(`${r.warnings} announcement row(s) point at audio that is not in the backup (see manifest.json)`);
    const chk = await verifyNewest(out, { maxAgeHours: 1, coreTables: o.coreTables });
    if (!chk.ok || chk.name !== name) return { status: "VERIFY_FAILED", exit: EXIT.BREACHED, detail: `the new backup ${name} failed its own check: ${chk.detail}`, findings };
    let copied = null;
    if (o.dest) {
      try { copied = await copyOne(r.dir, o.dest, o.copyTimeoutMs); }
      catch (e) {
        if (e instanceof ToolMissing) return { status: "COPY_TOOL_MISSING", exit: EXIT.COULD_NOT_MEASURE, detail: `${e.message}. The backup ${name} exists locally but was NOT copied. Local retention was skipped.`, findings };
        return { status: "COPY_FAILED", exit: EXIT.BREACHED, detail: `backup ${name} was made but NOT copied to the second location: ${maskUrl(e.message).slice(0, 300)}. Local retention was skipped.`, findings };
      }
    } else findings.push("no --copy-to: the only copy of this backup is on this machine");
    let removed = [], removedDest = [];
    try {
      removed = prune(out, o.keep, name);
      if (o.dest?.kind === "dir" && o.destKeep) removedDest = prune(o.dest.target, o.destKeep, name);
    } catch (e) { return { status: "RETENTION_FAILED", exit: EXIT.BREACHED, detail: `backup ${name} is fine${copied ? " and copied" : ""}, but old backups could not be removed: ${e.message.slice(0, 200)}`, findings }; }
    return { status: "OK", exit: EXIT.OK, findings, detail: `${name}: checked${copied ? `; ${copied}` : "; not copied (no --copy-to)"}; removed ${removed.length} old local backup(s)${o.dest?.kind === "dir" && o.destKeep ? `, ${removedDest.length} at the second location` : ""}`, extra: { backup: name, copied: !!copied, removed_local: removed.length } };
  } finally { fs.rmSync(lock, { force: true }); }
}

async function main() {
  const a = parseCli(process.argv.slice(2), { out: "value", keep: "value", "copy-to": "value", "dest-keep": "value", "copy-timeout-sec": "value", "core-tables": "value", "data-dir": "value", "database-url": "value", webhook: "value", "webhook-on-ok": "flag", json: "flag", help: "flag" });
  if (a.help) { console.log(USAGE); process.exit(0); }
  if (a._.length) throw new Usage("no positional arguments are accepted");
  const o = { out: a.out, keep: num("keep", a.keep ?? "14", 1, 3650), dest: a["copy-to"] !== undefined ? parseDest(a["copy-to"]) : null,
    destKeep: a["dest-keep"] !== undefined ? num("dest-keep", a["dest-keep"], 1, 3650) : 0, copyTimeoutMs: num("copy-timeout-sec", a["copy-timeout-sec"] ?? "3600", 5, 86400) * 1000,
    coreTables: (a["core-tables"] ?? "users,schema_migrations").split(",").map((s) => s.trim()).filter(Boolean), "data-dir": a["data-dir"], "database-url": a["database-url"] };
  if (o.destKeep && o.dest?.kind !== "dir") throw new Usage("--dest-keep works only with a plain directory as --copy-to");
  if (o.dest?.kind === "dir" && o.out && path.resolve(o.out) === o.dest.target) throw new Usage("--copy-to must not be the same folder as --out");
  const hook = webhookUrl(a);
  const r = await scheduledBackup(o);
  await emit({ tool: "scheduled-backup", ...r }, a, hook);
  process.exit(r.exit);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) runMain(USAGE, main);
