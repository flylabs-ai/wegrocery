import { responsibleAccount } from "@/lib/members/order-account";
import { sql, type SQL } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { t } from "@/lib/i18n";
import { formatMoney } from "@/lib/i18n/format";
import { reportError } from "@/lib/observability";
import { audit, notifyMember, type Db } from "./effects";
import { NO_WALLET_OFFSET, walletOffset, type WalletOffset } from "./order-payment";
import { walletReserves } from "./settlement-sql";

// "Da saldare" in pay-per-order (spec, "Principio contabile" and "Da
// saldare"). The consolidated balance is the member's balance without the
// net of the per_order cycles still running or not settled (for that member:
// settled but still owing money back to the card counts as not settled),
// minus the refunds asked for and not yet registered. Below zero it is an amount due,
// above zero a credit the association gives back.

// The consolidated balance in SQL, in cents, for the writes that must check
// it in the same transaction.
export function consolidatedBalanceCentsSql(memberId: string): SQL {
  return sql`(
    coalesce((SELECT round(sum(amount)*100) FROM ledger_entries WHERE member_id=${memberId}),0)
    - coalesce((SELECT sum(cents) FROM (${walletReserves(sql`${memberId}`)}) reserved),0)
  )::integer`;
}

export async function getConsolidatedBalanceCents(db: Db, memberId: string): Promise<number> {
  const { rows } = await db.execute<{ cents: number }>(sql`SELECT ${consolidatedBalanceCentsSql(memberId)} AS cents`);
  return rows[0]?.cents ?? 0;
}

// The member's orders on open wallet cycles, in cents: their close will
// charge them, so a card payment does not spend that credit (the credit
// limit counts them the same way).
function pendingWalletOrdersCentsSql(memberId: string): SQL {
  return sql`coalesce((
    SELECT round(sum(o.line_total) * 100) FROM orders o JOIN order_cycles c ON c.cycle_id = o.cycle_id
    WHERE o.member_id = ${memberId} AND c.status = 'open' AND c.payment_mode <> 'per_order'), 0)::integer`;
}

// The wallet credit a card payment may use, in cents (walletOffset in SQL).
export function walletCreditAvailableCentsSql(memberId: string): SQL {
  return sql`greatest(0, ${consolidatedBalanceCentsSql(memberId)} - greatest(0, ${pendingWalletOrdersCentsSql(memberId)}))`;
}

// How the member's wallet enters their next card payment (orderPaymentAmount):
// nothing with the group's switch off or for a member who pays outside the app.
export async function getWalletOffset(
  db: Db,
  memberId: string,
  input: { enabled: boolean; paysOffline: boolean },
): Promise<WalletOffset> {
  if (!input.enabled || input.paysOffline) return NO_WALLET_OFFSET;
  const { rows } = await db.execute<{ balance: number; pending: number }>(sql`
    SELECT ${consolidatedBalanceCentsSql(memberId)} AS balance, ${pendingWalletOrdersCentsSql(memberId)} AS pending`);
  return walletOffset({ enabled: true, balanceCents: rows[0]?.balance ?? 0, pendingWalletOrdersCents: rows[0]?.pending ?? 0 });
}

// The wallet balance a member sees and spends (Home, Ordine, Ricarica,
// Storico, Profilo, the credit limit, the top-up ceiling). A wallet group can
// run single cycles paid by card (lib/payments/cycle-mode.ts): their money
// stays out of the wallet until the cycle is settled, so a card payment is
// never spendable on a wallet cycle nor shown as credit. Without card cycles
// this is the plain sum of the ledger. A member who pays outside the app has
// no card money: every movement is on the wallet.
export async function getWalletBalance(db: Db, memberId: string, paysOffline: boolean): Promise<number> {
  if (paysOffline) {
    const { rows } = await db.execute<{ cents: number }>(sql`
      SELECT coalesce(round(sum(amount) * 100), 0)::integer AS cents FROM ledger_entries WHERE member_id = ${memberId}`);
    return (rows[0]?.cents ?? 0) / 100;
  }
  return (await getConsolidatedBalanceCents(db, memberId)) / 100;
}

export type BalancePart = { cycleId: string | null; payer?: string; cents: number };

// How a payment of the amount due is booked: on the settled per_order cycles
// that still owe, oldest first, so each one goes back to zero; the rest
// (debts from wallet mode, Cassa charges) outside any cycle.
export function balancePartsSql(memberId: string, amountCents: number): SQL {
  return sql`(
    WITH debts AS (
      SELECT c.closed_at, c.cycle_id, pos.payer_id,
        -pos.net_cents + coalesce((SELECT sum(r.amount_cents) FROM refunds r
          WHERE r.member_id=pos.payer_id AND r.cycle_id=c.cycle_id AND r.status='requested'),0) AS owed
      FROM cycle_positions pos JOIN order_cycles c ON pos.cycle_id=c.cycle_id
      WHERE pos.account_id=${memberId} AND c.payment_mode='per_order' AND c.settled_at IS NOT NULL
    ), allocated AS (
      SELECT *, least(owed, greatest(0, ${amountCents}::integer - coalesce(sum(owed) OVER (
        ORDER BY closed_at NULLS LAST, cycle_id, payer_id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
      ),0)))::integer AS cents
      FROM debts WHERE owed > 0
    ), split AS (
      SELECT coalesce(jsonb_agg(
        jsonb_build_object('cycleId', cycle_id, 'cents', cents) ||
        CASE WHEN payer_id=${memberId} THEN '{}'::jsonb ELSE jsonb_build_object('payer',payer_id) END
        ORDER BY closed_at NULLS LAST, cycle_id, payer_id
      ), '[]'::jsonb) AS parts, ${amountCents}::integer - coalesce(sum(cents),0) AS remainder
      FROM allocated WHERE cents > 0
    )
    SELECT parts || CASE WHEN remainder > 0 THEN jsonb_build_array(
      jsonb_build_object('cycleId',NULL,'cents',remainder)) ELSE '[]'::jsonb END FROM split
  )`;
}

