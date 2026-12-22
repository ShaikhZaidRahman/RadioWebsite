// Helper for scripts/ops-backup-test.mjs: runs the REAL app database layer (migrations, demo seed, storage adapter) in a child process.
//   seed  -> getDb() with SEED_DEMO_DATA=true: migrates and creates the demo users, announcements (with real audio files), queue, schedule, log
//   check -> opens an existing (restored) database with the app code and prints {users, announcements, missingAudio, migrations} as one JSON line
import "./load-env";
import fs from "fs";
async function main() {
  const mode = process.argv[2];
  const { getDb, closeDb } = await import("../src/lib/db");
  const db = await getDb();
  if (mode === "check") {
    const { storage } = await import("../src/lib/adapters/storage");
    const anns = await storage.listAnnouncements(false);
    const missing = anns.filter((a) => { const p = storage.audioPath(a.filename); return !p || !fs.existsSync(p); }).length;
    const users = (await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM users"))!.n;
    const migrations = (await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM schema_migrations"))!.n;
    console.log(JSON.stringify({ users: Number(users), announcements: anns.length, missingAudio: missing, migrations: Number(migrations) }));
  } else if (mode !== "seed") throw new Error("usage: seed | check");
  await closeDb();
}
main().catch((e) => { console.error(e); process.exit(1); });
