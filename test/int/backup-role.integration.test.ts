import { randomBytes } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { afterAll, beforeAll, expect, it } from "vitest";
import { appRoleRevokeStatements, appRoleStatements, backupRoleStatements } from "@/scripts/db-role-lib.mjs";
import { describeDb, rawClient } from "./fixtures";

// The nightly backup's role reads everything except the sign-in tables, and
// writes nothing even when the client switches the read-only default off.
describeDb("backup role (read only)", () => {
  const role = "int_backup_ro";
  const writer = "int_backup_writer";
  const password = randomBytes(24).toString("base64url");
  let db = "";
  let asBackup: ReturnType<typeof neon>;

  const refused = (statement: string) =>
    expect(
      asBackup.transaction([asBackup.query("SET TRANSACTION READ WRITE"), asBackup.query(statement)]),
      statement,
    ).rejects.toThrow(/permission denied|must be owner/);

  beforeAll(async () => {
    [{ db }] = (await rawClient()`SELECT current_database() AS db`) as { db: string }[];
    for (const statement of backupRoleStatements(role, password, db)) await rawClient().query(statement);
    const url = new URL(process.env.DATABASE_URL!);
    url.username = role;
    url.password = password;
    asBackup = neon(url.toString());
  });

  afterAll(async () => {
    await rawClient()`DROP TABLE IF EXISTS int_backup_later`;
    for (const statement of appRoleRevokeStatements(role, db)) await rawClient().query(statement);
  });

  it("reads every table except the sign-in ones", async () => {
    const rows = (await asBackup`
      SELECT c.relname AS name, has_table_privilege(c.oid, 'SELECT') AS readable
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')`) as { name: string; readable: boolean }[];
    const signIn = rows.filter((r) => r.name.startsWith("auth_"));
    expect(signIn.length).toBeGreaterThan(0);
    expect(signIn.filter((r) => r.readable)).toEqual([]);
    expect(rows.filter((r) => !r.name.startsWith("auth_") && !r.readable)).toEqual([]);
    for (const { name } of signIn) await expect(asBackup.query(`SELECT 1 FROM ${name}`)).rejects.toThrow(/permission denied/);
    await expect(asBackup`SELECT count(*) FROM ledger_entries`).resolves.toHaveLength(1);
    await expect(asBackup`SELECT count(*) FROM cycle_positions`).resolves.toHaveLength(1);
  });

  it("writes nothing, even with the read-only default switched off", async () => {
    await refused("INSERT INTO _migrations (name) VALUES ('int_probe')");
    await refused("UPDATE members SET full_name = full_name");
    await refused("DELETE FROM ledger_entries");
    await refused("CREATE TABLE int_backup_probe (id int)");
    await refused("DROP TABLE members");
  });

  it("reads a table created later", async () => {
    await rawClient()`CREATE TABLE int_backup_later (id int)`;
    await expect(asBackup`SELECT count(*) FROM int_backup_later`).resolves.toHaveLength(1);
  });

  it("is safe to run twice", async () => {
    for (const statement of backupRoleStatements(role, password, db)) await rawClient().query(statement);
    await expect(asBackup`SELECT 1 AS ok`).resolves.toEqual([{ ok: 1 }]);
  });

  it("refuses a role that can write, such as the app's", async () => {
    for (const statement of appRoleStatements(writer, password, db)) await rawClient().query(statement);
    try {
      await expect(rawClient().query(backupRoleStatements(writer, password, db)[0])).rejects.toThrow(/can write/);
    } finally {
      for (const statement of appRoleRevokeStatements(writer, db)) await rawClient().query(statement);
    }
  });
});
