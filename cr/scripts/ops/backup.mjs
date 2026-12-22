#!/usr/bin/env node
// Control Room backup: database + audio into one timestamped directory.
// Usage: node scripts/ops/backup.mjs [--out <dir>] [--data-dir <dir>] [--database-url <url>] [--strict]
//   --out           where the backup directory is created (default ./backups); the directory is cr-backup-<UTC time>
//   --data-dir      default DATA_DIR from the environment / .env (./data); audio is <data-dir>/audio, pictures are <data-dir>/images
//   --database-url  default DATABASE_URL (file:... = SQLite, postgres://... = PostgreSQL)
//   --strict        exit 1 if a database row points at an audio file that is not in the backup (the backup is still written)
// Output (mode 700 directory, 600 files): database.sqlite | database.dump, audio.tgz, images.tgz, manifest.json, SHA256SUMS.
//   images.tgz holds <data-dir>/images (pictures of shows, RJs and podcasts); it is always written, empty if there are none.
// The manifest holds per-table row counts and content hashes and every audio file's sha256; no passwords, no URLs.
// Order: DATABASE first, then audio. A file uploaded in between is an orphan in the archive (harmless); the reverse order could
//   leave a row whose file is not in the archive. A file DELETED in between can still leave one, so the backup checks every
//   announcement row against the archive, records the result in the manifest and warns (exit 1 with --strict).
// SQLite: online-safe (VACUUM INTO). PostgreSQL: pg_dump -Fc inside one exported snapshot, so dump and manifest agree. Needs pg_dump
//   (same or newer major version than the server) on PATH. All DATA stays on this machine: nothing is uploaded anywhere.
// Exit codes: 0 OK | 1 failed (or --strict warning) | 2 usage error
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  AUDIO_ARCHIVE, DB_FILES, EXIT, FORMAT_VERSION, Failure, IMAGES_ARCHIVE, MANIFEST, UsageError, SUMS, checkAudioArchive, fingerprintPg, fingerprintSqlite, hashTree,
  maskUrl, mkdirp, openSqlite, parseArgs, pgClient, pgEnv, resolveTarget, rowsWithoutAudio, run, stamp, writeSums,
} from "./backup-lib.mjs";

