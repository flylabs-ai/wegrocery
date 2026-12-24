import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import { describeDb, makeScope, runSql } from "./fixtures";

// drizzle/0064_weighed_products.sql: nothing changes for what is already
// there, wrong weights are refused, a weight always has its cost, and it
// applies twice.
describeDb("migration 0064 (products paid by weight)", () => {
  const scope = makeScope("m0064");
  const { sql } = scope;
  const apply = async () => {
    for (const statement of readFileSync("drizzle/0064_weighed_products.sql", "utf8").split("--> statement-breakpoint")) {
      await runSql(statement);
    }
  };
  const line = scope.id("line");
  let product: string;

  beforeAll(async () => {
    await scope.createMember();
    const cycle = await scope.createCycle("veg", { products: [{ name: "Zucca", unitPrice: 12 }] });
    product = cycle.productIds[0];
    await sql`INSERT INTO orders (order_line_id, cycle_id, member_id, product_id, quantity, unit_price_snapshot, line_total, updated_at)
      VALUES (${line}, ${cycle.cycleId}, ${scope.memberId}, ${product}, 1, 12, 12, now())`;
  });
  afterAll(() => scope.cleanup());

  it("leaves products and orders as they are, twice", async () => {
    await apply();
    await apply();
    expect(await sql`SELECT expected_weight_kg FROM products WHERE product_id = ${product}`).toEqual([{ expected_weight_kg: null }]);
    expect(await sql`SELECT weighed_kg FROM orders WHERE order_line_id = ${line}`).toEqual([{ weighed_kg: null }]);
  });

  it("refuses a weight of zero or less for a piece", async () => {
    for (const kg of [0, -1, 1001]) {
      await expect(sql`UPDATE products SET expected_weight_kg = ${kg} WHERE product_id = ${product}`).rejects.toThrow(/expected_weight_check/);
    }
  });

  it("refuses kg without their cost", async () => {
    await expect(sql`UPDATE orders SET weighed_kg = 1.7 WHERE order_line_id = ${line}`).rejects.toThrow(/orders_weighed_kg_check/);
    await sql`UPDATE orders SET weighed_kg = 1.7, actual_quantity = 1, actual_line_total = 13.6 WHERE order_line_id = ${line}`;
    await expect(sql`UPDATE orders SET actual_line_total = NULL WHERE order_line_id = ${line}`).rejects.toThrow(/orders_weighed_kg_check/);
  });
});
