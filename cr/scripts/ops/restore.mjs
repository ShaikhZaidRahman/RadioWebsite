#!/usr/bin/env node
// Control Room restore, the counterpart of backup.mjs.
// Usage: node scripts/ops/restore.mjs <backup-dir> --yes [--force] [--data-dir <dir>] [--database-url <url>]
// STOP the app and the worker first (nothing here can detect a running writer). Without --yes the backup is only VERIFIED
// (checksums, manifest, archive safety) and nothing is changed (exit 2).
// Order of work (each step stops everything on failure, before the next step touches live data):
//   1. SHA256SUMS: all three files present, nothing missing, every hash equal. 2. manifest readable, database kind equals the target kind.
//   3. audio archive listed: no absolute paths, no "..", nothing outside audio/, no links or special files.
//   4. audio extracted into a staging directory next to the data dir and every file compared with the manifest (sha256, size).
//   5. database:
//        SQLite    the backup copy is copied beside the target, integrity_check + every table's row count and content hash are compared
//                  with the manifest, and only then moved into place. An existing database is refused unless --force; with --force it
//                  (and its -wal/-shm files) is MOVED to <name>.pre-restore-<time>, never deleted.
//        PostgreSQL the target database must already exist (create it empty; user needs the rights pg_restore needs). A target that
//                  already has tables is refused unless --force. pg_restore --clean --if-exists --single-transaction --no-owner
//                  --exit-on-error, then every table is fingerprinted and compared with the manifest (a mismatch here cannot be rolled
//                  back: the restore has been committed, the script says so and exits 1).
//   6. audio: an existing <data-dir>/audio is MOVED to audio.pre-restore-<time>, the staged audio takes its place.
//   7. pictures (backups that contain images.tgz): staged and compared with the manifest in step 4, then <data-dir>/images is MOVED to
//      images.pre-restore-<time> and the staged pictures take its place. A backup made before pictures existed has no images.tgz:
//      it restores as before and <data-dir>/images is left exactly as it is.
// Needs pg_restore on PATH (same or newer major version than the dump) for PostgreSQL backups. Passwords are never put on a command line.
// Exit codes: 0 restored and verified | 1 verification or restore failed | 2 usage error or refused (no --yes, target exists without --force)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  AUDIO_ARCHIVE, DB_FILES, EXIT, FORMAT_VERSION, Failure, IMAGES_ARCHIVE, MANIFEST, SUMS, UsageError, checkAudioArchive, diffFingerprints, fingerprintPg, fingerprintSqlite,
  hashTree, maskUrl, mkdirp, openSqlite, parseArgs, pgClient, pgEnv, resolveTarget, run, sha256File, stamp,
} from "./backup-lib.mjs";

class Refused extends Error {}

/** Step 1-3: returns { manifest } or throws Failure. Touches nothing. */
export async function verifyBackup(dir) {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new UsageError(`not a directory: ${dir}`);
  const sumsFile = path.join(dir, SUMS);
  if (!fs.existsSync(sumsFile)) throw new Failure(`${SUMS} is missing: this is not a complete backup`);
  const entries = fs.readFileSync(sumsFile, "utf8").split("\n").filter(Boolean).map((l) => { const m = /^([0-9a-f]{64})  ([A-Za-z0-9._-]+)$/.exec(l); if (!m) throw new Failure(`${SUMS} has a malformed line`); return { sha: m[1], name: m[2] }; });
  const names = entries.map((e) => e.name).sort();
  const dbName = names.find((n) => Object.values(DB_FILES).includes(n));
  const hasImages = names.includes(IMAGES_ARCHIVE); // absent in backups made before pictures were backed up
  const expected = [AUDIO_ARCHIVE, MANIFEST, dbName, ...(hasImages ? [IMAGES_ARCHIVE] : [])].sort();
  if (!dbName || JSON.stringify(names) !== JSON.stringify(expected)) throw new Failure(`${SUMS} must list exactly one database file, ${AUDIO_ARCHIVE}, ${MANIFEST} (and ${IMAGES_ARCHIVE} for backups that have pictures); it lists: ${names.join(", ")}`);
  for (const e of entries) {
    const f = path.join(dir, e.name);
    if (!fs.existsSync(f)) throw new Failure(`${e.name} is missing`);
    if ((await sha256File(f)) !== e.sha) throw new Failure(`CHECKSUM MISMATCH: ${e.name} was changed or damaged after the backup was made`);
  }
  let manifest;
  try { manifest = JSON.parse(fs.readFileSync(path.join(dir, MANIFEST), "utf8")); } catch { throw new Failure(`${MANIFEST} is not valid JSON`); }
  if (manifest.format !== FORMAT_VERSION) throw new Failure(`unsupported backup format ${manifest.format} (this script reads format ${FORMAT_VERSION})`);
  if (!manifest.db || DB_FILES[manifest.db.kind] !== dbName || !manifest.tables || !manifest.audio?.files) throw new Failure(`${MANIFEST} does not match the files in the backup`);
  if (hasImages !== Boolean(manifest.images)) throw new Failure(`${MANIFEST} and ${SUMS} disagree about whether this backup has pictures`);
  if (hasImages && !Array.isArray(manifest.images.files)) throw new Failure(`${MANIFEST} does not match the files in the backup`);
  await checkAudioArchive(path.join(dir, AUDIO_ARCHIVE));
  if (hasImages) await checkAudioArchive(path.join(dir, IMAGES_ARCHIVE), "images");
  return { manifest, dbFile: path.join(dir, dbName), hasImages };
}

