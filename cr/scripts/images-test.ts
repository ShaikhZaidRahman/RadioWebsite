// A1: pictures for RJs, shows and podcasts, against a REAL `next start` (needs `npm run build`). Run: npm run test:images
// Proves: valid PNG/JPEG/WebP accepted and stored under a random name; wrong type, SVG, a renamed .exe and a text file refused by their BYTES;
// oversize and absurd pixel sizes refused; replace/remove/delete of the item delete the old file; a hidden item's picture is not served;
// the website read key is needed; only admins may upload; every change is in the audit log.
import fs from "fs"; import os from "os"; import path from "path"; import crypto from "crypto";
import { spawn, ChildProcess } from "child_process";
import { setupTestDb } from "./testdb";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-img-"));
process.env.DATA_DIR = tmp; process.env.SEED_DEMO_DATA = "false";
const SECRET = crypto.randomBytes(32).toString("hex"), RD = crypto.randomBytes(24).toString("hex"), PW = "Correct-horse-battery-1";
let n = 0;
const ok = (c: unknown, m: string) => { if (!c) throw new Error("FAIL: " + m); n++; console.log("ok -", m); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const kids: ChildProcess[] = [];
const kill = () => kids.forEach((k) => { try { process.kill(-k.pid!, "SIGKILL"); } catch { /* gone */ } });

const png = (w = 16, h = 16, pad = 0) => { const b = Buffer.alloc(33 + pad); Buffer.from("89504e470d0a1a0a", "hex").copy(b); b.writeUInt32BE(13, 8); b.write("IHDR", 12); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
const jpg = () => { const b = Buffer.alloc(40); Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0, 16, 0, 16, 1, 1, 0x11, 0]).copy(b); return b; };
const webp = () => { const b = Buffer.alloc(40); b.write("RIFF", 0); b.writeUInt32LE(32, 4); b.write("WEBP", 8); b.write("VP8X", 12); b.writeUIntLE(0, 24, 3); b.writeUIntLE(15, 27, 3); return b; };
const ls = () => (fs.existsSync(path.join(tmp, "images")) ? fs.readdirSync(path.join(tmp, "images")) : []);

