import type Stripe from "stripe";
import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { t } from "@/lib/i18n";
import { formatMoney } from "@/lib/i18n/format";
import { reportError } from "@/lib/observability";
import { audit } from "./effects";
import { notifyAdminsOfRefund, upsertStripeRefund } from "./refund-store";
import { classifyRefundError, refundInputOf, refundStatusOf } from "./refunds";
import { getStripe } from "./stripe";

// Refunds the app starts itself (cancelled order, late payment; the
// settlement from B2.3). The caller first inserts a refunds row in status
// 'requested' inside its own guarded write; this sends it to Stripe.

// Keep Stripe reconciliation and creation replaceable in integration tests.
export type RefundApi = { refunds: Pick<Stripe["refunds"], "create" | "list"> };

// sent: Stripe accepted it and the refund is in the ledger.
// failed: Stripe rejected the request; the row is 'failed', nothing moved.
// retry: Stripe could not be reached (or is off on this deploy); the row is
//   still 'requested' and a later call sends it again under the same
//   idempotency key, so the member can never be refunded twice.
// skipped: the row is not waiting any more (already sent, or unknown id).
export type RefundSendResult = "sent" | "failed" | "retry" | "skipped";

type RequestedRefund = {
  refund_id: string;
  payment_id: string;
  member_id: string;
  amount_cents: number;
  payment_intent_id: string | null;
  // Older than Stripe's 24 hours of idempotency: the same key no longer
  // protects a second call.
  stale: boolean;
  attempt: string | null;
};

// `stripe` left out: this deploy's client; an explicit null means none.
export async function sendRequestedRefund(refundId: string, stripeArg?: RefundApi | null): Promise<RefundSendResult> {
  const stripe = stripeArg === undefined ? await getStripe() : stripeArg;
  const db = getDb();
  const { rows } = await db.execute<RequestedRefund>(sql`
    SELECT r.refund_id, r.payment_id, r.member_id, r.amount_cents, p.payment_intent_id,
           (SELECT audit_id FROM audit_log WHERE entity_id=r.refund_id AND action='refund_retry'
             ORDER BY created_at DESC LIMIT 1) AS attempt,
           r.created_at < now() - interval '23 hours' AS stale
    FROM refunds r
    JOIN payments p ON p.payment_id = r.payment_id
    WHERE r.refund_id = ${refundId} AND r.status = 'requested'
  `);
  const row = rows[0];
  if (!row) return "skipped";
  if (!stripe) return "retry";

  let refund: Stripe.Refund;
  try {
    if ((row.attempt || row.stale) && row.payment_intent_id) {
      // The first call may have reached Stripe with its answer lost: find it
      // by its id before asking again, or the member could be refunded twice.
      let cursor: string | undefined;
      try {
        for (;;) {
          const page = await stripe.refunds.list({
            payment_intent: row.payment_intent_id,
            limit: 100,
            ...(cursor ? { starting_after: cursor } : {}),
          });
          const earlier = page.data.find((r) => r.metadata?.refundId === refundId);
          if (earlier) {
            const input = refundInputOf(earlier);
            if (
              !input ||
              !refundStatusOf(input.status) ||
              input.paymentIntentId !== row.payment_intent_id ||
              input.amountCents !== row.amount_cents
            )
              return "retry";
            await upsertStripeRefund(input);
            return input.status === "failed" || input.status === "canceled" ? "failed" : "sent";
          }
          if (!page.has_more) break;
          cursor = page.data.at(-1)?.id;
          if (!cursor) return "retry";
        }
      } catch {
        // An incomplete search cannot authorize a second refund.
        return "retry";
      }
    }
    if (!row.payment_intent_id)
      throw Object.assign(new Error("payment without a payment intent"), { type: "StripeInvalidRequestError" });
    refund = await stripe.refunds.create(
      { payment_intent: row.payment_intent_id, amount: row.amount_cents, metadata: { refundId } },
      { idempotencyKey: row.attempt ? `${refundId}:${row.attempt}` : refundId },
    );
  } catch (e) {
    if (classifyRefundError(e) === "retry") {
      reportError("stripe refund request", e, { refundId, paymentId: row.payment_id });
      return "retry";
    }
    const { rows: closed } = await db.execute(sql`
      UPDATE refunds SET status = 'failed', updated_at = now()
      WHERE refund_id = ${refundId} AND status = 'requested'
        AND (SELECT audit_id FROM audit_log WHERE entity_id=${refundId} AND action='refund_retry'
             ORDER BY created_at DESC LIMIT 1) IS NOT DISTINCT FROM ${row.attempt}::text
      RETURNING refund_id
    `);
    if (closed.length === 0) return "skipped"; // a webhook recorded it meanwhile
    const review = e instanceof Error && /until your account has been reviewed/i.test(e.message);
    const reason = review ? t.notificationsServer.refundReview : t.notificationsServer.refundDeclined;
    try {
      await audit(db, "stripe_refund_rejected", row.payment_id, { refundId, amountCents: row.amount_cents, reason });
      const amount = formatMoney(row.amount_cents / 100);
      await notifyAdminsOfRefund(
        db,
        row.member_id,
        t.notificationsServer.refundRejectedTitle,
        (name) => t.notificationsServer.refundRejectedAdminBody(amount, name) + " " + reason,
      );
    } catch (noticeError) {
      reportError("stripe refund notices", noticeError, { refundId });
    }
    return "failed";
  }

  const input = refundInputOf(refund);
  if (!input || !refundStatusOf(input.status)) {
    // Stripe answered without the payment intent or a status: leave the row
    // requested; the refund.* webhook will carry the full object.
    reportError("stripe refund request", new Error("refund response without payment intent"), { refundId });
    return "retry";
  }
  await upsertStripeRefund(input);
  return input.status === "failed" || input.status === "canceled" ? "failed" : "sent";
}

