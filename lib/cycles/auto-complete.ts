// Completing a card cycle by itself (app/api/cron/open-cycles, once a day):
// only when nothing is left to decide. Its accounts are settled with no refund
// on its way or failed, every member with an order has a pickup marked, and
// AUTO_COMPLETE_DAYS have passed since the last pickup, planned or marked. It
// rests on recorded pickups, never on age alone, so a group that marks none
// sees no change. A wallet cycle still takes weighings until it is completed,
// and a cycle an admin reopened for corrections is theirs to complete: both
// only get the suggestion in "Da fare ora". No ledger row, no notice.

import { sql } from "drizzle-orm";
import type { getDb } from "@/lib/db/client";
import { getSettlementStatus } from "@/lib/payments/settlement-store";

type Db = ReturnType<typeof getDb>;

export const AUTO_COMPLETE_DAYS = 7;

/** Who signs the audit row of an automatic completion. */
export const AUTO_COMPLETE_ACTOR = "system:auto-complete";

const ready = (now: Date) => sql`
  c.status = 'closed' AND c.completed_at IS NULL AND NOT c.delivery_legacy
  AND c.payment_mode = 'per_order' AND c.settled_at IS NOT NULL
  AND EXISTS (SELECT 1 FROM orders o WHERE o.cycle_id = c.cycle_id)
  AND NOT EXISTS (
    SELECT 1 FROM orders o WHERE o.cycle_id = c.cycle_id AND NOT EXISTS (
      SELECT 1 FROM cycle_pickups p WHERE p.cycle_id = o.cycle_id AND p.member_id = o.member_id))
  AND greatest(c.pickup_date, c.pickup_2_date, (SELECT max(p.picked_up_at) FROM cycle_pickups p WHERE p.cycle_id = c.cycle_id))
      <= ${now.toISOString()}::timestamptz - make_interval(days => ${AUTO_COMPLETE_DAYS})
  AND NOT EXISTS (SELECT 1 FROM refunds r WHERE r.cycle_id = c.cycle_id AND r.status IN ('requested', 'pending'))
  AND NOT EXISTS (SELECT 1 FROM audit_log a WHERE a.entity_type = 'cycle' AND a.entity_id = c.cycle_id
                  AND a.action = 'cycle_delivery_reopen')`;

/** Completes every card cycle with nothing left to do. Returns the ids completed. */
export async function completeReadyCycles(db: Db, now: Date): Promise<string[]> {
  const { rows } = await db.execute<{ cycle_id: string }>(sql`
    SELECT c.cycle_id FROM order_cycles c WHERE ${ready(now)} ORDER BY c.closed_at`);
  const completed: string[] = [];
  for (const { cycle_id: cycleId } of rows) {
    // A correction after the settlement, or a refund that failed, is an admin's to handle.
    if ((await getSettlementStatus(db, cycleId)) !== "settled") continue;
    const { rows: done } = await db.execute(sql`
      WITH changed AS (
        UPDATE order_cycles c
        SET delivery_verified_at = COALESCE(c.delivery_verified_at, now()), completed_at = now()
        WHERE c.cycle_id = ${cycleId} AND ${ready(now)}
        RETURNING c.cycle_id
      )
      INSERT INTO audit_log (audit_id, user_email, action, entity_type, entity_id, payload_json, created_at)
      SELECT gen_random_uuid()::text, ${AUTO_COMPLETE_ACTOR}, 'cycle_auto_completed', 'cycle', cycle_id,
        ${JSON.stringify({ days: AUTO_COMPLETE_DAYS })}, now()
      FROM changed RETURNING entity_id`);
    if (done.length > 0) completed.push(cycleId);
  }
  return completed;
}
