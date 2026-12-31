import { sql, type SQL } from "drizzle-orm";

// One definition, shared by the settlement status, the consolidated balance,
// the mode switch and the nightly check, of "a settlement still has to send
// money back to this member's card on this cycle". Plain SQL only, so the
// invariants script can import it.

// The member's cycle net minus the refunds asked for and not yet in the
// ledger, in cents.
export function cycleLeftoverCentsSql(member: SQL, cycle: SQL): SQL {
  return sql`(
    coalesce((SELECT l2.net_cents FROM cycle_positions l2
              WHERE l2.payer_id = ${member} AND l2.cycle_id = ${cycle}), 0)
    - coalesce((SELECT sum(r2.amount_cents) FROM refunds r2
                WHERE r2.member_id = ${member} AND r2.cycle_id = ${cycle} AND r2.status = 'requested'), 0))`;
}

// What the member's card payments on the cycle can still give back: paid
// (without the wallet debt a payment paid), minus refunded, minus asked for. A payment whose refund failed is left out:
// that money goes back by bank transfer from Cassa, never to the card again.
export function cardRefundableCentsSql(member: SQL, cycle: SQL): SQL {
  return sql`coalesce((
    SELECT sum(p2.amount_cents - p2.balance_cents - p2.refunded_cents - coalesce((
      SELECT sum(r3.amount_cents) FROM refunds r3 WHERE r3.payment_id = p2.payment_id AND r3.status = 'requested'), 0))
    FROM payments p2
    WHERE p2.cycle_id = ${cycle} AND p2.member_id = ${member} AND p2.kind = 'order'
      AND p2.status IN ('succeeded', 'partially_refunded')
      AND NOT EXISTS (SELECT 1 FROM refunds r4 WHERE r4.payment_id = p2.payment_id AND r4.status IN ('failed', 'canceled'))), 0)`;
}

// True when a settlement run would still refund the member's card.
export function owedBackToCardSql(member: SQL, cycle: SQL): SQL {
  return sql`(${cycleLeftoverCentsSql(member, cycle)} > 0 AND ${cardRefundableCentsSql(member, cycle)} > 0)`;
}

// Subtract each unsettled position once from the current holder's raw
// balance. Requested refunds reserve money even before the webhook posts.
export function walletReserves(member?: SQL): SQL {
  return sql`
    SELECT pos.account_id AS member_id,
      CASE WHEN c.settled_at IS NULL OR
        (pos.net_cents > 0 AND ${owedBackToCardSql(sql`pos.payer_id`,sql`pos.cycle_id`)})
      THEN pos.net_cents ELSE 0 END AS cents
    FROM cycle_positions pos JOIN order_cycles c ON c.cycle_id=pos.cycle_id
    WHERE c.payment_mode='per_order' AND pos.net_cents <> 0
      ${member ? sql`AND pos.account_id=${member}` : sql``}
    UNION ALL
    SELECT coalesce(pr.account_id,r.member_id), r.amount_cents
    FROM refunds r LEFT JOIN cycle_positions pr ON pr.payer_id=r.member_id AND pr.cycle_id=r.cycle_id
    LEFT JOIN order_cycles rc ON rc.cycle_id=r.cycle_id
    WHERE r.status='requested'
      ${member ? sql`AND coalesce(pr.account_id,r.member_id)=${member}` : sql``}
      AND (rc.payment_mode IS DISTINCT FROM 'per_order' OR
        (rc.settled_at IS NOT NULL AND NOT ${owedBackToCardSql(sql`r.member_id`,sql`r.cycle_id`)}))`;
}

// Migration 0020 limits refunds.reason. The deterministic ID distinguishes
// balance_excess from cycle settlements without changing the stored enum.
// All refunds still count towards the money already returned or reserved.
export const balanceExcessSql = sql`(r.refund_id = 'excess_' || r.payment_id)`;
export const cycleSettlementSql = sql`(r.reason = 'settlement' AND NOT ${balanceExcessSql})`;