// Every refund still waiting for Stripe, oldest first, within a time budget
// (a server action has minutes, not hours). Rows younger than two minutes are
// left alone: their first call may still be running.
export async function retryRequestedRefunds(
  stripeArg?: RefundApi | null,
  budgetMs = 240_000,
): Promise<{ sent: number; failed: number; waiting: number }> {
  const stripe = stripeArg === undefined ? await getStripe() : stripeArg;
  const started = Date.now();
  const db = getDb();
  const { rows } = await db.execute<{ refund_id: string }>(sql`
    SELECT refund_id FROM refunds
    WHERE status = 'requested' AND created_at < now() - interval '2 minutes'
    ORDER BY created_at, refund_id
  `);
  const outcome = { sent: 0, failed: 0, waiting: 0 };
  for (const { refund_id } of rows) {
    if (Date.now() - started > budgetMs) {
      outcome.waiting++;
      continue;
    }
    const result = await sendRequestedRefund(refund_id, stripe);
    if (result === "sent") outcome.sent++;
    else if (result === "failed") outcome.failed++;
    else if (result === "retry") outcome.waiting++;
  }
  return outcome;
}

// Once a paid order has settled, a failed refund can release its credit to
// the wallet. A later top-up cannot prove that the original credit is intact.
// Keep those cases on the settlement/Cassa reconciliation path, even if a
// stale page still offers Retry. Never infer availability from card headroom.
const retryable = sql`r.status='failed' AND r.stripe_refund_id IS NULL AND r.reason <> 'dashboard'
  AND NOT EXISTS (SELECT 1 FROM order_cycles c WHERE c.cycle_id = r.cycle_id AND (
    c.settled_at >= r.updated_at OR
    (c.payment_mode='per_order' AND c.settled_at IS NOT NULL AND EXISTS (
      SELECT 1 FROM ledger_entries paid WHERE paid.payment_id=r.payment_id
        AND paid.type='order_payment' AND paid.cycle_id=c.cycle_id
    ))
  ))
  AND EXISTS (SELECT 1 FROM payments p WHERE p.payment_id=r.payment_id AND p.payment_intent_id IS NOT NULL
    AND p.amount_cents - p.balance_cents - p.refunded_cents >= r.amount_cents + coalesce((
      SELECT sum(other.amount_cents) FROM refunds other WHERE other.payment_id=p.payment_id AND other.status='requested'
    ),0))
  AND NOT EXISTS (SELECT 1 FROM ledger_entries l WHERE l.refund_id=r.refund_id)`;

export async function failedRefunds(id?: string) {
  const { rows } = await getDb().execute<{
    refund_id: string;
    full_name: string;
    amount_cents: number;
    created_at: string;
    reason: string | null;
  }>(sql`
    SELECT r.refund_id, m.full_name, r.amount_cents, r.created_at,
      (SELECT payload_json::jsonb->>'reason' FROM audit_log
       WHERE entity_id=r.payment_id AND action='stripe_refund_rejected'
         AND payload_json::jsonb->>'refundId'=r.refund_id ORDER BY created_at DESC LIMIT 1) AS reason
    FROM refunds r JOIN members m ON m.member_id=r.member_id
    WHERE ${retryable} ${id ? sql`AND r.refund_id = ${id}` : sql``} ORDER BY r.created_at`);
  return rows;
}

export async function retryFailedRefund(id: string, actor: string, stripe?: RefundApi | null): Promise<RefundSendResult> {
  const db = getDb();
  const attempt = crypto.randomUUID();
  // Serialize with settleCycle. A separate statement sees any settlement
  // committed while this transaction waited for the cycle lock.
  const lock = db.execute(sql`SELECT 1 FROM order_cycles
    WHERE cycle_id = (SELECT cycle_id FROM refunds WHERE refund_id = ${id}) FOR UPDATE`);
  // Different failed refunds can compete for the same payment.
  const paymentLock = db.execute(sql`SELECT 1 FROM payments
    WHERE payment_id = (SELECT payment_id FROM refunds WHERE refund_id = ${id}) FOR UPDATE`);
  const claim = db.execute(sql`
    WITH claimed AS (
      UPDATE refunds r SET status='requested', updated_at=now()
      WHERE r.refund_id=${id} AND ${retryable} RETURNING refund_id
    )
    INSERT INTO audit_log (audit_id,user_email,action,entity_type,entity_id,payload_json,created_at)
    SELECT ${attempt},${actor},'refund_retry','refund',refund_id,'{}',now() FROM claimed RETURNING audit_id`);
  const [, , { rows }] = await db.batch([lock, paymentLock, claim]);
  if (!rows.length) return "skipped";
  let outcome: RefundSendResult = "retry";
  try {
    outcome = await sendRequestedRefund(id, stripe);
    return outcome;
  } finally {
    await db.execute(sql`INSERT INTO audit_log (audit_id,user_email,action,entity_type,entity_id,payload_json,created_at)
      VALUES (${crypto.randomUUID()},${actor},'refund_retry_result','refund',${id},${JSON.stringify({ attempt, outcome })},now())`);
  }
}
