import type Stripe from "stripe";
import { sql } from "drizzle-orm";
import { markAwaitingBank } from "./delayed-store";
import { audit, type Db } from "./effects";

// The Stripe calls around an order payment's Checkout, so tests pass a fake.
export type CheckoutApi = { checkout: { sessions: Pick<Stripe["checkout"]["sessions"], "expire" | "retrieve"> } };

// Expires the member's open Checkouts on the cycle (or, for an amount due,
// their open balance Checkouts) before a new one is created: without it, a
// double tap or a second tab ends in two payments for the same order. "paid" = one of them was completed and its webhook has not
// been handled yet, or one is still being created: the caller must not start
// another payment now.
export async function expireOpenCheckouts(
  db: Db,
  stripe: CheckoutApi,
  memberId: string,
  cycleId: string | null,
  kind: "order" | "balance" = "order",
  options: { replaceAwaiting?: boolean } = {},
): Promise<"clear" | "paid" | "awaiting"> {
  const { rows } = await db.execute<{ payment_id: string; checkout_session_id: string | null; fresh: boolean }>(sql`
    SELECT payment_id, checkout_session_id, created_at > now() - interval '5 minutes' AS fresh FROM payments
    WHERE member_id = ${memberId} AND cycle_id IS NOT DISTINCT FROM ${cycleId} AND kind = ${kind}
      AND status = 'pending'
  `);
  for (const row of rows) {
    const close = (status: "expired" | "failed") =>
      db.execute(sql`
        UPDATE payments SET status = ${status}, updated_at = now()
        WHERE payment_id = ${row.payment_id} AND status = 'pending'
      `);
    if (!row.checkout_session_id) {
      // Another request may be creating its Checkout right now: closing the
      // row would leave that payment with nowhere to land. Treat it as in
      // progress; after a few minutes it was never created.
      if (row.fresh) return "paid";
      await close("failed");
      continue;
    }
    try {
      await stripe.checkout.sessions.expire(row.checkout_session_id);
      await close("expired");
    } catch (e) {
      // Stripe refuses to expire a session that is no longer open: see why.
      const session = await stripe.checkout.sessions.retrieve(row.checkout_session_id);
      if (session.status === "complete" && session.payment_status === "unpaid") {
        // Completed with a delayed method (SEPA Direct Debit): the bank
        // answers in days. The member may pay again by card: the row is
        // closed, and if the bank pays it after all the money goes back like
        // a late payment (lib/payments/order-credit.ts, closed but paid).
        const intent = session.payment_intent;
        const intentId = typeof intent === "string" ? intent : (intent?.id ?? null);
        if (intentId) await markAwaitingBank(db, row.payment_id, row.checkout_session_id, intentId);
        if (!options.replaceAwaiting) return "awaiting";
        await close("failed");
        await audit(db, "order_payment_superseded", row.payment_id, { sessionId: row.checkout_session_id, paymentIntentId: intentId });
        continue;
      }
      if (session.status === "complete") return "paid";
      if (session.status === "expired") await close("expired");
      else throw e;
    }
  }
  return "clear";
}
