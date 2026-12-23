import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import { setOpenCycleFee } from "@/lib/cycle-close-store";
import { getDb } from "@/lib/db/client";
import { saveCustomProductOrder } from "@/lib/db/cycle-product-order";
import { describeDb, makeScope, runSql } from "./fixtures";

// drizzle/0062_draft_cycles.sql on a real database: a draft keeps its terms
// editable (fee, product order), the fee stays frozen once closed, and the
// rollback file leaves no draft that a member could be shown.
describeDb("migration 0062 (draft cycles)", () => {
  const scope = makeScope("m0062");
  const { sql } = scope;
  const run = async (file: string) => {
    for (const statement of readFileSync(file, "utf8").split("--> statement-breakpoint")) await runSql(statement.trim());
  };
  const apply = () => run("drizzle/0062_draft_cycles.sql");
  const draft = async (name: string) => {
    const cycle = await scope.createCycle(name, {
      products: [
        { name: "Zucca", unitPrice: 2 },
        { name: "Arance", unitPrice: 3 },
      ],
      fee: { type: "percent", value: 5 },
    });
    await sql`UPDATE order_cycles SET status = 'draft', order_open_at = NULL WHERE cycle_id = ${cycle.cycleId}`;
    return cycle;
  };

  beforeAll(async () => {
    await scope.createMember();
    // Another file may have re-run 0026 or 0048, which froze a draft's fee.
    await apply();
  });
  afterAll(() => scope.cleanup());

  it("applies again, and lets a draft change its fee and its product order", async () => {
    await apply();
    const { cycleId, productIds } = await draft("terms");
    expect(await setOpenCycleFee(getDb(), cycleId, { type: "fixed", value: 1.5 })).toBe(true);
    expect(await saveCustomProductOrder(getDb(), cycleId, [...productIds].reverse())).toBe("saved");
    const [c] = await sql`SELECT handling_fee_value::text AS v, product_order FROM order_cycles WHERE cycle_id = ${cycleId}`;
    expect(c).toEqual({ v: "1.50", product_order: "custom" });
  });

  it("still freezes the fee once the cycle is closed", async () => {
    const { cycleId } = await draft("frozen");
    await sql`UPDATE order_cycles SET status = 'closed', closed_at = now() WHERE cycle_id = ${cycleId}`;
    await expect(sql`UPDATE order_cycles SET handling_fee_value = 7 WHERE cycle_id = ${cycleId}`).rejects.toThrow(
      /cannot change once the cycle is closed/,
    );
  });

  it("has a rollback that cancels the drafts left and freezes their fee again", async () => {
    const { cycleId } = await draft("rollback");
    await run("drizzle/0062_draft_cycles_down.sql");
    expect(await sql`SELECT status FROM order_cycles WHERE cycle_id = ${cycleId}`).toEqual([{ status: "cancelled" }]);
    const again = await draft("rollback_frozen");
    await expect(sql`UPDATE order_cycles SET handling_fee_value = 7 WHERE cycle_id = ${again.cycleId}`).rejects.toThrow();
    await apply();
    await sql`UPDATE order_cycles SET handling_fee_value = 7 WHERE cycle_id = ${again.cycleId}`;
  });
});