const move = (from, to) => { fs.renameSync(from, to); return to; };

export async function restore(dirArg, opts = {}) {
  const dir = path.resolve(dirArg);
  const { manifest, dbFile, hasImages } = await verifyBackup(dir);
  const t = await resolveTarget({ databaseUrl: opts["database-url"], dataDir: opts["data-dir"] });
  if (t.kind !== manifest.db.kind) throw new Refused(`the backup is a ${manifest.db.kind} backup but the target (DATABASE_URL) is ${t.kind}; restoring across database kinds is not supported`);
  const files = manifest.audio.files;
  const summary = `${Object.keys(manifest.tables).length} tables / ${Object.values(manifest.tables).reduce((s, x) => s + x.rows, 0)} rows, ${files.length} audio files, made ${manifest.created_at}${hasImages ? `, ${manifest.images.files.length} picture files` : ""}`;
  if (!opts.yes) throw new Refused(`backup verified (${summary}). Nothing was changed: add --yes to restore it into ${t.kind === "sqlite" ? t.sqliteFile : maskUrl(t.dbUrl)} and ${t.audioDir}`);

  const ts = stamp();
  mkdirp(t.dataDir);
  const stage = path.join(t.dataDir, `.restore-${ts}`);
  mkdirp(stage);
  const moved = [];
  let sqliteTmp = null;
  try {
    // 4. stage + verify the audio
    const x = await run("tar", ["-xzf", path.join(dir, AUDIO_ARCHIVE), "-C", stage, "--no-same-owner", "--no-same-permissions"]);
    if (x.code !== 0) throw new Failure(`audio archive does not extract: ${x.err.trim().split("\n")[0]}`);
    const got = await hashTree(path.join(stage, "audio"), "");
    const want = [...files].sort((a, b) => (a.name < b.name ? -1 : 1));
    const same = got.length === want.length && got.every((g, i) => g.name === want[i].name && g.size === want[i].size && g.sha256 === want[i].sha256);
    if (!same) throw new Failure("extracted audio does not match the manifest");
    mkdirp(path.join(stage, "audio"));
    if (hasImages) {
      const xi = await run("tar", ["-xzf", path.join(dir, IMAGES_ARCHIVE), "-C", stage, "--no-same-owner", "--no-same-permissions"]);
      if (xi.code !== 0) throw new Failure(`images archive does not extract: ${xi.err.trim().split("\n")[0]}`);
      const gotI = await hashTree(path.join(stage, "images"), "", "images");
      const wantI = [...manifest.images.files].sort((a, b) => (a.name < b.name ? -1 : 1));
      if (!(gotI.length === wantI.length && gotI.every((g, i) => g.name === wantI[i].name && g.size === wantI[i].size && g.sha256 === wantI[i].sha256))) throw new Failure("extracted pictures do not match the manifest");
      mkdirp(path.join(stage, "images"));
    }

    // 5. database
    let problems;
    if (t.kind === "sqlite") {
      if (fs.existsSync(t.sqliteFile) && !opts.force) throw new Refused(`${t.sqliteFile} already exists. Nothing was changed. Use --force to move it aside (to .pre-restore-${ts}) and restore over it`);
      mkdirp(path.dirname(t.sqliteFile));
      sqliteTmp = `${t.sqliteFile}.restore-${ts}.tmp`;
      fs.copyFileSync(dbFile, sqliteTmp);
      const raw = openSqlite(sqliteTmp, { readOnly: true });
      try {
        const ic = raw.prepare("PRAGMA integrity_check").all();
        if (ic.length !== 1 || ic[0].integrity_check !== "ok") throw new Failure("integrity_check failed on the copied database");
        problems = diffFingerprints(manifest.tables, fingerprintSqlite(raw));
      } finally { raw.close(); }
      if (problems.length) throw new Failure(`database copy does not match the manifest, nothing was changed: ${problems.join("; ")}`);
      for (const suffix of ["", "-wal", "-shm"]) { const f = t.sqliteFile + suffix; if (fs.existsSync(f)) moved.push(move(f, `${f}.pre-restore-${ts}`)); }
      fs.renameSync(sqliteTmp, t.sqliteFile); sqliteTmp = null;
      fs.chmodSync(t.sqliteFile, 0o600);
    } else {
      const probe = await pgClient(t.dbUrl);
      try {
        const n = (await probe.query("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema='public'")).rows[0].n;
        if (n > 0 && !opts.force) throw new Refused(`the target database already has ${n} table(s). Nothing was changed. Use --force to restore over it (pg_restore --clean drops and recreates the objects in the dump)`);
      } finally { await probe.end().catch(() => {}); }
      const r = await run("pg_restore", ["--clean", "--if-exists", "--single-transaction", "--no-owner", "--exit-on-error", "--no-password", "-d", pgEnv(t.dbUrl).PGDATABASE, dbFile], { env: pgEnv(t.dbUrl) });
      if (r.code !== 0) throw new Failure(`pg_restore failed (the transaction was rolled back; the audio was not touched): ${r.err.trim().split("\n").slice(0, 3).join(" | ")}`);
      const c = await pgClient(t.dbUrl);
      try { problems = diffFingerprints(manifest.tables, await fingerprintPg(c)); } finally { await c.end().catch(() => {}); }
      if (problems.length) throw new Failure(`DATABASE WAS RESTORED BUT DOES NOT MATCH THE MANIFEST (audio not touched): ${problems.join("; ")}`);
    }

    // 6. audio swap
    if (fs.existsSync(t.audioDir)) moved.push(move(t.audioDir, `${t.audioDir}.pre-restore-${ts}`));
    fs.renameSync(path.join(stage, "audio"), t.audioDir);
    // 7. pictures (only when the backup has them)
    if (hasImages) {
      if (fs.existsSync(t.imagesDir)) moved.push(move(t.imagesDir, `${t.imagesDir}.pre-restore-${ts}`));
      fs.renameSync(path.join(stage, "images"), t.imagesDir);
    }
    return { moved, files: files.length, images: hasImages ? manifest.images.files.length : null, summary, manifest };
  } finally {
    if (sqliteTmp) fs.rmSync(sqliteTmp, { force: true });
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const usage = "usage: node scripts/ops/restore.mjs <backup-dir> --yes [--force] [--data-dir dir] [--database-url url]";
  (async () => {
    let opts;
    try { opts = parseArgs(process.argv.slice(2), { yes: "flag", force: "flag", "data-dir": "value", "database-url": "value", help: "flag" }); }
    catch (e) { console.error(`restore: ${e.message}\n${usage}`); process.exit(EXIT.USAGE); }
    if (opts.help || opts._.length !== 1) { console.log(usage); process.exit(opts.help ? 0 : EXIT.USAGE); }
    try {
      const r = await restore(opts._[0], opts);
      console.log(`Restored and verified: ${r.summary}`);
      for (const m of r.moved) console.log(`  moved aside (not deleted): ${m}`);
      if (r.images === null) console.log("  This backup was made before pictures were backed up: the images folder was left as it is.");
      console.log("Start the app and the worker again. Old pending queue items expire instead of broadcasting late (docs/WORKER.md).");
      process.exit(EXIT.OK);
    } catch (e) {
      if (e instanceof UsageError || e instanceof Refused) { console.error(`restore: ${maskUrl(e.message)}`); process.exit(EXIT.USAGE); }
      console.error(`restore FAILED: ${maskUrl(e.message)}`);
      process.exit(EXIT.FAILED);
    }
  })();
}
