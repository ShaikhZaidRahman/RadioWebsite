// Dependency-free data checks: node --experimental-strip-types scripts/smoke.mjs
import assert from "node:assert";
import { programmes, rjs, episodes, getRJ, getEpisode, shows, getShow, slugify } from "../src/lib/data.ts";
const uniq = a => new Set(a).size === a.length;
assert(uniq(rjs.map(r => r.id)) && uniq(episodes.map(e => e.id)) && uniq(programmes.map(p => p.id)), "ids must be unique");
for (const p of programmes) { assert(p.day >= 0 && p.day <= 6, `day ${p.id}`); assert(p.start < p.end, `time ${p.id}`); assert(rjs.some(r => r.name === p.rj), `unknown RJ ${p.rj}`); }
assert(getRJ("aanya") && !getRJ("nope") && getEpisode("e1"), "getters");
console.log("smoke ok");
for (const p of programmes) assert(getShow(slugify(p.name)), `no show page for "${p.name}"`);
for (const r of rjs) assert(getShow(slugify(r.show)), `no show page for RJ show "${r.show}"`);
for (const s of shows) assert(rjs.some(r => r.id === s.rjId), `show ${s.slug} has unknown RJ`);
console.log("shows ok");
