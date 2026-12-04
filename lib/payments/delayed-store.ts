import { sql } from "drizzle-orm";
import type { Db } from "./effects";

// An order payment whose Checkout is complete but whose money is still on its
// way (SEPA Direct Debit, lib/payments/delayed-methods.ts): the row stays
// 'pending' until checkout.session.async_payment_succeeded or _failed.

/**
 * Remembers the PaymentIntent of a completed, unpaid Checkout: from then on the
 * pending row reads as "waiting for the bank". Only while it is still pending.
 */
export async function markAwaitingBank(db: Db, paymentId: string, sessionId: string, paymentIntentId: string): Promise<void> {
  await db.execute(sql`
    UPDATE payments
    SET payment_intent_id = ${paymentIntentId}, checkout_session_id = ${sessionId}, updated_at = now()
    WHERE payment_id = ${paymentId} AND status = 'pending' AND payment_intent_id IS NULL
      AND (checkout_session_id IS NULL OR checkout_session_id = ${sessionId})
  `);
}

// Only the recorded PaymentIntent says "waiting for the bank" (set by
// checkout.session.completed, or when the member pays again and the app reads
// the Checkout). A pending row without it may be a Checkout left unpaid whose
// "expired" event has not arrived yet: never read that as a bank wait.
const AWAITING_SQL = sql`payment_intent_id IS NOT NULL`;

export type AwaitingPayment = { paymentId: string; amountCents: number; createdAt: Date };

/** The member's order payment on the cycle that waits for the bank, if any. */
export async function getAwaitingOrderPayment(db: Db, memberId: string, cycleId: string): Promise<AwaitingPayment | null> {
  const { rows } = await db.execute<{ payment_id: string; amount_cents: number; created_at: string | Date }>(sql`
    SELECT payment_id, amount_cents, created_at FROM payments
    WHERE member_id = ${memberId} AND cycle_id = ${cycleId} AND kind = 'order' AND status = 'pending'
      AND checkout_session_id IS NOT NULL AND ${AWAITING_SQL}
    ORDER BY created_at DESC
    LIMIT 1
  `);
  const row = rows[0];
  return row ? { paymentId: row.payment_id, amountCents: Number(row.amount_cents), createdAt: new Date(row.created_at) } : null;
}
