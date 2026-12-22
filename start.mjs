// Starts both apps for manual testing. Ctrl+C stops both.  Control Room: http://localhost:3000   Website: http://localhost:3001
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const apps = [["Control Room", "cr", 3000], ["Website", "college-radio", 3001]];
for (const [, dir] of apps) if (!fs.existsSync(path.join(here, dir, ".next", "BUILD_ID"))) { console.error("Not set up yet. Run  node setup.mjs  first."); process.exit(1); }
const kids = apps.map(([name, dir, port]) => {
  const cwd = path.join(here, dir);
  const k = spawn(process.execPath, [path.join(cwd, "node_modules", "next", "dist", "bin", "next"), "start", "-p", String(port), "-H", "127.0.0.1"], { cwd, stdio: "inherit" });
  k.on("exit", (code) => { if (!stopping) { console.error(`${name} stopped (exit ${code}). Is port ${port} already in use?`); stop(1); } });
  return k;
});
let stopping = false;
function stop(code = 0) { stopping = true; kids.forEach((k) => k.kill()); process.exitCode = code; }
process.on("SIGINT", () => stop()); process.on("SIGTERM", () => stop());
console.log("\nControl Room: http://localhost:3000\nWebsite:      http://localhost:3001\nUse Chrome or Firefox. Press Ctrl+C to stop.\n");
