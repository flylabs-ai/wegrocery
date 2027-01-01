import { sql } from "drizzle-orm";
import { t } from "@/lib/i18n";
import { formatMoney } from "@/lib/i18n/format";
import { dispatchWithBodies } from "@/lib/notifications/dispatch";
import { sendClosingMail } from "./settlement-mail";
import { reportError } from "@/lib/observability";
import type { Db } from "./effects";
import { balanceExcessSql, cycleSettlementSql } from "./settlement-sql";
import { orderPartCents } from "./order-payment";
import { sendRequestedRefund, type RefundApi } from "./refund-request";
import { planMemberSettlement, type SettlementPayment, type SettlementPlan } from "./settlement";

// The database side of "Chiudi i conti" (lib/payments/settlement.ts has the
// rules): read each member's cycle net, write the refund requests and the
// write-offs in one guarded batch, then send the refunds to Stripe within a
// time budget. Running it again is always safe: what was asked for counts as
// already on its way, and a written-off cycle nets to zero.

export type MemberSettlement = {
  payer: string;
  memberId: string;
  fullName: string;
  netCents: number;
  requestedCents: number;
  plan: SettlementPlan;
};

export type SettlementPreview = {
  cycle: { cycleId: string; title: string; status: string; paymentMode: string; settledAt: Date | null };
  members: MemberSettlement[];
  // app_settings.card_settles_wallet: shortfalls are carried, never written off.
  carryShortfall: boolean;
  // net:requested per member, compared inside the batch.
  snapshot: Record<string, string>;
};

type MemberRow = { payer: string; member_id: string; full_name: string; pays_offline: boolean; net: number; requested: number };
type PaymentRow = {
  payment_id: string;
  member_id: string;
  created_at: Date;
  amount_cents: number;
  balance_cents: number;
  refunded_cents: number;
  requested: number;
  failed: boolean;
};

function memberNetsSql(cycleId: string) {
  return sql`
    SELECT x.payer, m.member_id, m.full_name, m.pays_offline,
      coalesce(pos.net_cents,0)::integer AS net,
      coalesce((SELECT sum(r.amount_cents) FROM refunds r
                WHERE r.member_id=x.payer AND r.cycle_id=${cycleId} AND r.status='requested'),0)::integer AS requested
    FROM (SELECT payer_id AS payer FROM cycle_positions WHERE cycle_id=${cycleId}
          UNION SELECT member_id FROM payments WHERE cycle_id=${cycleId}) x
    LEFT JOIN cycle_positions pos ON pos.payer_id=x.payer AND pos.cycle_id=${cycleId}
    JOIN members m ON m.member_id=coalesce(pos.account_id,x.payer)`;
}

// `carryShortfall` is read from app_settings unless given (tests).
export async function previewSettlement(
  db: Db,
  cycleId: string,
  opts: { carryShortfall?: boolean } = {},
): Promise<SettlementPreview> {
  const { rows: cycles } = await db.execute<{
    cycle_id: string;
    title: string;
    status: string;
    payment_mode: string;
    settled_at: Date | null;
  }>(sql`SELECT cycle_id, title, status, payment_mode, settled_at FROM order_cycles WHERE cycle_id = ${cycleId}`);
  const c = cycles[0];
  if (!c) throw new Error(`cycle ${cycleId} not found`);
  const [{ rows: memberRows }, { rows: paymentRows }, { rows: settingRows }] = await Promise.all([
    db.execute<MemberRow>(memberNetsSql(cycleId)),
    db.execute<PaymentRow>(sql`
      SELECT p.payment_id, p.member_id, p.created_at, p.amount_cents, p.balance_cents, p.refunded_cents,
        coalesce((SELECT sum(r.amount_cents) FROM refunds r
                  WHERE r.payment_id = p.payment_id AND r.status = 'requested'), 0)::integer AS requested,
        EXISTS (SELECT 1 FROM refunds r WHERE r.payment_id = p.payment_id AND r.status IN ('failed', 'canceled')) AS failed
      FROM payments p
      WHERE p.cycle_id = ${cycleId} AND p.kind = 'order'
        AND p.status IN ('succeeded', 'partially_refunded', 'refunded')`),
    db.execute<{ card_settles_wallet: boolean }>(sql`SELECT card_settles_wallet FROM app_settings WHERE id = 1`),
  ]);
  const carryShortfall = opts.carryShortfall ?? settingRows[0]?.card_settles_wallet ?? false;
  const paymentsByMember = new Map<string, SettlementPayment[]>();
  for (const p of paymentRows) {
    const list = paymentsByMember.get(p.member_id) ?? [];
    list.push({
      paymentId: p.payment_id,
      createdAt: new Date(p.created_at),
      // A payment whose refund failed takes no card refund again: what it
      // still holds goes back by bank transfer from Cassa (lib/payments/
      // settlement-sql.ts says the same for the status and the nightly check).
      // The wallet debt a payment paid never goes back to the card.
      amountCents: p.failed ? p.refunded_cents + p.requested : orderPartCents({ amountCents: p.amount_cents, balanceCents: p.balance_cents }),
      refundedCents: p.refunded_cents,
      requestedCents: p.requested,
    });
    paymentsByMember.set(p.member_id, list);
  }
  const members = memberRows
    .map((m) => ({
      payer: m.payer,
      memberId: m.member_id,
      fullName: m.full_name,
      netCents: m.net,
      requestedCents: m.requested,
      plan: planMemberSettlement({
        memberId: m.member_id,
        netCents: m.net,
        requestedCents: m.requested,
        paysOffline: m.pays_offline,
        payments: paymentsByMember.get(m.payer) ?? [],
        carryShortfall,
      }),
    }))
    .sort((a, b) => a.fullName.localeCompare(b.fullName));
  return {
    cycle: { cycleId: c.cycle_id, title: c.title, status: c.status, paymentMode: c.payment_mode, settledAt: c.settled_at },
    members,
    carryShortfall,
    snapshot: Object.fromEntries(memberRows.map((m) => [m.payer, `${m.member_id}:${m.net}:${m.requested}`])),
  };
}

