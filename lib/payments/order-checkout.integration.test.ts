import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { getDb } from "@/lib/db/client";
import { describeDb, makeScope } from "@/test/int/fixtures";
import { getAwaitingOrderPayment, markAwaitingBank } from "./delayed-store";
import { expireOpenCheckouts, type CheckoutApi } from "./order-checkout";

// Before a new Checkout for the same member and cycle, the open ones are
// expired on Stripe, so a double tap cannot end in two payments.
describeDb("expiring open order checkouts", () => {
  const scope = makeScope("ordchk");
  const { sql } = scope;
  let cycleId: string;

  function stripe(
    sessionStatus: Record<string, "open" | "complete" | "expired">,
    unpaid: Record<string, string> = {}, // session id -> PaymentIntent of a delayed method (SEPA)
  ) {
    const expire = vi.fn(async (id: string) => {
      if (sessionStatus[id] !== "open") throw Object.assign(new Error("not open"), { type: "StripeInvalidRequestError" });
      sessionStatus[id] = "expired";
      return { id, status: "expired" };
    });
    const retrieve = vi.fn(async (id: string) =>
      unpaid[id]
        ? { id, status: sessionStatus[id], payment_status: "unpaid", payment_intent: unpaid[id] }
        : { id, status: sessionStatus[id], payment_status: sessionStatus[id] === "complete" ? "paid" : "unpaid" },
    );
    return { api: { checkout: { sessions: { expire, retrieve } } } as unknown as CheckoutApi, expire };
  }
  const status = async (paymentId: string) =>
    (await sql`SELECT status FROM payments WHERE payment_id = ${paymentId}`)[0].status;

  beforeAll(async () => {
    await scope.createMember();
    ({ cycleId } = await scope.createCycle("c", { paymentMode: "per_order" }));
  });

  afterAll(async () => {
    await scope.cleanup();
  });

  it("expires every open checkout of the member on the cycle and closes its row", async () => {
    const a = await scope.createPendingOrderPayment("a", cycleId, 500, []);
    const b = await scope.createPendingOrderPayment("b", cycleId, 700, []);
    const s = stripe({ [a.sessionId]: "open", [b.sessionId]: "expired" }); // b expired on Stripe, webhook not in yet
    expect(await expireOpenCheckouts(getDb(), s.api, scope.memberId, cycleId)).toBe("clear");
    expect(await status(a.paymentId)).toBe("expired");
    expect(await status(b.paymentId)).toBe("expired");
    // Nothing pending is left to expire.
    expect(await expireOpenCheckouts(getDb(), s.api, scope.memberId, cycleId)).toBe("clear");
    expect(s.expire).toHaveBeenCalledTimes(2);
  });

  it("stops when a checkout was paid and its webhook has not arrived yet", async () => {
    const c = await scope.createPendingOrderPayment("c", cycleId, 900, []);
    const s = stripe({ [c.sessionId]: "complete" });
    expect(await expireOpenCheckouts(getDb(), s.api, scope.memberId, cycleId)).toBe("paid");
    expect(await status(c.paymentId)).toBe("pending"); // the webhook will credit it
    await sql`UPDATE payments SET status = 'expired' WHERE payment_id = ${c.paymentId}`;
  });

  it("tells a payment waiting for its bank apart, and closes it only to pay again by card", async () => {
    const w = await scope.createPendingOrderPayment("w", cycleId, 1102, []);
    const s = stripe({ [w.sessionId]: "complete" }, { [w.sessionId]: w.paymentIntentId });
    expect(await expireOpenCheckouts(getDb(), s.api, scope.memberId, cycleId)).toBe("awaiting");
    expect(await status(w.paymentId)).toBe("pending");
    // The PaymentIntent is remembered: the order page reads the row as waiting.
    expect(await getAwaitingOrderPayment(getDb(), scope.memberId, cycleId)).toMatchObject({
      paymentId: w.paymentId,
      amountCents: 1102,
    });
    expect(await expireOpenCheckouts(getDb(), s.api, scope.memberId, cycleId, "order", { replaceAwaiting: true })).toBe(
      "clear",
    );
    // Closed: if the bank pays it after all, it goes back like a late payment.
    expect(await status(w.paymentId)).toBe("failed");
    expect(await getAwaitingOrderPayment(getDb(), scope.memberId, cycleId)).toBeNull();
    const audits = await sql`SELECT 1 FROM audit_log WHERE action = 'order_payment_superseded' AND entity_id = ${w.paymentId}`;
    expect(audits).toHaveLength(1);
  });

  it("never treats a paid checkout as waiting, even when asked to replace one", async () => {
    const p = await scope.createPendingOrderPayment("p", cycleId, 900, []);
    const s = stripe({ [p.sessionId]: "complete" });
    expect(await expireOpenCheckouts(getDb(), s.api, scope.memberId, cycleId, "order", { replaceAwaiting: true })).toBe(
      "paid",
    );
    expect(await status(p.paymentId)).toBe("pending");
    await sql`UPDATE payments SET status = 'expired' WHERE payment_id = ${p.paymentId}`;
  });

  it("reads a pending row as waiting for the bank once the completed event or the Checkout's life says so", async () => {
    const q = await scope.createPendingOrderPayment("q", cycleId, 600, []);
    // A Checkout just opened is not waiting for a bank.
    expect(await getAwaitingOrderPayment(getDb(), scope.memberId, cycleId)).toBeNull();
    await markAwaitingBank(getDb(), q.paymentId, q.sessionId, q.paymentIntentId);
    expect((await getAwaitingOrderPayment(getDb(), scope.memberId, cycleId))?.paymentId).toBe(q.paymentId);
    // Another session id never touches the row.
    await sql`UPDATE payments SET payment_intent_id = NULL WHERE payment_id = ${q.paymentId}`;
    await markAwaitingBank(getDb(), q.paymentId, "cs_other", q.paymentIntentId);
    expect(await getAwaitingOrderPayment(getDb(), scope.memberId, cycleId)).toBeNull();
    // Past the Checkout's 31 minutes a pending row can only be waiting.
    await sql`UPDATE payments SET created_at = now() - interval '40 minutes' WHERE payment_id = ${q.paymentId}`;
    expect((await getAwaitingOrderPayment(getDb(), scope.memberId, cycleId))?.paymentId).toBe(q.paymentId);
    await sql`UPDATE payments SET status = 'expired' WHERE payment_id = ${q.paymentId}`;
  });

  it("leaves alone a row whose checkout may still be being created, and closes an old one", async () => {
    const d = await scope.createPendingOrderPayment("d", cycleId, 900, []);
    await sql`UPDATE payments SET checkout_session_id = NULL WHERE payment_id = ${d.paymentId}`;
    expect(await expireOpenCheckouts(getDb(), stripe({}).api, scope.memberId, cycleId)).toBe("paid");
    expect(await status(d.paymentId)).toBe("pending");
    await sql`UPDATE payments SET created_at = now() - interval '10 minutes' WHERE payment_id = ${d.paymentId}`;
    expect(await expireOpenCheckouts(getDb(), stripe({}).api, scope.memberId, cycleId)).toBe("clear");
    expect(await status(d.paymentId)).toBe("failed");
  });

  it("expires the member's open balance checkouts and leaves the order ones alone", async () => {
    const order = await scope.createPendingOrderPayment("o", cycleId, 500, []);
    const balanceId = scope.id("bal");
    await sql`INSERT INTO payments (payment_id, member_id, provider, status, amount_cents, currency, refunded_cents,
        checkout_session_id, created_at, updated_at, kind)
      VALUES (${balanceId}, ${scope.memberId}, 'stripe', 'pending', 400, 'eur', 0, ${`cs_${balanceId}`}, now(), now(),
        'balance')`;
    const s = stripe({ [order.sessionId]: "open", [`cs_${balanceId}`]: "open" });
    expect(await expireOpenCheckouts(getDb(), s.api, scope.memberId, null, "balance")).toBe("clear");
    expect(await status(balanceId)).toBe("expired");
    expect(await status(order.paymentId)).toBe("pending");
    await sql`UPDATE payments SET status = 'expired' WHERE payment_id = ${order.paymentId}`;
  });
});
