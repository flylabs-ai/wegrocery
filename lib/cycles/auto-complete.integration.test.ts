import { afterAll, beforeAll, expect, it } from "vitest";
import { getDb } from "@/lib/db/client";
import { describeDb, makeScope } from "@/test/int/fixtures";
import { AUTO_COMPLETE_ACTOR, completeReadyCycles } from "./auto-complete";

// Every case starts from a card cycle with nothing left to do and takes one
// condition away.
describeDb("automatic completion of a card cycle", () => {
  const scope = makeScope("autocomplete");
  const { sql } = scope;

  async function readyCycle(name: string, mode: "per_order" | "wallet" = "per_order") {
    const { cycleId, productIds } = await scope.createCycle(name, { paymentMode: mode, products: [{ name: "Riso", unitPrice: 5 }] });
    await sql`INSERT INTO orders (order_line_id, cycle_id, member_id, product_id, quantity, unit_price_snapshot, line_total, updated_at)
      VALUES (${`${cycleId}_line`}, ${cycleId}, ${scope.memberId}, ${productIds[0]}, 1, 5, 5, now())`;
    await sql`INSERT INTO cycle_pickups (cycle_id, member_id, picked_up_at, recorded_by) VALUES (${cycleId}, ${scope.memberId}, now() - interval '8 days', 'int-test')`;
    await sql`UPDATE order_cycles SET status = 'closed', closed_at = now() - interval '10 days', settled_at = now() - interval '8 days',
      pickup_date = now() - interval '8 days' WHERE cycle_id = ${cycleId}`;
    return cycleId;
  }
  const run = async () => completeReadyCycles(getDb(), new Date());

  beforeAll(() => scope.createMember());
  afterAll(() => scope.cleanup());

  it("completes a settled, fully collected cycle once, with an audit row and no money", async () => {
    const id = await readyCycle("ok");
    expect(await run()).toContain(id);
    const [row] = await sql`SELECT completed_at IS NOT NULL AS done, delivery_verified_at IS NOT NULL AS checked FROM order_cycles WHERE cycle_id = ${id}`;
    expect(row).toEqual({ done: true, checked: true });
    expect(await sql`SELECT user_email, action FROM audit_log WHERE entity_id = ${id}`).toEqual([
      { user_email: AUTO_COMPLETE_ACTOR, action: "cycle_auto_completed" },
    ]);
    expect(await sql`SELECT 1 FROM ledger_entries WHERE cycle_id = ${id}`).toHaveLength(0);
    expect(await run()).not.toContain(id);
  });

  it("leaves alone a cycle with anything left to do or decide", async () => {
    const early = await readyCycle("early");
    await sql`UPDATE order_cycles SET pickup_2_date = now() - interval '6 days' WHERE cycle_id = ${early}`;
    const late = await readyCycle("late_mark");
    await sql`UPDATE cycle_pickups SET picked_up_at = now() - interval '2 days' WHERE cycle_id = ${late}`;
    const missing = await readyCycle("missing");
    await sql`DELETE FROM cycle_pickups WHERE cycle_id = ${missing}`;
    const unsettled = await readyCycle("unsettled");
    await sql`UPDATE order_cycles SET settled_at = NULL WHERE cycle_id = ${unsettled}`;
    const wallet = await readyCycle("wallet", "wallet");
    const reopened = await readyCycle("reopened");
    await sql`INSERT INTO audit_log (audit_id, user_email, action, entity_type, entity_id, payload_json, created_at)
      VALUES (${`${reopened}_aud`}, 'int-test', 'cycle_delivery_reopen', 'cycle', ${reopened}, '{}', now())`;
    // Paid 5.00 with nothing charged: money to give back.
    const owed = await readyCycle("owed");
    await scope.createPaidOrderPayment("owed", owed, 500);
    const waiting = await readyCycle("waiting");
    const { paymentId } = await scope.createPaidOrderPayment("waiting", waiting, 500);
    await scope.createRequestedRefund(`settle_${paymentId}_1`, paymentId, waiting, 500, "settlement");
    const canceled = await readyCycle("canceled");
    const pay = await scope.createPaidOrderPayment("canceled", canceled, 500);
    await scope.addLedger("canceled_oc", scope.memberId, "order_charge", -5, canceled);
    await scope.createRequestedRefund(`late_${pay.paymentId}`, pay.paymentId, canceled, 500, "late_payment");
    await sql`UPDATE refunds SET status = 'canceled' WHERE payment_id = ${pay.paymentId}`;

    const done = await run();
    for (const id of [early, late, missing, unsettled, wallet, reopened, owed, waiting, canceled]) expect(done).not.toContain(id);
  });
});
