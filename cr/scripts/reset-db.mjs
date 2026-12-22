// Deletes the local database, uploaded audio and previews. Demo data is re-created on next start.
import fs from "node:fs";
import path from "node:path";
const dir = path.resolve(process.env.DATA_DIR || "./data");
fs.rmSync(dir, { recursive: true, force: true });
console.log(`Removed ${dir}. Restart the app to re-seed demo data.`);