export async function balanceDueParts(db: Db, memberId: string, amountCents: number): Promise<BalancePart[]> {
  const { rows } = await db.execute<{ parts: BalancePart[] }>(sql`SELECT ${balancePartsSql(memberId, amountCents)} AS parts`);
  return rows[0].parts;
}

// A paid Checkout Session of an amount due (payments.kind = 'balance').
export type BalanceCreditAction = {
  kind: "balance_credit";
  paymentId: string;
  sessionId: string;
  amountCents: number;
  currency: string;
  paymentIntentId: string | null;
};

// The split is worked out when the money lands, from the debts as they are
// then (a correction or a new settlement may have moved them since the
// Checkout opened). Lock both accounts, then check the split in a fresh
// snapshot before the guarded payment update and a
// balance_payment row per part. A row closed as failed or expired whose
// session was paid anyway is credited too (no order hangs on it); a replayed
// event finds the payment already credited and writes nothing.
export async function applyBalanceCredit(a: BalanceCreditAction): Promise<void> {
  const db = getDb();
  const { rows: found } = await db.execute<{ member_id: string }>(sql`
    SELECT balance_after_transfer(member_id,created_at) AS member_id FROM payments WHERE payment_id = ${a.paymentId} AND kind = 'balance'`);
  const owner = found[0]?.member_id;
  const parts = owner ? await balanceDueParts(db, owner, a.amountCents) : [];
  if (!owner) return;
  const lock = db.execute(sql`
    SELECT member_id FROM members
    WHERE member_id IN (${owner}, (SELECT member_id FROM payments WHERE payment_id = ${a.paymentId}))
    ORDER BY member_id FOR UPDATE`);
  // A concurrent handoff or a reallocation invalidates the snapshot. Abort
  // for redelivery, rather than acknowledging the event as a mismatch.
  const guard = db.execute(sql`
    SELECT 1 / CASE WHEN balance_after_transfer(member_id,created_at) = ${owner}
      AND ${balancePartsSql(owner, a.amountCents)} = ${JSON.stringify(parts)}::jsonb
      THEN 1 ELSE 0 END
    FROM payments WHERE payment_id = ${a.paymentId} AND kind = 'balance'
      AND status IN ('pending','failed','expired')`);
  const credit = db.execute<{ member_id: string }>(sql`
    WITH upd AS (
      UPDATE payments
      SET status = 'succeeded',
          checkout_session_id = ${a.sessionId},
          payment_intent_id = coalesce(${a.paymentIntentId}, payment_intent_id),
          order_snapshot = ${JSON.stringify({ parts })}::jsonb,
          updated_at = now()
      WHERE payment_id = ${a.paymentId}
        AND status IN ('pending', 'failed', 'expired')
        AND kind = 'balance'
        AND (checkout_session_id IS NULL OR checkout_session_id = ${a.sessionId})
        AND amount_cents = ${a.amountCents}
        AND currency = ${a.currency}
        AND NOT EXISTS (SELECT 1 FROM ledger_entries WHERE payment_id = ${a.paymentId} AND type = 'balance_payment')
      RETURNING payment_id, member_id, created_at
    )
    INSERT INTO ledger_entries
      (entry_id, member_id, entry_date, type, amount, cycle_id, note, created_by, created_at, payment_id, order_source)
    SELECT 'led_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12), ${responsibleAccount(sql`upd.member_id`, sql`p."cycleId"`, sql`upd.created_at`)}, now(),
           'balance_payment', p.cents::numeric / 100, p."cycleId", ${t.ledger.balancePayment}, 'stripe', now(),
           upd.payment_id, p.payer
    FROM upd, jsonb_to_recordset(${JSON.stringify(parts)}::jsonb) AS p("cycleId" text, cents integer, payer text)
    RETURNING member_id`);
  const [, , { rows }] = await db.batch([lock, guard, credit]);
  const memberId = rows[0]?.member_id;
  if (!memberId) {
    const { rows: existing } = await db.execute<{ status: string; amount_cents: number; currency: string }>(
      sql`SELECT status, amount_cents, currency FROM payments WHERE payment_id = ${a.paymentId}`,
    );
    if (existing[0]?.status === "pending" || existing[0]?.status === "failed" || existing[0]?.status === "expired") {
      reportError("stripe balance payment", new Error("paid session does not match its payment row"), {
        paymentId: a.paymentId,
      });
      await audit(db, "stripe_balance_mismatch", a.paymentId, { action: a, row: existing[0] });
    }
    return;
  }
  try {
    await audit(db, "stripe_balance_payment", a.paymentId, { amountCents: a.amountCents });
    const amount = formatMoney(a.amountCents / 100);
    await notifyMember(db, memberId, "balance_paid", t.notificationsServer.balancePaidTitle, () =>
      t.notificationsServer.balancePaidBody(amount),
      undefined,
      (balance) => [`${t.notificationsServer.facts.paid}: ${amount}`, `${t.notificationsServer.facts.newBalance}: ${balance}`],
    );
  } catch (e) {
    // The credit is committed: never answer 500 for a notice.
    reportError("stripe balance payment notices", e, { paymentId: a.paymentId });
  }
}
