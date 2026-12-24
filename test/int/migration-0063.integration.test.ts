import { readFileSync } from "node:fs";
import { afterAll, expect, it } from "vitest";
import { describeDb, makeScope, runSql } from "./fixtures";

// drizzle/0063_supplier_order_sheet.sql: the suppliers already there keep the
// sheet by member, unknown values are refused, and it applies twice.
describeDb("migration 0063 (what a supplier receives)", () => {
  const scope = makeScope("m0063");
  const { sql } = scope;
  const id = scope.id("supplier");
  const run = (file: string) => runSqlFile(file);
  const apply = () => run("drizzle/0063_supplier_order_sheet.sql");

  afterAll(async () => {
    await apply();
    // 0063 narrows the check that 0065 widened.
    await run("drizzle/0065_supplier_short_names.sql");
    await sql`DELETE FROM suppliers WHERE supplier_id = ${id}`;
  });

  it("gives every existing supplier the sheet by member, and is safe to repeat", async () => {
    await apply();
    await sql`INSERT INTO suppliers (supplier_id, name, active, created_at) VALUES (${id}, 'Prova 0063', true, now())`;
    await apply();
    expect(await sql`SELECT order_sheet FROM suppliers WHERE supplier_id = ${id}`).toEqual([{ order_sheet: "members" }]);
    await expect(sql`UPDATE suppliers SET order_sheet = 'x' WHERE supplier_id = ${id}`).rejects.toThrow(/suppliers_order_sheet_check/);
  });
});

async function runSqlFile(file: string) {
  // One statement at a time: the HTTP driver takes no more.
  const body = readFileSync(file, "utf8").replace(/^--.*$/gm, "");
  for (const statement of body.split(";")) if (statement.trim()) await runSql(statement.trim());
}
