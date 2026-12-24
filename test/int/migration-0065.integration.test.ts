import { readFileSync } from "node:fs";
import { afterAll, expect, it } from "vitest";
import { describeDb, makeScope, runSql } from "./fixtures";

// drizzle/0065_supplier_short_names.sql: "Solo nomi" is accepted, unknown
// values still are not, and it applies twice.
describeDb("migration 0065 (first names only for a supplier)", () => {
  const scope = makeScope("m0065");
  const { sql } = scope;
  const id = scope.id("supplier");
  const apply = async () => {
    const body = readFileSync("drizzle/0065_supplier_short_names.sql", "utf8").replace(/^--.*$/gm, "");
    for (const statement of body.split(";")) if (statement.trim()) await runSql(statement.trim());
  };

  afterAll(async () => {
    await sql`DELETE FROM suppliers WHERE supplier_id = ${id}`;
  });

  it("adds the choice and is safe to repeat", async () => {
    await apply();
    await sql`INSERT INTO suppliers (supplier_id, name, active, created_at, order_sheet) VALUES (${id}, 'Prova 0065', true, now(), 'names')`;
    await apply();
    expect(await sql`SELECT order_sheet FROM suppliers WHERE supplier_id = ${id}`).toEqual([{ order_sheet: "names" }]);
    await expect(sql`UPDATE suppliers SET order_sheet = 'x' WHERE supplier_id = ${id}`).rejects.toThrow(/suppliers_order_sheet_check/);
  });
});
