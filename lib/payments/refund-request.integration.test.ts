import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { getOrderPaymentStatus } from "@/lib/db/queries";
import { getDb } from "@/lib/db/client";
import { getSettlementStatus, settleCycle } from "./settlement-store";
import { describeDb, makeScope } from "@/test/int/fixtures";
import { failedRefunds, retryFailedRefund, sendRequestedRefund, type RefundApi } from "./refund-request";

// Refunds the app asks Stripe for (cancelled order, late payment), with a
// fake Stripe: accepted, asked twice, rejected, and unreachable then retried.
describeDb("refunds requested by the app", () => {
  const scope = makeScope("refreq");
  const { sql } = scope;
  let cycleId: string;

  function acceptingStripe() {
    const create = vi.fn(async (params: { payment_intent: string; amount: number; metadata: { refundId: string } }) => ({
      id: `re_${params.metadata.refundId}`,
      object: "refund",
      payment_intent: params.payment_intent,
      amount: params.amount,
      currency: "eur",
      status: "succeeded",
      created: Math.floor(Date.now() / 1000),
      metadata: params.metadata,
    }));
    return { api: { refunds: { create } } as unknown as RefundApi, create };
  }
  function failingStripe(error: unknown): RefundApi {
    return { refunds: { create: vi.fn(async () => Promise.reject(error)) } } as unknown as RefundApi;
  }

  async function state(paymentId: string) {
    const [p] = await sql`SELECT status, refunded_cents FROM payments WHERE payment_id = ${paymentId}`;
    const refunds = await sql`SELECT refund_id, status, stripe_refund_id FROM refunds WHERE payment_id = ${paymentId}`;
    const ledger = await sql`SELECT type, amount::text AS amount, cycle_id FROM ledger_entries
      WHERE payment_id = ${paymentId} AND type <> 'order_payment' ORDER BY created_at, entry_id`;
    return {
      payment: `${p.status} ${p.refunded_cents}`,
      refunds: refunds.map((r) => `${r.refund_id} ${r.status} ${r.stripe_refund_id ?? "-"}`),
      ledger: ledger.map((l) => `${l.type} ${l.amount} ${l.cycle_id}`),
    };
  }

  beforeAll(async () => {
    await scope.createMember();
    ({ cycleId } = await scope.createCycle("c", { paymentMode: "per_order" }));
  });

  afterAll(async () => {
    await scope.cleanup();
  });

  it("asks Stripe once, with the refund id as idempotency key, and records the refund on the cycle", async () => {
    const pay = await scope.createPaidOrderPayment("ok", cycleId, 2500);
    const refundId = `cancel_${pay.paymentId}`;
    await scope.createRequestedRefund(refundId, pay.paymentId, cycleId, 2500, "order_cancelled");
    const stripe = acceptingStripe();

    expect(await sendRequestedRefund(refundId, stripe.api)).toBe("sent");
    expect(stripe.create).toHaveBeenCalledWith(
      { payment_intent: pay.paymentIntentId, amount: 2500, metadata: { refundId } },
      { idempotencyKey: refundId },
    );
    expect(await state(pay.paymentId)).toEqual({
      payment: "refunded 2500",
      refunds: [`${refundId} succeeded re_${refundId}`],
      ledger: [`order_refund -25.00 ${cycleId}`],
    });
    const notes = await sql`SELECT type, cycle_id, href FROM notifications WHERE member_id = ${scope.memberId}`;
    expect(notes).toEqual([{ type: "order_refund_sent", cycle_id: cycleId, href: `/storico?tab=movimenti&cycleId=${cycleId}` }]);

    // A second call finds nothing left to ask.
    expect(await sendRequestedRefund(refundId, stripe.api)).toBe("skipped");
    expect(stripe.create).toHaveBeenCalledTimes(1);
  });

  it("marks the refund failed, with no movement, when Stripe rejects the request", async () => {
    const pay = await scope.createPaidOrderPayment("rej", cycleId, 1000);
    const refundId = `cancel_${pay.paymentId}`;
    await scope.createRequestedRefund(refundId, pay.paymentId, cycleId, 1000, "order_cancelled");

    const error = Object.assign(new Error("disabled until your account has been reviewed"), {
      type: "StripeInvalidRequestError",
    });
    expect(await sendRequestedRefund(refundId, failingStripe(error))).toBe("failed");
    const rejected = (await failedRefunds()).find((row) => row.refund_id === refundId);
    expect(rejected?.reason).toBeTruthy();
    expect(rejected?.reason).not.toContain(error.message);
    expect(await state(pay.paymentId)).toEqual({
      payment: "succeeded 0",
      refunds: [`${refundId} failed -`],
      ledger: [],
    });
  });

  it.each([true, false])("reconciles before retrying a rejection (existing %s)", async (existing) => {
    const pay = await scope.createPaidOrderPayment(existing ? "found" : "again", cycleId, 1000);
    const id = scope.id(existing ? "foundRefund" : "againRefund");
    await scope.createRequestedRefund(id, pay.paymentId, cycleId, 1000, "order_cancelled");
    await sendRequestedRefund(id, failingStripe({ type: "StripeInvalidRequestError" }));
    const { api, create } = acceptingStripe();
    const data = existing
      ? [await create({ payment_intent: pay.paymentIntentId, amount: 1000, metadata: { refundId: id } })]
      : [];
    create.mockClear();
    const list = vi.fn(async () => ({ data }));
    Object.assign(api.refunds, { list });
    const retry = () => retryFailedRefund(id, "admin@example.invalid", api);
    expect((await Promise.all([retry(), retry()])).sort()).toEqual(["sent", "skipped"]);
    expect(list).toHaveBeenCalledOnce();
    expect(create).toHaveBeenCalledTimes(existing ? 0 : 1);
    if (!existing)
      expect(create).toHaveBeenCalledWith(expect.anything(), { idempotencyKey: expect.stringMatching("^" + id + ":") });
    expect((await state(pay.paymentId)).payment).toBe("refunded 1000");
    expect(await sql`SELECT action FROM audit_log WHERE entity_id=${id}`).toHaveLength(2);
  });

  it("never creates on an incomplete lookup and reuses the attempt key after a timeout", async () => {
    const pay = await scope.createPaidOrderPayment("timeout", cycleId, 700);
    const id = scope.id("timeoutRefund");
    await scope.createRequestedRefund(id, pay.paymentId, cycleId, 700, "order_cancelled");
    await sendRequestedRefund(id, failingStripe({ type: "StripeInvalidRequestError" }));
    const { api, create } = acceptingStripe();
    const list = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ data: [] });
    Object.assign(api.refunds, { list });
    expect(await retryFailedRefund(id, "admin@example.invalid", api)).toBe("retry");
    expect(create).not.toHaveBeenCalled();
    create.mockRejectedValueOnce({ type: "StripeConnectionError" });
    expect(await sendRequestedRefund(id, api)).toBe("retry");
    expect(await sendRequestedRefund(id, api)).toBe("sent");
    expect(create.mock.calls[0]).toEqual(create.mock.calls[1]);
    expect(list).toHaveBeenCalledTimes(3);
  });

  it("leaves the refund requested when Stripe cannot be reached, and a retry sends it", async () => {
    const pay = await scope.createPaidOrderPayment("net", cycleId, 1200);
    const refundId = `late_${pay.paymentId}`;
    await scope.createRequestedRefund(refundId, pay.paymentId, cycleId, 1200, "late_payment");

    expect(await sendRequestedRefund(refundId, failingStripe({ type: "StripeConnectionError" }))).toBe("retry");
    expect((await state(pay.paymentId)).refunds).toEqual([`${refundId} requested -`]);
    expect(await sendRequestedRefund(refundId, null)).toBe("retry"); // no Stripe on this deploy right now

    expect(await sendRequestedRefund(refundId, acceptingStripe().api)).toBe("sent");
    expect(await state(pay.paymentId)).toEqual({
      payment: "refunded 1200",
      refunds: [`${refundId} succeeded re_${refundId}`],
      ledger: [`order_refund -12.00 ${cycleId}`],
    });
  });

  it("blocks an excess retry after settlement, even from a stale Cassa page", async () => {
    const { cycleId } = await scope.createCycle("blocked", { paymentMode: "per_order" });
    const pay = await scope.createPaidOrderPayment("blocked", cycleId, 4000);
    const id = `excess_${pay.paymentId}`;
    await scope.createRequestedRefund(id, pay.paymentId, cycleId, 1000, "settlement");
    expect(await sendRequestedRefund(id, failingStripe({ type: "StripeInvalidRequestError" }))).toBe("failed");
    expect(await failedRefunds(id)).toHaveLength(1);
    await scope.addLedger("blockedCharge", scope.memberId, "order_charge", -30, cycleId);
    await sql`UPDATE order_cycles SET status='closed', closed_at=now() WHERE cycle_id=${cycleId}`;
    expect(await getSettlementStatus(getDb(), cycleId)).toBe("to_settle");
    const { api, create } = acceptingStripe();
    const list = vi.fn(async () => ({ data: [] }));
    Object.assign(api.refunds, { list });
    await settleCycle(getDb(), cycleId, { by: "admin@example.invalid", stripe: api });
    expect(await failedRefunds(id)).toEqual([]);
    expect(await retryFailedRefund(id, "admin@example.invalid", api)).toBe("skipped");
    expect(list).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect((await state(pay.paymentId)).ledger).toEqual([]);
  });

  it.each(["payout", "manual_charge"])("does not refund released settlement credit again after %s", async type => {
    const { cycleId } = await scope.createCycle(type, { paymentMode: "per_order" });
    const pay = await scope.createPaidOrderPayment(type, cycleId, 4000);
    await scope.addLedger(type + "charge", scope.memberId, "order_charge", -30, cycleId);
    await sql`UPDATE order_cycles SET status='closed', closed_at=now(), settled_at=now() WHERE cycle_id=${cycleId}`;
    const id = type === "payout" ? `excess_${pay.paymentId}` : `settle_${pay.paymentId}_1`;
    await scope.createRequestedRefund(id, pay.paymentId, cycleId, 1000, "settlement");
    expect(await sendRequestedRefund(id, failingStripe({ type: "StripeInvalidRequestError" }))).toBe("failed");
    expect(await getSettlementStatus(getDb(), cycleId)).toBe("refund_failed");
    await scope.addLedger(type + "spent", scope.memberId, type, -10, null);
    if (type === "payout") await scope.addLedger("unrelated", scope.memberId, "topup", 10, null);
    const { api, create } = acceptingStripe();
    const list = vi.fn(async () => ({ data: [] }));
    Object.assign(api.refunds, { list });
    expect(await retryFailedRefund(id, "admin@example.invalid", api)).toBe("skipped");
    expect(await failedRefunds(id)).toEqual([]);
    expect(list).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(await sql`SELECT action FROM audit_log WHERE entity_id=${id} AND action='refund_retry'`).toHaveLength(0);
    expect((await state(pay.paymentId)).refunds).toEqual([`${id} failed -`]);
  });

  it("does not reserve the same payment twice across different retry IDs", async () => {
    const pay = await scope.createPaidOrderPayment("competing", cycleId, 1000);
    const ids = ["first", "second"].map(key => scope.id(key + "Failed"));
    for (const id of ids) {
      await scope.createRequestedRefund(id, pay.paymentId, cycleId, 700, "order_cancelled");
      await sendRequestedRefund(id, failingStripe({ type: "StripeInvalidRequestError" }));
    }
    const { api, create } = acceptingStripe();
    Object.assign(api.refunds, { list: vi.fn(async () => ({ data: [] })) });
    const results = await Promise.all(ids.map(id => retryFailedRefund(id, "admin@example.invalid", api)));
    expect(results.sort()).toEqual(["sent", "skipped"]);
    expect(create).toHaveBeenCalledOnce();
  });

  it("reserves the excess without sending or numbering it as a settlement", async () => {
    const { cycleId } = await scope.createCycle("number", { paymentMode: "per_order" });
    const pay = await scope.createPaidOrderPayment("number", cycleId, 4000);
    const id = `excess_${pay.paymentId}`;
    await scope.createRequestedRefund(id, pay.paymentId, cycleId, 1000, "settlement");
    await scope.addLedger("numberCharge", scope.memberId, "order_charge", -25, cycleId);
    await sql`UPDATE order_cycles SET status='closed', closed_at=now() WHERE cycle_id=${cycleId}`;
    const { api, create } = acceptingStripe();
    await settleCycle(getDb(), cycleId, { by: "admin@example.invalid", stripe: api });
    expect(create).toHaveBeenCalledOnce();
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 500, metadata: { refundId: `settle_${pay.paymentId}_1` } }),
      expect.anything(),
    );
    expect(await getSettlementStatus(getDb(), cycleId)).toBe("settled");
    expect(await sql`SELECT status FROM refunds WHERE refund_id=${id}`).toEqual([{ status: "requested" }]);
  });

  it("keeps a partially refunded order confirmed after a settlement", async () => {
    const pay = await scope.createPaidOrderPayment("notice", cycleId, 2500);
    const id = `settle_${pay.paymentId}_1`;
    await scope.createRequestedRefund(id, pay.paymentId, cycleId, 300, "settlement");
    expect(await sendRequestedRefund(id, acceptingStripe().api)).toBe("sent");
    expect((await state(pay.paymentId)).payment).toBe("partially_refunded 300");
    const [{ session }] = await sql`SELECT checkout_session_id AS session FROM payments WHERE payment_id = ${pay.paymentId}`;
    expect(await getOrderPaymentStatus(scope.memberId, cycleId, session)).toEqual({ status: "succeeded" });
    expect(await getOrderPaymentStatus(scope.memberId, cycleId, undefined)).toBeNull();
    expect(await getOrderPaymentStatus(scope.memberId, scope.id("other"), session)).toBeNull();
    expect(await getOrderPaymentStatus(scope.id("other"), cycleId, session)).toBeNull();
  });

  it("looks a refund up on Stripe before asking again after its idempotency key expired", async () => {
    const pay = await scope.createPaidOrderPayment("old", cycleId, 800);
    const refundId = `cancel_${pay.paymentId}_1`;
    await scope.createRequestedRefund(refundId, pay.paymentId, cycleId, 800, "order_cancelled");
    await sql`UPDATE refunds SET created_at = now() - interval '25 hours' WHERE refund_id = ${refundId}`;
    // The first call reached Stripe; its answer and its events were lost.
    const existing = {
      id: `re_${refundId}`,
      object: "refund",
      payment_intent: pay.paymentIntentId,
      amount: 800,
      currency: "eur",
      status: "succeeded",
      created: Math.floor(Date.now() / 1000) - 90000,
      metadata: { refundId },
    };
    const create = vi.fn();
    const list = vi.fn(async () => ({ data: [existing] }));
    const api = { refunds: { create, list } } as unknown as RefundApi;

    expect(await sendRequestedRefund(refundId, api)).toBe("sent");
    expect(create).not.toHaveBeenCalled();
    expect(await state(pay.paymentId)).toEqual({
      payment: "refunded 800",
      refunds: [`${refundId} succeeded re_${refundId}`],
      ledger: [`order_refund -8.00 ${cycleId}`],
    });
  });
});
