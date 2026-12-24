import ExcelJS from "exceljs";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildSupplierDistinta } from "@/lib/csv/distinta-builder";
import { getDb } from "@/lib/db/client";
import { INVARIANT_CHECKS } from "@/lib/invariants";
import { previewSettlement, settleCycle } from "@/lib/payments/settlement-store";
import { describeDb, makeScope } from "@/test/int/fixtures";
import { adminApplyDistintaImport, adminEditClosedOrder, adminUpdateOrderLineActuals } from "./admin";
import {
  applyCycleDelivery,
  applyCycleWeighings,
  getCycleWeighings,
  previewCycleDelivery,
  previewCycleDeliveryUndo,
  previewCycleWeighings,
  undoCycleDelivery,
} from "./delivery";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({
  requireAdmin: async () => ({ access: "admin", email: "int-test@example.invalid" }),
  requireOrderManager: async () => ({ access: "admin", email: "int-test@example.invalid" }),
}));
vi.mock("@/lib/email/resend", () => ({ sendMail: async () => ({}), sendMailBatch: async () => ({ ok: true }) }));
vi.mock("@/lib/push/notification-queue", () => ({ pushNotices: vi.fn() }));

// "Pesate": a pumpkin at 12,00 for about 1,5 kg, 8,00 €/kg.
describeDb("weighing a closed cycle", () => {
  const scope = makeScope("weigh");
  const { sql } = scope;
  let anna: string;
  let bruno: string;

  beforeAll(async () => {
    await scope.createMember();
    anna = await scope.createExtraMember("anna");
    bruno = await scope.createExtraMember("bruno");
  });
  afterAll(() => scope.cleanup());

  /** Anna ordered two pumpkins (24,00), Bruno one (12,00). */
  async function closed(name: string, opts: { mode?: "wallet" | "per_order" } = {}) {
    const mode = opts.mode ?? "wallet";
    const { cycleId, productIds } = await scope.createCycle(name, {
      paymentMode: mode, products: [{ name: "Pumpkin", unitPrice: 12 }, { name: "Bread", unitPrice: 5 }],
    });
    await sql`UPDATE products SET expected_weight_kg = 1.5, price_per_kg = 8 WHERE product_id = ${productIds[0]}`;
    const [a, b, bread] = ["a", "b", "bread"].map((l) => scope.id(`${name}_${l}`));
    await sql`INSERT INTO orders (order_line_id, cycle_id, member_id, product_id, quantity, unit_price_snapshot, line_total, updated_at)
      VALUES (${a}, ${cycleId}, ${anna}, ${productIds[0]}, 2, 12, 24, now()),
        (${b}, ${cycleId}, ${bruno}, ${productIds[0]}, 1, 12, 12, now()),
        (${bread}, ${cycleId}, ${bruno}, ${productIds[1]}, 1, 5, 5, now())`;
    if (mode === "per_order") {
      await scope.createPaidOrderPayment(`${name}_a`, cycleId, 2400, anna);
      await scope.createPaidOrderPayment(`${name}_b`, cycleId, 1700, bruno);
    }
    await scope.addLedger(`${name}_oa`, anna, "order_charge", -24, cycleId);
    await scope.addLedger(`${name}_ob`, bruno, "order_charge", -17, cycleId);
    await sql`UPDATE order_cycles SET status = 'closed', closed_at = now() WHERE cycle_id = ${cycleId}`;

    const loaded = async () => {
      const r = await getCycleWeighings(cycleId);
      if (!r.ok) throw new Error(r.error);
      return r;
    };
    const review = async (weights: { orderLineId: string; kg: number | null }[]) => {
      const r = await previewCycleWeighings(cycleId, weights, (await loaded()).loadedSnapshot);
      if (!r.ok) throw new Error(r.error);
      return r.preview;
    };
    const weigh = async (weights: { orderLineId: string; kg: number | null }[]) => {
      const { snapshot } = await review(weights);
      return applyCycleWeighings(cycleId, weights, snapshot);
    };
    const undo = async () => {
      const id = (await loaded()).latestAdjustmentId;
      if (!id) throw new Error("nothing to undo");
      const r = await previewCycleDeliveryUndo(cycleId, id);
      if (!r.ok) throw new Error(r.error);
      return undoCycleDelivery(cycleId, id, r.preview.snapshot);
    };
    const line = async (id: string) =>
      (await sql`SELECT weighed_kg::float8 AS kg, actual_quantity::float8 AS qty, actual_line_total::float8 AS cost FROM orders WHERE order_line_id = ${id}`)[0];
    // What each member is charged, and the two nightly checks on this cycle.
    const charged = async () => {
      for (const check of INVARIANT_CHECKS.filter((c) => ["closed_cycle_amount", "weighed_line_cost"].includes(c.name))) {
        const { rows } = await getDb().execute<{ id: string }>(check.query);
        expect(rows.filter((r) => r.id.startsWith(scope.prefix))).toEqual([]);
      }
      const rows = await sql`SELECT coalesce(order_source, member_id) AS id, sum(amount)::float8 AS total FROM ledger_entries
        WHERE cycle_id = ${cycleId} AND type IN ('order_charge', 'correction') GROUP BY 1`;
      const of = (id: string) => rows.find((r) => r.id === id)?.total ?? 0;
      return [of(anna), of(bruno)];
    };
    return { cycleId, productIds, a, b, bread, loaded, review, weigh, undo, line, charged };
  }

  it("charges the real weight above and below, zero included, and undoes it to the cent", async () => {
    const c = await closed("base");
    expect((await c.loaded()).products).toMatchObject([
      { name: "Pumpkin", expectedKg: 1.5, lines: [{ orderedQuantity: 2, currentTotalCents: 2400 }, { orderedQuantity: 1 }] },
    ]);
    const weights = [{ orderLineId: c.a, kg: 3.47 }, { orderLineId: c.b, kg: 1.21 }];
    expect(await c.review(weights)).toMatchObject({ creditCents: 232, chargeCents: 376, affectedOrders: 2 });
    expect(await c.weigh(weights)).toMatchObject({ ok: true });
    expect(await c.line(c.a)).toEqual({ kg: 3.47, qty: 2, cost: 27.76 });
    expect(await c.charged()).toEqual([-27.76, -14.68]);

    // A second weighing starts from the first; the undo goes back one step.
    await c.weigh([{ orderLineId: c.b, kg: 0 }]);
    expect(await c.line(c.b)).toEqual({ kg: 0, qty: 0, cost: 0 });
    expect(await c.charged()).toEqual([-27.76, -5]);
    expect(await c.undo()).toMatchObject({ ok: true });
    expect(await c.line(c.b)).toEqual({ kg: 1.21, qty: 1, cost: 9.68 });
    expect(await c.charged()).toEqual([-27.76, -14.68]);

    // An emptied field is as ordered again.
    await c.weigh([{ orderLineId: c.a, kg: null }, { orderLineId: c.b, kg: null }]);
    expect(await c.line(c.a)).toEqual({ kg: null, qty: null, cost: null });
    expect(await c.charged()).toEqual([-24, -17]);
  });

  it("tells once only who pays a different amount", async () => {
    const c = await closed("notice");
    await c.weigh([{ orderLineId: c.a, kg: 3 }, { orderLineId: c.b, kg: 1.6 }]);
    expect(await c.line(c.a)).toEqual({ kg: 3, qty: 2, cost: 24 });
    const notices = await sql`SELECT member_id FROM notifications WHERE cycle_id = ${c.cycleId}`;
    expect(notices).toEqual([{ member_id: bruno }]);
  });

  it("writes once when two people confirm together, and refuses weights read before a change", async () => {
    const c = await closed("race");
    const before = await c.loaded();
    const weights = [{ orderLineId: c.a, kg: 3.2 }];
    const other = [{ orderLineId: c.a, kg: 3.3 }];
    const [first, second] = [await c.review(weights), await c.review(other)];
    const done = await Promise.all([
      applyCycleWeighings(c.cycleId, weights, first.snapshot),
      applyCycleWeighings(c.cycleId, other, second.snapshot),
    ]);
    expect(done.filter((r) => r.ok)).toHaveLength(1);
    expect(done.find((r) => !r.ok)).toEqual({ ok: false, error: "stale" });
    // The same confirm sent again is the same write.
    const [sent, snapshot] = done[0].ok ? [weights, first.snapshot] : [other, second.snapshot];
    expect(await applyCycleWeighings(c.cycleId, sent, snapshot)).toMatchObject({ ok: true });
    expect((await sql`SELECT count(*)::int AS n FROM ledger_entries WHERE cycle_id = ${c.cycleId} AND type = 'correction'`)[0].n).toBe(1);
    expect(await previewCycleWeighings(c.cycleId, weights, before.loadedSnapshot)).toEqual({ ok: false, error: "stale" });
    await c.charged();
  });

  it("refuses products not paid by weight and weights that are not", async () => {
    const c = await closed("refuse");
    const { loadedSnapshot } = await c.loaded();
    for (const weights of [
      [{ orderLineId: c.bread, kg: 1 }],
      [{ orderLineId: c.a, kg: -1 }],
      [{ orderLineId: c.a, kg: NaN }],
      [{ orderLineId: c.a, kg: 1.2345 }],
      [{ orderLineId: c.a, kg: 10_000 }],
      [{ orderLineId: c.a, kg: 1 }, { orderLineId: c.a, kg: 2 }],
      [],
    ]) {
      expect(await previewCycleWeighings(c.cycleId, weights, loadedSnapshot)).toEqual({ ok: false, error: "invalid" });
    }
    await sql`UPDATE order_cycles SET completed_at = now(), delivery_verified_at = now() WHERE cycle_id = ${c.cycleId}`;
    expect((await c.loaded()).editable).toBe(false);
  });

  it("uses the price the member agreed to, not the product's price of today", async () => {
    const c = await closed("price");
    await sql`UPDATE products SET unit_price = 15, price_per_kg = 10 WHERE product_id = ${c.productIds[0]}`;
    await c.weigh([{ orderLineId: c.b, kg: 2 }]);
    expect(await c.line(c.b)).toMatchObject({ cost: 16 });
    expect(await c.charged()).toEqual([-24, -21]);
  });

  it("never leaves a weight next to a cost written by another correction", async () => {
    const c = await closed("other");
    const all = [{ orderLineId: c.a, kg: 3.47 }, { orderLineId: c.b, kg: 1.21 }];
    await c.weigh(all);
    expect(await adminUpdateOrderLineActuals({ orderLineId: c.a, actualQuantity: "2", actualLineTotal: "20" })).toMatchObject({ ok: true });
    expect(await c.line(c.a)).toEqual({ kg: null, qty: 2, cost: 20 });
    expect((await c.loaded()).latestAdjustmentId).toBeNull();
    expect(await c.charged()).toEqual([-20, -14.68]);

    await c.weigh(all.slice(0, 1));
    const change = [{ orderLineId: c.a, actualQuantity: 1, actualTotalCents: 1200 }];
    const preview = await previewCycleDelivery(c.cycleId, change);
    if (!preview.ok) throw new Error(preview.error);
    await applyCycleDelivery(c.cycleId, change, preview.preview.snapshot);
    expect(await c.line(c.a)).toEqual({ kg: null, qty: 1, cost: 12 });
    // Undoing that one brings the weight back with its cost.
    await c.undo();
    expect(await c.line(c.a)).toEqual({ kg: 3.47, qty: 2, cost: 27.76 });

    await adminEditClosedOrder({ cycleId: c.cycleId, memberId: anna,
      baseline: [{ productId: c.productIds[0], quantity: 2 }], lines: [{ productId: c.productIds[0], quantity: 1 }] });
    expect(await c.line(c.a)).toEqual({ kg: null, qty: null, cost: null });
    expect(await c.charged()).toEqual([-12, -14.68]);
  });

  it("clears the weight when the supplier's sheet gives another cost", async () => {
    const c = await closed("sheet");
    await c.weigh([{ orderLineId: c.b, kg: 1.21 }]);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load((await buildSupplierDistinta(c.cycleId)).content as never);
    let row = 0, column = 0;
    book.getWorksheet("_meta")!.eachRow((r) => {
      if (r.getCell(4).value === c.productIds[0]) row = Number(r.getCell(2).value);
      if (r.getCell(4).value === bruno) column = Number(r.getCell(3).value);
    });
    book.worksheets[0].getCell(row, column).value = 11;
    const fileBase64 = Buffer.from(await book.xlsx.writeBuffer()).toString("base64");
    await adminApplyDistintaImport({ cycleId: c.cycleId, fileBase64, fileName: "order.xlsx" });
    expect(await c.line(c.b)).toMatchObject({ kg: null, cost: 11 });
    expect(await c.charged()).toEqual([-24, -16]);
  });

  it("charges the family account and remembers who ordered", async () => {
    const c = await closed("family");
    const holder = await scope.createExtraMember("holder");
    await sql`UPDATE members SET household_of = ${holder} WHERE member_id = ${bruno}`;
    try {
      await c.weigh([{ orderLineId: c.b, kg: 1.21 }]);
      const [row] = await sql`SELECT l.member_id, l.order_source, l.amount::float8 AS amount, p.account_id FROM ledger_entries l
        LEFT JOIN cycle_positions p ON p.cycle_id = l.cycle_id AND p.payer_id = l.order_source
        WHERE l.cycle_id = ${c.cycleId} AND l.type = 'correction'`;
      expect(row).toMatchObject({ order_source: bruno, amount: 2.32, member_id: row.account_id });
      expect(await c.charged()).toEqual([-24, -14.68]);
      await c.undo();
      expect(await c.charged()).toEqual([-24, -17]);
    } finally {
      await sql`UPDATE members SET household_of = NULL WHERE member_id = ${bruno}`;
    }
  });

  it("works on a card cycle until the accounts are settled, and the settlement refunds the difference", async () => {
    const c = await closed("card", { mode: "per_order" });
    expect(await c.weigh([{ orderLineId: c.a, kg: 3.47 }, { orderLineId: c.b, kg: 1.21 }])).toMatchObject({ ok: true });
    const [notice] = await sql`SELECT body FROM notifications WHERE cycle_id = ${c.cycleId} AND member_id = ${bruno}`;
    expect(notice.body).not.toMatch(/balance|saldo/i);
    const plans = Object.fromEntries((await previewSettlement(getDb(), c.cycleId)).members.map((m) => [m.memberId, m.netCents]));
    expect(plans).toEqual({ [anna]: -376, [bruno]: 232 });
    await settleCycle(getDb(), c.cycleId, { by: "int-test", stripe: null });
    const after = await c.loaded();
    expect(after).toMatchObject({ editable: false, latestAdjustmentId: null });
    expect(await previewCycleWeighings(c.cycleId, [{ orderLineId: c.a, kg: 3 }], after.loadedSnapshot)).toEqual({ ok: false, error: "unavailable" });
  });
});
