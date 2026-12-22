// Shared by the test scripts. CR_TEST_DB=sqlite (default) | postgres.
// Postgres: CR_TEST_PG_URL is an admin connection (default postgres://cr:crtest@127.0.0.1:5432/postgres). Each run creates and drops its own database.
import fs from "fs";
import path from "path";
import crypto from "crypto";

export const TEST_DB = (process.env.CR_TEST_DB || "sqlite") as "sqlite" | "postgres";

export async function setupTestDb(tmp: string): Promise<{ kind: "sqlite" | "postgres"; url: string; cleanup: () => Promise<void> }> {
  if (TEST_DB === "sqlite") {
    const url = `file:${path.join(tmp, "t.db")}`;
    process.env.DATABASE_URL = url;
    return { kind: "sqlite", url, cleanup: async () => { fs.rmSync(tmp, { recursive: true, force: true }); } };
  }
  const admin = process.env.CR_TEST_PG_URL || "postgres://cr:crtest@127.0.0.1:5432/postgres";
  const name = `cr_test_${crypto.randomBytes(4).toString("hex")}`;
  const { Client } = await import("pg");
  const c = new Client({ connectionString: admin }); await c.connect();
  await c.query(`CREATE DATABASE ${name}`); await c.end();
  const u = new URL(admin); u.pathname = `/${name}`;
  process.env.DATABASE_URL = u.toString();
  return { kind: "postgres", url: u.toString(), cleanup: async () => {
    await (await import("../src/lib/db")).closeDb(); // close our pool first so DROP DATABASE does not kill live connections
    const d = new Client({ connectionString: admin }); await d.connect();
    await d.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); await d.end();
    fs.rmSync(tmp, { recursive: true, force: true });
  } };
}