export async function backup(opts = {}) {
  const t = await resolveTarget({ databaseUrl: opts["database-url"], dataDir: opts["data-dir"] });
  const outRoot = path.resolve(opts.out ?? "./backups");
  mkdirp(outRoot);
  const dir = path.join(outRoot, `cr-backup-${stamp()}`);
  try { fs.mkdirSync(dir, { mode: 0o700 }); } catch (e) { throw new Failure(e.code === "EEXIST" ? `${dir} already exists (wait a second and retry)` : `cannot create ${dir}: ${e.message}`); }
  fs.chmodSync(dir, 0o700);
  const dbFile = DB_FILES[t.kind];
  let tables, announcements, migrations, ok = false;

  try {
    // 1. database
    if (t.kind === "sqlite") {
      if (!fs.existsSync(t.sqliteFile)) throw new Failure(`SQLite database not found: ${t.sqliteFile}`);
      const src = openSqlite(t.sqliteFile);
      try { src.exec(`VACUUM INTO '${path.join(dir, dbFile).replace(/'/g, "''")}'`); } finally { src.close(); }
      const copy = openSqlite(path.join(dir, dbFile), { readOnly: true });
      try {
        const ic = copy.prepare("PRAGMA integrity_check").all();
        if (ic.length !== 1 || ic[0].integrity_check !== "ok") throw new Failure(`integrity_check failed on the backup copy: ${JSON.stringify(ic).slice(0, 200)}`);
        tables = fingerprintSqlite(copy);
        announcements = copy.prepare("SELECT id, filename FROM announcements ORDER BY id").all();
        migrations = copy.prepare("SELECT version FROM schema_migrations ORDER BY version").all().map((x) => x.version);
      } finally { copy.close(); }
    } else {
      const c = await pgClient(t.dbUrl);
      try {
        await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
        const snap = (await c.query("SELECT pg_export_snapshot() AS s")).rows[0].s;
        const r = await run("pg_dump", ["-Fc", "--no-password", `--snapshot=${snap}`, "-f", path.join(dir, dbFile)], { env: pgEnv(t.dbUrl) });
        if (r.code !== 0) throw new Failure(`pg_dump failed: ${r.err.trim().split("\n").slice(0, 3).join(" | ")}`);
        tables = await fingerprintPg(c);
        announcements = (await c.query("SELECT id, filename FROM announcements ORDER BY id")).rows;
        migrations = (await c.query("SELECT version FROM schema_migrations ORDER BY version")).rows.map((x) => x.version);
        await c.query("COMMIT");
      } finally { await c.end().catch(() => {}); }
    }

    // 2. audio (the archive is the source of truth for the manifest: files are hashed from a scratch extraction of the archive itself)
    const archive = path.join(dir, AUDIO_ARCHIVE);
    const tarArgs = fs.existsSync(t.audioDir) ? ["-C", t.dataDir, "-czf", archive, "audio"] : ["-czf", archive, "--files-from", "/dev/null"];
    const tr = await run("tar", tarArgs);
    if (tr.code === 1) console.error(`WARNING: tar reported a file that changed while it was read (${tr.err.trim().split("\n")[0]}); the archive is still self-consistent`);
    else if (tr.code !== 0) throw new Failure(`tar failed: ${tr.err.trim().split("\n")[0]}`);
    await checkAudioArchive(archive);
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "cr-backup-verify-"));
    let audio;
    try {
      const x = await run("tar", ["-xzf", archive, "-C", scratch, "--no-same-owner"]);
      if (x.code !== 0) throw new Failure(`audio archive does not extract: ${x.err.trim().split("\n")[0]}`);
      audio = await hashTree(path.join(scratch, "audio"), "");
    } finally { fs.rmSync(scratch, { recursive: true, force: true }); }

    // 2b. pictures: same archive, link and path checks as audio; hashed from a scratch extraction of the archive itself
    const imagesArchive = path.join(dir, IMAGES_ARCHIVE);
    const ir = await run("tar", fs.existsSync(t.imagesDir) ? ["-C", t.dataDir, "-czf", imagesArchive, "images"] : ["-czf", imagesArchive, "--files-from", "/dev/null"]);
    if (ir.code === 1) console.error(`WARNING: tar reported a picture that changed while it was read (${ir.err.trim().split("\n")[0]}); the archive is still self-consistent`);
    else if (ir.code !== 0) throw new Failure(`tar failed (images): ${ir.err.trim().split("\n")[0]}`);
    await checkAudioArchive(imagesArchive, "images");
    const iscratch = fs.mkdtempSync(path.join(os.tmpdir(), "cr-backup-verify-"));
    let images;
    try {
      const ix = await run("tar", ["-xzf", imagesArchive, "-C", iscratch, "--no-same-owner"]);
      if (ix.code !== 0) throw new Failure(`images archive does not extract: ${ix.err.trim().split("\n")[0]}`);
      images = await hashTree(path.join(iscratch, "images"), "", "images");
    } finally { fs.rmSync(iscratch, { recursive: true, force: true }); }

    // 3. do the database rows and the audio agree?
    const missing = rowsWithoutAudio(announcements, new Set(audio.map((f) => f.name)));
    const referenced = new Set(announcements.map((a) => a.filename));
    const orphans = audio.filter((f) => !referenced.has(f.name)).length;

    // 4. manifest + checksums
    const manifest = {
      format: FORMAT_VERSION, tool: "college-radio-control-room backup.mjs", created_at: new Date().toISOString(),
      db: { kind: t.kind, file: dbFile, bytes: fs.statSync(path.join(dir, dbFile)).size, dump_format: t.kind === "postgres" ? "pg_dump -Fc" : "VACUUM INTO", migrations_applied: migrations },
      tables,
      audio: { archive: AUDIO_ARCHIVE, bytes: fs.statSync(archive).size, files: audio },
      images: { archive: IMAGES_ARCHIVE, bytes: fs.statSync(imagesArchive).size, files: images },
      consistency: { announcement_rows: announcements.length, rows_without_audio: missing.slice(0, 50), rows_without_audio_count: missing.length, audio_files_without_row: orphans },
    };
    fs.writeFileSync(path.join(dir, MANIFEST), JSON.stringify(manifest, null, 2) + "\n", { mode: 0o600 });
    await writeSums(dir, [dbFile, AUDIO_ARCHIVE, IMAGES_ARCHIVE, MANIFEST]);
    for (const f of [dbFile, AUDIO_ARCHIVE, IMAGES_ARCHIVE, MANIFEST, SUMS]) fs.chmodSync(path.join(dir, f), 0o600);
    ok = true;
    return { dir, manifest, warnings: missing.length };
  } finally {
    if (!ok) fs.rmSync(dir, { recursive: true, force: true }); // never leave a half-written backup that looks like a real one
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  (async () => {
    let opts;
    try { opts = parseArgs(process.argv.slice(2), { out: "value", "data-dir": "value", "database-url": "value", strict: "flag", help: "flag" }); }
    catch (e) { console.error(`backup: ${e.message}\nusage: node scripts/ops/backup.mjs [--out dir] [--data-dir dir] [--database-url url] [--strict]`); process.exit(EXIT.USAGE); }
    if (opts.help || opts._.length) { console.log("usage: node scripts/ops/backup.mjs [--out dir] [--data-dir dir] [--database-url url] [--strict]"); process.exit(opts.help ? 0 : EXIT.USAGE); }
    try {
      const r = await backup(opts);
      const m = r.manifest;
      console.log(`Backup written: ${r.dir}`);
      console.log(`  database: ${m.db.kind}, ${Object.keys(m.tables).length} tables, ${Object.values(m.tables).reduce((s, x) => s + x.rows, 0)} rows`);
      console.log(`  audio:    ${m.audio.files.length} files (${m.audio.bytes} bytes archived)`);
      console.log(`  pictures: ${m.images.files.length} files (${m.images.bytes} bytes archived)`);
      if (r.warnings) console.error(`WARNING: ${r.warnings} announcement row(s) point at audio that is not in this backup (listed in manifest.json: consistency). Run it again.`);
      process.exit(r.warnings && opts.strict ? EXIT.FAILED : EXIT.OK);
    } catch (e) {
      if (e instanceof UsageError) { console.error(`backup: ${e.message}`); process.exit(EXIT.USAGE); }
      console.error(`backup FAILED: ${maskUrl(e.message)}`);
      process.exit(EXIT.FAILED);
    }
  })();
}
