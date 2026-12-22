// Verifies every static internal href in src maps to an existing route. node scripts/check-links.mjs
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
const walk = d => readdirSync(d).flatMap(f => statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]);
const files = walk("src");
const routes = files.filter(f => f.endsWith("page.tsx")).map(f => f.replace(/^src\/app/, "").replace(/\/?page\.tsx$/, "") || "/");
const ok = h => routes.some(r => r === h || new RegExp("^" + r.replace(/\[[^\]]+\]/g, "[^/]+") + "$").test(h));
let bad = 0;
for (const f of files.filter(f => /\.(tsx|ts)$/.test(f))) {
  for (const m of readFileSync(f, "utf8").matchAll(/(?:href=|\[)["'](\/[^"'#?]*)["']/g)) if (!ok(m[1] || "/")) { console.error(`${f}: broken link ${m[1]}`); bad++; }
}
console.log(`routes: ${routes.join(", ")}`); if (bad) process.exit(1); console.log("links ok");