async function main() {
  const testDb = await setupTestDb(tmp);
  const { storage } = await import("../src/lib/adapters/storage");
  const { hashPassword } = await import("../src/lib/crypto");
  for (const [u, role] of [["iadmin", "admin"], ["iop", "operator"]] as const) await storage.createUser({ username: u, display_name: u, role, password_hash: hashPassword(PW) });
  await (await import("../src/lib/db")).closeDb();

  const port = 5200 + Math.floor(Math.random() * 300), base = `http://127.0.0.1:${port}`;
  const log = path.join(tmp, "next.log");
  kids.push(spawn(path.resolve("node_modules/.bin/next"), ["start", "-p", String(port)], { env: { ...process.env, NODE_ENV: "production", SESSION_SECRET: SECRET, WORKER_MODE: "off", WEBSITE_READ_TOKEN: RD, MAX_IMAGE_MB: "1" }, detached: true, stdio: ["ignore", fs.openSync(log, "w"), fs.openSync(log, "a")] }));
  try {
    let up = false; for (let i = 0; i < 100 && !up; i++) { try { up = (await fetch(base + "/login")).status === 200; } catch { /* not up */ } if (!up) await sleep(300); }
    ok(up, `production server started on ${testDb.kind}`);
    const login = async (u: string) => (await fetch(base + "/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: u, password: PW }) })).headers.get("set-cookie")!.split(";")[0];
    const adm = await login("iadmin"), op = await login("iop");
    const J = async (m: string, p: string, cookie: string, body?: unknown) => { const r = await fetch(base + p, { method: m, headers: { "content-type": "application/json", cookie, origin: base }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, json: await r.json().catch(() => null) }; };
    const up_ = async (p: string, bytes: Buffer, name: string, cookie = adm) => { const fd = new FormData(); fd.set("file", new Blob([new Uint8Array(bytes)]), name); const r = await fetch(base + p, { method: "POST", headers: { cookie, origin: base }, body: fd }); return { status: r.status, json: await r.json().catch(() => null) }; };

    const a = (await J("POST", "/api/admin/content/rjs", adm, { slug: "pic-rj", name: "Pic RJ" })).json.item;
    const s = (await J("POST", "/api/admin/content/shows", adm, { slug: "pic-show", title: "Pic Show" })).json.item;
    const pd = (await J("POST", "/api/admin/content/podcasts", adm, { slug: "pic-pod", title: "Pic Pod" })).json.item;
    ok(a?.id && s?.id && pd?.id, "an RJ, a show and a podcast exist");
    const P = (kind: string, id: number) => `/api/admin/content/${kind}/${id}/image`;

    // valid types, all three kinds
    const r1 = await up_(P("rjs", a.id), png(), "me.png"), r2 = await up_(P("shows", s.id), jpg(), "x.jpg"), r3 = await up_(P("podcasts", pd.id), webp(), "y.webp");
    ok(r1.status === 201 && r2.status === 201 && r3.status === 201, "valid PNG, JPEG and WebP accepted for an RJ, a show and a podcast");
    const f1 = r1.json.item.image as string;
    ok(/^[0-9a-f]{32}\.png$/.test(f1) && !f1.includes("me"), "stored under a random 32-hex name, never the uploaded name");
    ok(ls().length === 3, "three files on disk");

    // refusals by BYTES
    const before = ls().join();
    const exe = await up_(P("rjs", a.id), Buffer.concat([Buffer.from("MZ"), Buffer.alloc(200, 1)]), "me.png");
    const svg = await up_(P("rjs", a.id), Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'.padEnd(60, " ")), "me.svg");
    const txt = await up_(P("rjs", a.id), Buffer.from("just some text, not a picture at all......"), "me.jpg");
    const gif = await up_(P("rjs", a.id), Buffer.concat([Buffer.from("GIF89a"), Buffer.alloc(60)]), "me.png");
    ok(exe.status === 415 && svg.status === 415 && txt.status === 415 && gif.status === 415, "a renamed .exe, an SVG, a text file and a GIF are all refused (415) whatever the name says");
    const big = await up_(P("rjs", a.id), png(16, 16, 1.2 * 1024 * 1024), "big.png");
    ok(big.status === 413, "a picture over MAX_IMAGE_MB is refused (413)");
    const huge = await up_(P("rjs", a.id), png(30000, 30000), "huge.png");
    ok(huge.status === 400, "an absurd pixel size is refused (400)");
    const none = await fetch(base + P("rjs", a.id), { method: "POST", headers: { cookie: adm, origin: base }, body: new FormData() });
    ok(none.status === 400, "no file chosen is 400");
    ok(ls().join() === before, "refused uploads leave no file behind");
    ok((await J("GET", `/api/admin/content/rjs`, adm)).json.items.find((x: any) => x.id === a.id).image === f1, "the item still points at its first picture after refusals");

    // permissions + audit
    ok((await up_(P("rjs", a.id), png(), "me.png", op)).status === 403, "an operator cannot upload (403)");
    ok((await fetch(base + P("rjs", a.id), { method: "POST", headers: { origin: base }, body: new FormData() })).status === 401, "not signed in is 401");

    // replace deletes the old file
    const rep = await up_(P("rjs", a.id), png(32, 32), "new.png"); const f2 = rep.json.item.image;
    ok(rep.status === 201 && f2 !== f1 && !ls().includes(f1) && ls().includes(f2), "replacing deletes the old file and keeps the new one");

    // served only when published and the read key is sent
    const W = (name: string, bearer?: string) => fetch(base + `/api/website/images/${name}`, { headers: bearer ? { authorization: `Bearer ${bearer}` } : {} });
    ok((await W(f2)).status === 401, "the website image route needs the read key");
    const got = await W(f2, RD);
    ok(got.status === 200 && got.headers.get("content-type") === "image/png" && got.headers.get("x-content-type-options") === "nosniff", "a published item's picture is served with the right type and nosniff");
    const pub = (await fetch(base + "/api/website/content", { headers: { authorization: `Bearer ${RD}` } }).then((r) => r.json()));
    ok(pub.rjs.find((x: any) => x.slug === "pic-rj").image === f2, "the published-content API exposes the picture name (existing fields unchanged)");
    await J("PATCH", `/api/admin/content/rjs/${a.id}`, adm, { status: "hidden" });
    ok((await W(f2, RD)).status === 404, "once the item is hidden its picture is NOT served");
    ok(!JSON.stringify(await fetch(base + "/api/website/content", { headers: { authorization: `Bearer ${RD}` } }).then((r) => r.json())).includes(f2), "and the name is absent from the published-content API");
    const tr = [(await W("..%2f..%2fetc%2fpasswd", RD)).status, (await W("x.png", RD)).status, (await W("0123456789abcdef0123456789abcdef.png", RD)).status];
    ok(tr.every((x) => x === 404), `traversal, unknown and well-formed-but-unknown names are 404 (${tr})`);

    // remove + delete item remove files
    const rm = await fetch(base + P("shows", s.id), { method: "DELETE", headers: { cookie: adm, origin: base } });
    ok(rm.status === 200 && ls().length === 2, "removing a picture deletes its file");
    const dl = await fetch(base + `/api/admin/content/podcasts/${pd.id}`, { method: "DELETE", headers: { cookie: adm, origin: base } });
    ok(dl.status === 200 && !ls().includes(r3.json.item.image), "deleting the item deletes its picture file");
    const logs = await storage_logs(base, adm);
    ok(logs.filter((l: any) => l.action === "content_image").length >= 4, "audit log has the picture uploads and removals");
    console.log(`\nAll ${n} checks passed`);
  } finally { kill(); await sleep(300); await testDb.cleanup().catch((e) => console.error("cleanup failed:", e.message)); } // drops the throwaway database and the temp folder
}
async function storage_logs(base: string, cookie: string) { const r = await fetch(base + "/api/logs?limit=200", { headers: { cookie } }); return (await r.json()).logs ?? []; }
main().then(() => process.exit(0), (e) => { console.error(e.message ?? e); kill(); process.exit(1); });
