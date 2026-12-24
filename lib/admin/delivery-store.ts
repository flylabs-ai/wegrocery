import { responsibleAccount } from "@/lib/members/order-account";
import { and, eq, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { getDb } from "@/lib/db/client";
import { liveLedger } from "@/lib/db/ledger-live";
import { auditLog, ledgerEntries, notifications, orderCycles } from "@/lib/db/schema";
import type { DeliveryPlan, DeliveryState } from "./delivery";
import { deliveryNote } from "@/lib/i18n/delivery";

export type DeliveryDb = ReturnType<typeof getDb>;

function stateQuery(cycleId: string) {
  return sql`
    SELECT jsonb_build_object(
      'cycleId', c.cycle_id,
      'title', c.title,
      'status', c.status,
      'accessLevel', c.access_level,
      'paymentMode', c.payment_mode,
      'completed', c.completed_at IS NOT NULL,
      'settled', c.settled_at IS NOT NULL,
      'revision', c.xmin::text,
      'lines', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'orderLineId', o.order_line_id,
          'productId', o.product_id,
          'productName', p.name,
          'unit', p.unit,
          'memberId', account.member_id,
          'memberName', account.full_name,
          'orderedBy', m.full_name,
          'sourceId', m.member_id,
          'orderedQuantity', o.quantity,
          'unitPriceCents', (o.unit_price_snapshot * 100)::bigint,
          'orderedTotalCents', (o.line_total * 100)::bigint,
          'actualQuantity', o.actual_quantity,
          'actualTotalCents', (o.actual_line_total * 100)::bigint,
          'expectedKg', p.expected_weight_kg,
          'pricePerKg', p.price_per_kg,
          'weighedKg', o.weighed_kg,
          'revision', o.xmin::text
        ) ORDER BY o.order_line_id)
        FROM orders o
        JOIN products p ON p.product_id = o.product_id
        JOIN members m ON m.member_id = o.member_id
        JOIN members account ON account.member_id = ${responsibleAccount(sql`m.member_id`, sql`c.cycle_id`)}
        WHERE o.cycle_id = c.cycle_id
      ), '[]'::jsonb),
      'fees', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'entryId', entry_id, 'memberId', ${responsibleAccount(sql`m.member_id`, sql`c.cycle_id`)}, 'cents', (amount * 100)::bigint
        ) ORDER BY entry_id)
        FROM ledger_entries JOIN members m ON m.member_id = ledger_entries.member_id
        WHERE cycle_id = c.cycle_id AND type IN ('shipping_charge', 'handling_charge') AND ${liveLedger}
      ), '[]'::jsonb),
      'latestAdjustment', (
        SELECT jsonb_build_object('id', audit_id, 'action', action, 'payload', payload_json::jsonb,
          'accounts', (SELECT jsonb_agg(jsonb_build_object('memberId', credited.member_id,
              'memberName', credited.full_name, 'sourceId', item."sourceId", 'deltaCents', item."deltaCents")
              ORDER BY item."memberId", item."sourceId")
            FROM jsonb_to_recordset(payload_json::jsonb -> 'members') item("memberId" text, "sourceId" text, "deltaCents" bigint)
            JOIN members credited ON credited.member_id = ${responsibleAccount(sql`item."memberId"`, sql`c.cycle_id`, sql`audit_log.created_at`)}))
        FROM audit_log
        WHERE entity_id = c.cycle_id AND entity_type = 'cycle'
          AND action IN ('cycle_delivery_adjusted', 'cycle_delivery_undone')
        ORDER BY created_at DESC, audit_id DESC LIMIT 1
      )
    ) AS state
    FROM order_cycles c WHERE c.cycle_id = ${cycleId}
  `;
}

export async function readDeliveryState(db: DeliveryDb, cycleId: string): Promise<DeliveryState | null> {
  const { rows } = await db.execute<{ state: DeliveryState }>(stateQuery(cycleId));
  return rows[0]?.state ?? null;
}

export async function deliveryWasApplied(db: DeliveryDb, cycleId: string, adjustmentId: string): Promise<boolean> {
  const [entry] = await db.select({ id: auditLog.auditId }).from(auditLog).where(and(
    eq(auditLog.entityId, cycleId),
    eq(auditLog.auditId, adjustmentId),
    eq(auditLog.entityType, "cycle"),
  ));
  return Boolean(entry);
}

// The lock and guard must be separate HTTP batch statements. At Read Committed
// the guard reads a fresh SQL snapshot after any competing transaction commits.
export async function commitDelivery(
  db: DeliveryDb,
  state: DeliveryState,
  plan: DeliveryPlan,
  adjustmentId: string,
  adminEmail: string,
  noticeRows: (typeof notifications.$inferInsert)[] = [],
): Promise<boolean> {
  const now = new Date();
  const writes: BatchItem<"pg">[] = [];
  const { corrections } = plan;
  if (corrections.length > 0) {
    const note = deliveryNote(plan.undoOf ? "undone" : plan.weighing ? "weighed" : "adjusted");
    writes.push(db.insert(ledgerEntries).values(corrections.map((correction) => ({
      entryId: `led_${crypto.randomUUID().replace(/-/g, "")}`,
      memberId: correction.memberId,
      orderSource: correction.sourceId ?? null,
      entryDate: now,
      type: "correction",
      amount: (correction.deltaCents / 100).toFixed(2),
      cycleId: state.cycleId,
      note,
      createdBy: adminEmail,
      createdAt: now,
    }))));
  }
  writes.push(db.update(orderCycles).set({ deliveryVerifiedAt: null }).where(eq(orderCycles.cycleId, state.cycleId)));
  writes.push(db.insert(auditLog).values({
    auditId: adjustmentId,
    userEmail: adminEmail,
    entityType: "cycle",
    entityId: state.cycleId,
    action: plan.undoOf ? "cycle_delivery_undone" : "cycle_delivery_adjusted",
    payloadJson: sql`jsonb_build_object(
      'lineRevision', pg_current_xact_id()::xid::text,
      'changes', ${JSON.stringify(plan.changes)}::jsonb,
      'undoOf', ${plan.undoOf ?? null}::text,
      'weighing', ${plan.weighing ?? false}::boolean,
      'members', ${JSON.stringify(corrections)}::jsonb
    )::text`,
    createdAt: sql`transaction_timestamp()`,
  }));

  if (noticeRows.length > 0) writes.push(db.insert(notifications).values(noticeRows));

  const patch = plan.changes.map(({ orderLineId, after }) => ({
    id: orderLineId,
    quantity: after.actualQuantity,
    cents: after.actualTotalCents,
    kg: after.weighedKg ?? null,
  }));
  try {
    await db.batch([
      // A family join moves the balance but not closed order lines. Lock the
      // people before rechecking the account ids in the preview snapshot.
      db.execute(sql`SELECT 1 FROM members WHERE member_id IN
        (SELECT member_id FROM orders WHERE cycle_id = ${state.cycleId}
         UNION SELECT jsonb_array_elements_text(${JSON.stringify(corrections.map(c => c.memberId))}::jsonb))
        ORDER BY member_id FOR SHARE`),
      db.execute(sql`SELECT 1 FROM order_cycles WHERE cycle_id = ${state.cycleId} FOR UPDATE`),
      db.execute(sql`SELECT 1 FROM orders WHERE cycle_id = ${state.cycleId} ORDER BY order_line_id FOR UPDATE`),
      db.execute(sql`
        SELECT 1 / CASE WHEN (SELECT state FROM (${stateQuery(state.cycleId)}) delivery)
          = ${JSON.stringify(state)}::jsonb THEN 1 ELSE 0 END AS delivery_guard
      `),
      db.execute(sql`
        UPDATE orders SET actual_quantity = patch.quantity, actual_line_total = patch.cents / 100,
          weighed_kg = patch.kg,
          updated_at = ${now.toISOString()}::timestamptz
        FROM jsonb_to_recordset(${JSON.stringify(patch)}::jsonb) AS patch(id text, quantity numeric, cents numeric, kg numeric)
        WHERE orders.cycle_id = ${state.cycleId} AND orders.order_line_id = patch.id
      `),
      ...writes,
    ]);
    return true;
  } catch (error) {
    if (error instanceof Error && /22012|division by zero/i.test(error.message)) return false;
    throw error;
  }
}
