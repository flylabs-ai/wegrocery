import { afterAll, expect, it } from "vitest";
import { prepareNotificationBatch } from "@/lib/notifications/dispatch";
import { getDb } from "@/lib/db/client";
import { describeDb, makeScope } from "@/test/int/fixtures";
import { planDelivery, planDeliveryUndo, type DeliveryPlan, type DeliveryState } from "./delivery";
import { commitDelivery, deliveryWasApplied, readDeliveryState } from "./delivery-store";

function planned(result: ReturnType<typeof planDelivery>): DeliveryPlan {
  if ("error" in result) throw new Error(result.error);
  return result;
}

describeDb("delivery store", () => {
  const scope = makeScope("delivery");
  afterAll(() => scope.cleanup());

  it("applies and undoes missing and partial quantities once, preserving prior actuals and shipping", async () => {
    await scope.createMember();
    const otherMember = await scope.createExtraMember("other");
    const { cycleId, productIds } = await scope.createCycle("apples", { products: [{ name: "Apples", unitPrice: 5 }] });
    const item = scope.id("line");
    const otherItem = scope.id("other_line");
    await scope.sql`INSERT INTO orders (order_line_id, cycle_id, member_id, product_id, quantity,
      unit_price_snapshot, line_total, actual_quantity, actual_line_total, updated_at) VALUES
      (${item}, ${cycleId}, ${scope.memberId}, ${productIds[0]}, 2, 5, 10, null, null, now()),
      (${otherItem}, ${cycleId}, ${otherMember}, ${productIds[0]}, 2, 5, 10, 1.50, 7.50, now())`;
    await scope.addLedger("first_charge", scope.memberId, "order_charge", -10, cycleId);
    await scope.addLedger("other_charge", otherMember, "order_charge", -10, cycleId);
    await scope.addLedger("first_shipping", scope.memberId, "shipping_charge", -3, cycleId);
    await scope.addLedger("other_prior_actual", otherMember, "correction", 2.5, cycleId);
    await scope.sql`UPDATE order_cycles SET status = 'closed', delivery_verified_at = now() WHERE cycle_id = ${cycleId}`;
    const db = getDb();
    const read = async (): Promise<DeliveryState> => {
      const state = await readDeliveryState(db, cycleId);
      if (!state) throw new Error("Test cycle missing");
      return state;
    };
    const args = [
      { orderLineId: item, actualQuantity: 0, actualTotalCents: 0 },
      { orderLineId: otherItem, actualQuantity: 1, actualTotalCents: 500 },
    ];
    const initial = await read();
    const initialPlan = planned(planDelivery(initial, args));
    await scope.sql`UPDATE orders SET updated_at = clock_timestamp() WHERE order_line_id = ${otherItem}`;
    expect(await commitDelivery(db, initial, initialPlan, scope.id("stale"), "int-test")).toBe(false);
    expect(await deliveryWasApplied(db, cycleId, scope.id("stale"))).toBe(false);
    let rows = await scope.sql`SELECT actual_quantity FROM orders WHERE order_line_id = ${item}`;
    expect(rows[0].actual_quantity).toBeNull();

    const state = await read();
    const plan = planned(planDelivery(state, args));
    expect(plan.preview).toMatchObject({ creditCents: 1250, affectedOrders: 2, affectedLines: 2 });
    expect(plan.preview.members).toContainEqual(expect.objectContaining({
      memberId: scope.memberId, previousTotalCents: 1300, nextTotalCents: 300, deltaCents: 1000,
    }));
    const notices = await prepareNotificationBatch(db, plan.preview.members.map((member) => ({
      memberId: member.memberId,
      title: "Delivery adjusted",
      body: String(member.deltaCents),
      href: `/storico?cycleId=${cycleId}`,
    })), "order_adjusted", new Date());
    await expect(commitDelivery(db, state, plan, scope.id("invalid_notice"), "int-test", [
      notices.appRows[0], notices.appRows[0],
    ])).rejects.toThrow(/duplicate key/i);
    expect(await deliveryWasApplied(db, cycleId, scope.id("invalid_notice"))).toBe(false);
    expect(await read()).toEqual(state);

    const committed = await Promise.all([
      commitDelivery(db, state, plan, scope.id("adjustment"), "int-test", notices.appRows),
      commitDelivery(db, state, plan, scope.id("competing"), "int-test", notices.appRows),
    ]);
    expect(committed.filter(Boolean)).toHaveLength(1);
    expect(await deliveryWasApplied(db, cycleId, scope.id("adjustment"))).toBe(committed[0]);
    expect(await deliveryWasApplied(db, cycleId, scope.id("competing"))).toBe(committed[1]);
    rows = await scope.sql`SELECT member_id, count(*) rows FROM notifications WHERE cycle_id = ${cycleId}
      GROUP BY member_id`;
    expect(rows).toEqual(expect.arrayContaining([
      { member_id: scope.memberId, rows: "1" }, { member_id: otherMember, rows: "1" },
    ]));
    expect(rows).toHaveLength(2);
    rows = await scope.sql`SELECT delivery_verified_at FROM order_cycles WHERE cycle_id = ${cycleId}`;
    expect(rows[0].delivery_verified_at).toBeNull();
    const after = await read();
    const lastAdjustmentId = after.latestAdjustment?.id ?? "missing adjustment";
    const undo = planned(planDeliveryUndo(after, lastAdjustmentId));
    expect(undo.preview.chargeCents).toBe(1250);
    expect(await commitDelivery(db, after, undo, scope.id("undo"), "int-test")).toBe(true);
    const restored = await read();
    expect(restored.lines.find((line) => line.orderLineId === item)).toMatchObject({
      actualQuantity: null, actualTotalCents: null,
    });
    expect(restored.lines.find((line) => line.orderLineId === otherItem)).toMatchObject({
      actualQuantity: 1.5, actualTotalCents: 750,
    });
    rows = await scope.sql`SELECT member_id, sum(amount) total, count(*) rows FROM ledger_entries
      WHERE cycle_id = ${cycleId} GROUP BY member_id`;
    expect(rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ member_id: scope.memberId, total: "-13.00", rows: "4" }),
      expect.objectContaining({ member_id: otherMember, total: "-7.50", rows: "4" }),
    ]));
  });
});
