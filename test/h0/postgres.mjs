import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import pg from "pg";
import { readMigrations } from "../../scripts/db-migrate-lib.mjs";
import { runMigrations } from "../../scripts/db-migrate.mjs";
import { appRoleStatements } from "../../scripts/db-role-lib.mjs";

export const dsn = "postgresql://app_rw:synthetic@db.h0.invalid/h0";

export async function database(t) {
  const bin = ["/opt/homebrew/opt/postgresql@17/bin", "/usr/local/opt/postgresql@17/bin",
    ...process.env.PATH.split(":")].find(p => existsSync(join(p, "initdb")));
  assert.ok(bin, "PostgreSQL binaries required on PATH");
  const dir = mkdtempSync("/tmp/wg-h0-");
  const data = join(dir, "pg");
  const run = (name, args) => execFileSync(join(bin, name), args, {
    env: { PATH: process.env.PATH, LC_ALL: "C", LANG: "C" }, stdio: "pipe",
  });
  let started = false;
  const config = { host: dir, database: "postgres", user: "postgres", port: 5432, ssl: false };
  const owner = new pg.Client(config);
  const pool = new pg.Pool({ ...config, user: "app_rw", max: 4 });
  t.after(async () => {
    await pool.end();
    if (started) run("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]);
    rmSync(dir, { recursive: true, force: true });
  });
  run("initdb", ["-D", data, "--auth=trust", "-U", "postgres", "-E", "UTF8", "--no-locale"]);
  run("pg_ctl", ["-D", data, "-l", join(dir,"log"), "-o", `-k ${dir} -c listen_addresses='' -c timezone=UTC -p 5432`, "-w", "start"]);
  started = true;
  await owner.connect();
  try {
    const files = readMigrations("drizzle");
    assert.equal((await runMigrations(owner, files)).applied.length, files.length);
    assert.equal((await runMigrations(owner, files)).skipped.length, files.length);
    for (const statement of appRoleStatements("app_rw", randomUUID(), "postgres")) await owner.query(statement);
    const ids = ["member", "active", "owner", "family", "manager", "admin"];
    for (const id of ids) await owner.query(
      `INSERT INTO members (member_id, full_name, email, role, active, orders_referent, household_of, created_at, updated_at)
       VALUES ($1, $2, $3, $4, TRUE, $5, $6, NOW(), NOW())`,
      [id, "Synthetic " + id, id + "@example.com", id === "admin" ? "admin" :
        ["active", "manager"].includes(id) ? "attivi" : "utenti", id === "manager", id === "family" ? "owner" : null]);
    assert.equal((await owner.query("SELECT * FROM members")).rowCount, ids.length);
  } finally { await owner.end(); }
  return async payload => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const results = [];
      for (const { query, params } of payload.queries ?? [payload]) {
        // Neon HTTP requests raw text in array mode, then decodes it in the driver.
        const { rows, fields, rowCount, command } = await client.query({
          text: query, values: params, rowMode: "array", types: { getTypeParser: () => value => value },
        });
        results.push({ rows, fields, rowCount, command });
      }
      await client.query("COMMIT");
      return payload.queries ? { results } : results[0];
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  };
}