function isGuardError(e: unknown): boolean {
  return e instanceof Error && /22012|division by zero/i.test(e.message);
}

export type SettleResult = {
  status: "settled" | "refunds_pending";
  refundsSent: number;
  refundsWaiting: number;
  writeOffs: number;
  due: number;
  excessCents: number;
};

export async function settleCycle(
  db: Db,
  cycleId: string,
  opts: { by: string; stripe: RefundApi | null; budgetMs?: number; carryShortfall?: boolean },
): Promise<SettleResult> {
  let preview: SettlementPreview | null = null;
  let writeOffs = 0;
  let previousClose: string | null = null;
  for (let attempt = 0; attempt < 3 && preview === null; attempt++) {
    const p = await previewSettlement(db, cycleId, { carryShortfall: opts.carryShortfall });
    if (p.cycle.paymentMode !== "per_order" || (p.cycle.status !== "closed" && p.cycle.status !== "cancelled")) {
      throw new Error(`cycle ${cycleId} is not closed or is not paid per order`);
    }
    const statements = [
      db.execute(sql`SELECT settled_at::text AS previous_close FROM order_cycles WHERE cycle_id = ${cycleId} FOR UPDATE`),
      db.execute(sql`
        SELECT 1 / (CASE WHEN
          (SELECT status FROM order_cycles WHERE cycle_id = ${cycleId}) IN ('closed', 'cancelled')
          AND (SELECT coalesce(jsonb_object_agg(n.payer, n.member_id || ':' || n.net || ':' || n.requested), '{}'::jsonb)
               FROM (${memberNetsSql(cycleId)}) n) = ${JSON.stringify(p.snapshot)}::jsonb
        THEN 1 ELSE 0 END) AS settle_guard`),
    ];
    let w = 0;
    for (const m of p.members) {
      if (m.plan.kind === "refund") {
        for (const r of m.plan.refunds) {
          statements.push(
            db.execute(sql`
              INSERT INTO refunds
                (refund_id, payment_id, member_id, cycle_id, amount_cents, status, reason, stripe_refund_id,
                 created_by, created_at, updated_at)
              SELECT 'settle_' || ${r.paymentId} || '_' || (
                       SELECT count(*) + 1 FROM refunds r WHERE r.payment_id = ${r.paymentId} AND ${cycleSettlementSql}),
                     ${r.paymentId}, (SELECT member_id FROM payments WHERE payment_id = ${r.paymentId}), ${cycleId}, ${r.amountCents}, 'requested', 'settlement', NULL,
                     ${opts.by}, now(), now()`),
          );
        }
      }
      if (m.plan.kind === "writeOff") {
        w++;
        statements.push(
          db.execute(sql`
            INSERT INTO ledger_entries (entry_id, member_id, entry_date, type, amount, cycle_id, order_source, note, created_by, created_at)
            VALUES (${`led_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`}, ${m.memberId}, now(), 'correction',
                    ${m.plan.cents}::numeric / 100, ${cycleId}, ${m.payer}, ${t.ledger.writeOff}, ${opts.by}, now())`),
        );
      }
    }
    statements.push(db.execute(sql`UPDATE order_cycles SET settled_at = now() WHERE cycle_id = ${cycleId}`));
    try {
      const [locked] = await db.batch(statements as [(typeof statements)[number], ...(typeof statements)[number][]]);
      previousClose = locked.rows[0].previous_close as string | null;
      preview = p;
      writeOffs = w;
    } catch (e) {
      if (!isGuardError(e)) throw e;
      // Something moved on the cycle meanwhile: read it again.
    }
  }
  if (!preview) throw new Error(`cycle ${cycleId} kept changing during the settlement`);

  // Every settlement refund of the cycle still waiting, this run's and any a
  // previous run could not send.
  const started = Date.now();
  const budget = opts.budgetMs ?? 240_000;
  const { rows: waiting } = await db.execute<{ refund_id: string }>(sql`
    SELECT refund_id FROM refunds r WHERE cycle_id = ${cycleId} AND ${cycleSettlementSql} AND status = 'requested'
    ORDER BY created_at, refund_id`);
  let sent = 0;
  let left = 0;
  for (const { refund_id } of waiting) {
    if (Date.now() - started > budget) {
      left++;
      continue;
    }
    try {
      const result = await sendRequestedRefund(refund_id, opts.stripe);
      if (result === "sent") sent++;
      else if (result === "retry") left++;
    } catch (e) {
      reportError("settlement refund", e, { refundId: refund_id });
      left++;
    }
  }

  const due = preview.members.filter((m) => m.plan.kind === "due");
  try {
    await notifySettlement(db, cycleId, preview.cycle.title, due, preview.carryShortfall, previousClose, preview.cycle.status === "closed");
  } catch (e) {
    reportError("settlement notices", e, { cycleId });
  }

  return {
    status: left > 0 ? "refunds_pending" : "settled",
    refundsSent: sent,
    refundsWaiting: left,
    writeOffs,
    due: due.length,
    excessCents: preview.members.reduce((s, m) => s + (m.plan.kind === "refund" ? m.plan.excessCents : 0), 0),
  };
}

