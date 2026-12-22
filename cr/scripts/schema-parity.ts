// Schema parity check: applies migrations/sqlite and migrations/postgres to throwaway databases, introspects both and fails on any drift
// (migration file names, tables, columns, normalised types, NOT NULL, primary keys, defaults, foreign keys + ON DELETE, indexes, CHECK value lists).
// Needs a reachable Postgres (CR_TEST_PG_URL, default postgres://cr:crtest@127.0.0.1:5432/postgres). Run: npm run test:parity
import fs from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";
import { Client } from "pg";

const ROOT = path.resolve(__dirname, "..", "migrations");
const ADMIN = process.env.CR_TEST_PG_URL || "postgres://cr:crtest@127.0.0.1:5432/postgres";

interface Col { type: string; notnull: boolean; pk: boolean; def: string | null }
interface Schema {
  cols: Record<string, Record<string, Col>>;
  fks: string[];
  indexes: string[];
  checks: string[];
}

const normType = (t: string) => {
  t = t.toLowerCase();
  if (/int|serial/.test(t)) return "int";
  if (/double|real|float|numeric/.test(t)) return "real";
  if (/text|char/.test(t)) return "text";
  return t;
};
const normDef = (d: string | null) => {
  if (d == null) return null;
  d = d.replace(/::[a-z ]+/g, "").replace(/^\(+|\)+$/g, "").replace(/^'(.*)'$/, "$1");
  return /^nextval/.test(d) ? null : d; // serial/autoincrement default is not a real default
};
/** CHECK (col IN ('a','b')) -> "table.col in a,b" (sorted) from either dialect's text. */
function checkLists(table: string, sql: string): string[] {
  const out: string[] = [];
  for (const m of sql.matchAll(/\(?\s*"?(\w+)"?\s*(?:\)?::\w+\s*)?(?:IN\s*\(|=\s*ANY\s*\(\(?ARRAY\[)([^\])]*)/gi)) {
    const vals = [...m[2].matchAll(/'([^']*)'/g)].map((x) => x[1]).sort();
    if (vals.length) out.push(`${table}.${m[1]} in ${vals.join(",")}`);
  }
  return out;
}

async function sqliteSchema(): Promise<{ s: Schema; files: string[] }> {
  const sqlite = (process as any).getBuiltinModule("node:sqlite");
  const db = new sqlite.DatabaseSync(":memory:");
  const dir = path.join(ROOT, "sqlite");
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  for (const f of files) db.exec(fs.readFileSync(path.join(dir, f), "utf8"));
  const s: Schema = { cols: {}, fks: [], indexes: [], checks: [] };
  const tables = db.prepare("SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all() as { name: string; sql: string }[];
  for (const t of tables) {
    s.cols[t.name] = {};
    for (const c of db.prepare(`PRAGMA table_info(${t.name})`).all() as any[])
      s.cols[t.name][c.name] = { type: normType(c.type), notnull: !!c.notnull || !!c.pk, pk: !!c.pk, def: normDef(c.dflt_value) };
    for (const f of db.prepare(`PRAGMA foreign_key_list(${t.name})`).all() as any[])
      s.fks.push(`${t.name}.${f.from} -> ${f.table}.${f.to} on delete ${String(f.on_delete).toLowerCase()}`);
    for (const i of db.prepare(`PRAGMA index_list(${t.name})`).all() as any[]) {
      if (i.origin === "pk") continue; // primary keys are compared per column
      const cols = (db.prepare(`PRAGMA index_info(${i.name})`).all() as any[]).sort((a, b) => a.seqno - b.seqno).map((x) => x.name);
      s.indexes.push(`${t.name}(${cols.join(",")})${i.unique ? " unique" : ""}`);
    }
    s.checks.push(...checkLists(t.name, t.sql));
  }
  db.close();
  return { s, files };
}

async function pgSchema(): Promise<{ s: Schema; files: string[] }> {
  const name = `cr_parity_${crypto.randomBytes(4).toString("hex")}`;
  const a = new Client({ connectionString: ADMIN }); await a.connect(); await a.query(`CREATE DATABASE ${name}`);
  const u = new URL(ADMIN); u.pathname = `/${name}`;
  const c = new Client({ connectionString: u.toString() }); await c.connect();
  try {
    const dir = path.join(ROOT, "postgres");
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    for (const f of files) await c.query(fs.readFileSync(path.join(dir, f), "utf8"));
    const s: Schema = { cols: {}, fks: [], indexes: [], checks: [] };
    const cols = (await c.query(`SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema='public'`)).rows;
    const pks = (await c.query(`SELECT tc.table_name, kcu.column_name FROM information_schema.table_constraints tc JOIN information_schema.key_column_usage kcu
      ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema WHERE tc.constraint_type='PRIMARY KEY' AND tc.table_schema='public'`)).rows;
    const pkset = new Set(pks.map((r) => `${r.table_name}.${r.column_name}`));
    for (const r of cols) {
      (s.cols[r.table_name] ??= {})[r.column_name] = {
        type: normType(r.data_type), notnull: r.is_nullable === "NO", pk: pkset.has(`${r.table_name}.${r.column_name}`), def: normDef(r.column_default),
      };
    }
    const fks = (await c.query(`SELECT conrelid::regclass::text AS t, a.attname AS col, confrelid::regclass::text AS rt, af.attname AS rcol, confdeltype AS del
      FROM pg_constraint k JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = k.conkey[1] JOIN pg_attribute af ON af.attrelid = k.confrelid AND af.attnum = k.confkey[1] WHERE k.contype='f'`)).rows;
    const del: Record<string, string> = { a: "no action", r: "restrict", c: "cascade", n: "set null", d: "set default" };
    for (const f of fks) s.fks.push(`${f.t}.${f.col} -> ${f.rt}.${f.rcol} on delete ${del[f.del]}`);
    const idx = (await c.query(`SELECT t.relname AS tbl, i.relname AS idx, ix.indisunique AS uniq, ix.indisprimary AS prim,
      (SELECT array_agg(a.attname::text ORDER BY k.ord) FROM unnest(ix.indkey) WITH ORDINALITY AS k(attnum, ord) JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = k.attnum) AS cols
      FROM pg_index ix JOIN pg_class t ON t.oid = ix.indrelid JOIN pg_class i ON i.oid = ix.indexrelid JOIN pg_namespace n ON n.oid = t.relnamespace WHERE n.nspname='public'`)).rows;
    for (const i of idx) if (!i.prim) s.indexes.push(`${i.tbl}(${i.cols.join(",")})${i.uniq ? " unique" : ""}`);
    const chk = (await c.query(`SELECT conrelid::regclass::text AS t, pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE contype='c'`)).rows;
    for (const r of chk) if (r.t !== "-") s.checks.push(...checkLists(r.t, r.d));
    return { s, files };
  } finally {
    await c.end();
    await a.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); await a.end();
  }
}

/** schema_migrations is created by the runner (db.ts), not by a migration file, so it is not part of the comparison. */
async function main() {
  const [{ s: a, files: fa }, { s: b, files: fb }] = await Promise.all([sqliteSchema(), pgSchema()]);
  const errs: string[] = [];
  if (fa.join() !== fb.join()) errs.push(`migration file names differ: sqlite [${fa}] vs postgres [${fb}]`);
  const tables = new Set([...Object.keys(a.cols), ...Object.keys(b.cols)]);
  let ncols = 0;
  for (const t of tables) {
    if (!a.cols[t]) { errs.push(`table ${t} only in postgres`); continue; }
    if (!b.cols[t]) { errs.push(`table ${t} only in sqlite`); continue; }
    for (const col of new Set([...Object.keys(a.cols[t]), ...Object.keys(b.cols[t])])) {
      const x = a.cols[t][col], y = b.cols[t][col]; ncols++;
      if (!x || !y) { errs.push(`${t}.${col} only in ${x ? "sqlite" : "postgres"}`); continue; }
      for (const k of ["type", "notnull", "pk", "def"] as const) if (x[k] !== y[k]) errs.push(`${t}.${col} ${k}: sqlite=${x[k]} postgres=${y[k]}`);
    }
  }
  const setDiff = (what: string, x: string[], y: string[]) => {
    const sx = new Set(x), sy = new Set(y);
    for (const v of sx) if (!sy.has(v)) errs.push(`${what} only in sqlite: ${v}`);
    for (const v of sy) if (!sx.has(v)) errs.push(`${what} only in postgres: ${v}`);
  };
  setDiff("foreign key", a.fks, b.fks); setDiff("index", a.indexes, b.indexes); setDiff("check", a.checks, b.checks);
  if (errs.length) { console.error("SCHEMA PARITY FAILED:\n - " + errs.join("\n - ")); process.exit(1); }
  console.log(`schema parity ok: ${fa.length} migrations, ${tables.size} tables, ${ncols} columns, ${a.fks.length} foreign keys, ${a.indexes.length} indexes, ${a.checks.length} CHECK lists identical in SQLite and PostgreSQL`);
  // A parity check that cannot see anything would pass vacuously; make sure the introspection actually found things.
  if (tables.size < 7 || a.checks.length < 8 || a.indexes.length < 2) { console.error("parity check looks vacuous (introspection found too little)"); process.exit(1); }
}
main().catch((e) => { console.error(e); process.exit(1); });
