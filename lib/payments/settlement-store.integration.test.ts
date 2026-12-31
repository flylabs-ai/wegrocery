import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { getDb } from "@/lib/db/client";
import { describeDb, makeScope } from "@/test/int/fixtures";
import { closingCosts } from "./settlement-mail";
import { sendMailBatch } from "@/lib/email/resend";
import type { RefundApi } from "./refund-request";
import { getSettlementStatus, previewSettlement, settleCycle } from "./settlement-store";

vi.mock("@/lib/email/resend", () => ({
  sendMailBatch: vi.fn(async () => ({ ok: true })),
  sendMail: vi.fn(async () => ({ ok: true })),
}));

// "Chiudi i conti" on a real database: refunds of what was paid in excess,
// amounts due, write-offs under Stripe's minimum, members paying outside the
// app left to Treasury, and a second run that changes nothing.
describeDb("settlement of a pay-per-order cycle", () => {
  const scope = makeScope("settle");
  const { sql } = scope;
  let cycleId: string;
  let excess: string, short: string, tiny: string, offline: string;

  const stripe = (): RefundApi =>
    ({
      refunds: {
        create: vi.fn(async (params: { payment_intent: string; amount: number; metadata: { refundId: string } }) => ({
          id: `re_${params.metadata.refundId}`,
          object: "refund",
          payment_intent: params.payment_intent,
          amount: params.amount,
          currency: "eur",
          status: "succeeded",
          created: Math.floor(Date.now() / 1000),
          metadata: params.metadata,
        })),
        list: vi.fn(async () => ({ data: [] })),
      },
    }) as unknown as RefundApi;

  const byMember = async () =>
    Object.fromEntries((await previewSettlement(getDb(), cycleId)).members.map((m) => [m.memberId, m.plan]));

  beforeAll(async () => {
    await scope.createMember();
    excess = scope.memberId;
    short = await scope.createExtraMember("short");
    tiny = await scope.createExtraMember("tiny");
    offline = await scope.createExtraMember("offline", { paysOffline: true });
    ({ cycleId } = await scope.createCycle("c", { paymentMode: "per_order" }));
    // Paid 25.00, cost 19.50: 5.50 back.
    await scope.createPaidOrderPayment("e", cycleId, 2500, excess);
    await scope.addLedger("e_oc", excess, "order_charge", -18, cycleId);
    await scope.addLedger("e_sc", excess, "shipping_charge", -1.5, cycleId);
    // Paid 10.00, cost 12.30: 2.30 due.
    await scope.createPaidOrderPayment("s", cycleId, 1000, short);
    await scope.addLedger("s_oc", short, "order_charge", -12.3, cycleId);
    // Paid 5.00, cost 5.30: 0.30 written off.
    await scope.createPaidOrderPayment("t", cycleId, 500, tiny);
    await scope.addLedger("t_oc", tiny, "order_charge", -5.3, cycleId);
    // Pays outside the app.
    await scope.addLedger("o_oc", offline, "order_charge", -10, cycleId);
    await sql`UPDATE order_cycles SET status = 'closed', closed_at = now() WHERE cycle_id = ${cycleId}`;
  });

  afterAll(async () => {
    await scope.cleanup();
  });

  it("previews one action per member", async () => {
    expect(await getSettlementStatus(getDb(), cycleId)).toBe("to_settle");
    expect(await byMember()).toEqual({
      [excess]: { kind: "refund", refunds: [{ paymentId: `${scope.prefix}_pay_e`, amountCents: 550 }], excessCents: 0 },
      [short]: { kind: "due", dueCents: 230 },
      [tiny]: { kind: "writeOff", cents: 30 },
      [offline]: { kind: "offline" },
    });
  });

  it("with the wallet in card payments, carries a shortfall under the minimum instead of writing it off", async () => {
    const plans = Object.fromEntries(
      (await previewSettlement(getDb(), cycleId, { carryShortfall: true })).members.map((m) => [m.memberId, m.plan]),
    );
    expect(plans[tiny]).toEqual({ kind: "due", dueCents: 30 });
    expect(plans[short]).toEqual({ kind: "due", dueCents: 230 });
    expect(plans[offline]).toEqual({ kind: "offline" });
  });

  it("refunds, writes off and marks the cycle settled; a second run changes nothing", async () => {
    const api = stripe();
    vi.mocked(sendMailBatch).mockClear();
    const first = await settleCycle(getDb(), cycleId, { by: "admin@example.invalid", stripe: api });
    expect(first).toMatchObject({ status: "settled", refundsSent: 1, refundsWaiting: 0, writeOffs: 1, due: 1 });

    const net = async (m: string) =>
      (await sql`SELECT coalesce(sum(amount), 0)::text AS n FROM ledger_entries WHERE member_id = ${m} AND cycle_id = ${cycleId}`)[0].n;
    expect(await net(excess)).toBe("0.00");
    expect(await net(tiny)).toBe("0.00");
    expect(await net(short)).toBe("-2.30");
    const [c] = await sql`SELECT settled_at FROM order_cycles WHERE cycle_id = ${cycleId}`;
    expect(c.settled_at).not.toBeNull();
    const dueNotices = await sql`SELECT count(*)::int AS n FROM notifications WHERE member_id = ${short} AND type = 'settlement_due'`;
    expect(dueNotices[0].n).toBe(1);

    const costs = await closingCosts(getDb(), cycleId);
    expect(costs.get(excess)).toMatchObject({ products: 1800, shipping: 150, refunded: 550 });
    expect(costs.get(tiny)).toMatchObject({ adjustments: -30 });
    expect(sendMailBatch).toHaveBeenCalledTimes(1);
    expect(vi.mocked(sendMailBatch).mock.calls[0][0]).toHaveLength(4);

    const second = await settleCycle(getDb(), cycleId, { by: "admin@example.invalid", stripe: api });
    expect(sendMailBatch).toHaveBeenCalledTimes(1);
    expect(second).toMatchObject({ refundsSent: 0, writeOffs: 0 });
    expect(api.refunds.create).toHaveBeenCalledTimes(1);
    expect(await net(excess)).toBe("0.00");
    // An amount due left unpaid does not reopen the cycle.
    expect(await getSettlementStatus(getDb(), cycleId)).toBe("settled");
  });

  it("says when a correction after the settlement needs another run, and when a refund is waiting or failed", async () => {
    await scope.addLedger("e_late", excess, "correction", 1, cycleId);
    expect(await getSettlementStatus(getDb(), cycleId)).toBe("needs_update");
    await sql`INSERT INTO refunds (refund_id, payment_id, member_id, cycle_id, amount_cents, status, reason,
        stripe_refund_id, created_by, created_at, updated_at)
      VALUES (${`settle_${scope.prefix}_pay_e_9`}, ${`${scope.prefix}_pay_e`}, ${excess}, ${cycleId}, 100, 'requested',
        'settlement', NULL, 'int-test', now(), now())`;
    expect(await getSettlementStatus(getDb(), cycleId)).toBe("refunds_pending");
    await sql`UPDATE refunds SET status = 'failed', updated_at = now() WHERE refund_id = ${`settle_${scope.prefix}_pay_e_9`}`;
    expect(await getSettlementStatus(getDb(), cycleId)).toBe("refund_failed");
    // Stripe can also cancel a refund days later: the same for the group.
    await sql`UPDATE refunds SET status = 'canceled' WHERE refund_id = ${`settle_${scope.prefix}_pay_e_9`}`;
    expect(await getSettlementStatus(getDb(), cycleId)).toBe("refund_failed");
  });

  it("claims a concurrent closing once, including email-only accounts and later changes", async () => {
    const { cycleId: id } = await scope.createCycle("race", { paymentMode: "per_order" });
    await scope.createPaidOrderPayment("race", id, 1000, excess);
    await scope.addLedger("race_charge", excess, "order_charge", -12, id);
    await sql`UPDATE order_cycles SET status = 'closed', closed_at = now() WHERE cycle_id = ${id}`;
    await sql`INSERT INTO notification_preferences VALUES (${excess}, 'payments', false, true, now())`;
    const run = () => settleCycle(getDb(), id, { by: "admin@example.invalid", stripe: null });
    vi.mocked(sendMailBatch).mockClear();
    try {
      await Promise.all([run(), run()]);
      expect(sendMailBatch).toHaveBeenCalledTimes(1);
      expect(vi.mocked(sendMailBatch).mock.calls[0][0][0].text).toContain("12.00");
      await scope.addLedger("race_change", excess, "correction", -1, id);
      await run();
      await run();
      expect(sendMailBatch).toHaveBeenCalledTimes(2);
      const notices = await sql`SELECT 1 FROM notifications WHERE member_id = ${excess} AND cycle_id = ${id}`;
      expect(notices).toHaveLength(0);
    } finally {
      await sql`DELETE FROM notification_preferences WHERE member_id = ${excess} AND category = 'payments'`;
    }
  }, 60000);

  it("never sends a card refund again on a payment whose refund failed: the rest goes back from Cassa", async () => {
    expect((await byMember())[excess]).toEqual({ kind: "refund", refunds: [], excessCents: 100 });
    const api = stripe();
    await settleCycle(getDb(), cycleId, { by: "admin@example.invalid", stripe: api });
    expect(api.refunds.create).not.toHaveBeenCalled();
    // Running it again is how the admin takes note of the failure.
    expect(await getSettlementStatus(getDb(), cycleId)).toBe("settled");
  });

  it("refuses an open cycle", async () => {
    const open = await scope.createCycle("open", { paymentMode: "per_order" });
    await expect(settleCycle(getDb(), open.cycleId, { by: "x", stripe: stripe() })).rejects.toThrow(/not closed/);
  });
});