// Each member who owes money hears it once per cycle and amount.
async function notifySettlement(
  db: Db, cycleId: string, title: string, due: MemberSettlement[], carried: boolean,
  previousClose: string | null, closed: boolean,
) {
  const totals = new Map<string, number>();
  for (const m of due) {
    if (m.plan.kind === "due") totals.set(m.memberId, (totals.get(m.memberId) ?? 0) + m.plan.dueCents);
  }
  const bodyFor = (cents: number) => {
    const amount = formatMoney(cents / 100);
    return carried
      ? t.notificationsServer.settlementDueCarriedBody(title, amount)
      : t.notificationsServer.settlementDueBody(title, amount);
  };
  if (totals.size) {
    const href = `/ricarica?cycleId=${cycleId}`;
    const { rows: told } = await db.execute<{ member_id: string; body: string }>(sql`
      SELECT member_id, body FROM notifications WHERE type = 'settlement_due' AND href = ${href}`);
    const items = [...totals].map(([memberId, cents]) => ({
      memberId, body: bodyFor(cents), href, title: t.notificationsServer.settlementDueTitle,
    })).filter((item) => !told.some((r) => r.member_id === item.memberId && r.body === item.body));
    // A previous release had no email claims. Do not replay old amounts,
    // including for people who had disabled app notices.
    if (previousClose) {
      const { rows } = await db.execute<{ account_id: string }>(sql`
        SELECT DISTINCT p.account_id FROM ledger_entries l JOIN cycle_positions p
          ON p.cycle_id = l.cycle_id AND p.payer_id = coalesce(l.order_source,l.member_id)
        WHERE l.cycle_id = ${cycleId} AND l.created_at > ${previousClose}::timestamptz`);
      const changed = new Set(rows.map((r) => r.account_id));
      for (const id of totals.keys()) {
        if (!changed.has(id) || !items.some((item) => item.memberId === id)) totals.delete(id);
      }
    }
    try {
      await dispatchWithBodies(db, items, "settlement_due");
    } catch (error) {
      reportError("settlement app notices", error, { cycleId });
    }
  }
  await sendClosingMail(db, cycleId, title, closed && !previousClose, totals, bodyFor);
}

// Where a closed pay-per-order cycle stands, as Admin → Ciclo shows it.
// A member's unpaid amount due does not count: it is theirs to pay.
export type SettlementStatus = "to_settle" | "refunds_pending" | "settled" | "needs_update" | "refund_failed";

export async function getSettlementStatus(db: Db, cycleId: string): Promise<SettlementStatus> {
  const [preview, { rows }] = await Promise.all([
    previewSettlement(db, cycleId),
    // A refund Stripe rejected or canceled shows until the admin runs Chiudi i conti again (which
    // moves settled_at past it): the money then goes back from Cassa.
    db.execute<{ waiting: number; failed: number }>(sql`
      SELECT count(*) FILTER (WHERE ${cycleSettlementSql} AND status IN ('requested', 'pending'))::integer AS waiting,
             count(*) FILTER (WHERE status IN ('failed', 'canceled') AND (
               (c.settled_at IS NULL AND NOT ${balanceExcessSql}) OR updated_at > c.settled_at
             ))::integer
               AS failed
      FROM refunds r, (SELECT settled_at FROM order_cycles WHERE cycle_id = ${cycleId}) c
      WHERE cycle_id = ${cycleId}`),
  ]);
  // Money the card payments can still take back. What goes beyond them is
  // given back in Cassa, outside the cycle, so it never reopens it.
  const owedBack = preview.members.some((m) => m.plan.kind === "refund" && m.plan.refunds.length > 0);
  const toWriteOff = preview.members.some((m) => m.plan.kind === "writeOff");
  if ((rows[0]?.failed ?? 0) > 0) return "refund_failed";
  if (preview.cycle.settledAt === null) return "to_settle";
  if ((rows[0]?.waiting ?? 0) > 0) return "refunds_pending";
  if (owedBack || toWriteOff) return "needs_update";
  return "settled";
}
