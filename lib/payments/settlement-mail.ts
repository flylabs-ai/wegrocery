import { sql } from "drizzle-orm";
import { liveLedger } from "@/lib/db/ledger-live";
import { t } from "@/lib/i18n";
import { formatMoney } from "@/lib/i18n/format";
import { dispatchWithBodies, getMemberEmails } from "@/lib/notifications/dispatch";
import { orderClosedSections } from "@/lib/notifications/money-sections";
import type { Db } from "./effects";
import { cycleSettlementSql } from "./settlement-sql";

type Cost = {
  account: string;
  products: number;
  adjustments: number;
  shipping: number;
  handling: number;
  refunded: number;
  pending: number;
};

// Aggregate charges and card refunds separately so multiple payments never
// multiply the order lines. A position follows the account after a family move.
export async function closingCosts(db: Db, cycleId: string) {
  const { rows } = await db.execute<Cost>(sql`
    WITH costs AS (
      SELECT p.account_id AS account,
        coalesce(sum(-amount * 100) FILTER (WHERE type = 'order_charge'),0)::int AS products,
        coalesce(sum(-amount * 100) FILTER (WHERE type = 'correction'),0)::int AS adjustments,
        coalesce(sum(-amount * 100) FILTER (WHERE type = 'shipping_charge'),0)::int AS shipping,
        coalesce(sum(-amount * 100) FILTER (WHERE type = 'handling_charge'),0)::int AS handling
      FROM ledger_entries JOIN cycle_positions p
        ON p.cycle_id = ledger_entries.cycle_id AND p.payer_id = coalesce(order_source, member_id)
      WHERE p.cycle_id = ${cycleId} AND NOT routing_only AND ${liveLedger}
      GROUP BY p.account_id HAVING bool_or(type = 'order_charge')
    ), cards AS (
      SELECT p.account_id AS account,
        sum(amount_cents) FILTER (WHERE status = 'succeeded') AS refunded,
        sum(amount_cents) FILTER (WHERE status IN ('requested','pending')) AS pending
      FROM refunds r JOIN cycle_positions p ON p.cycle_id = r.cycle_id AND p.payer_id = r.member_id
      WHERE r.cycle_id = ${cycleId} AND ${cycleSettlementSql}
      GROUP BY p.account_id
    )
    SELECT costs.*, coalesce(cards.refunded,0)::int AS refunded, coalesce(cards.pending,0)::int AS pending
    FROM costs LEFT JOIN cards USING (account) ORDER BY account`);
  return new Map(rows.map((row) => [row.account, row]));
}

const money = (cents: number) => formatMoney(cents / 100);

export function closingMessage(cost: Cost | undefined, dueCents: number, dueBody: string) {
  const { mail, facts, settlementDueTitle } = t.notificationsServer;
  const total = cost && cost.products + cost.adjustments + cost.shipping + cost.handling;
  const highlights: string[] = [];
  if (dueCents) highlights.push(`${facts.due}: ${money(dueCents)}`);
  if (cost?.refunded) highlights.push(`${facts.cardRefund}: ${money(cost.refunded)}`);
  if (cost?.pending) highlights.push(`${mail.pendingRefund}: ${money(cost.pending)}`);
  return {
    title: dueCents ? settlementDueTitle : mail.settled,
    body: total === undefined ? dueBody : mail.finalCost(money(total)),
    facts: highlights,
    sections: [
      ...(cost ? orderClosedSections(cost.products, cost.shipping, cost.handling, cost.adjustments) : []),
      { title: mail.next, bullets: [cost && dueBody, mail.history] },
    ],
  };
}

export async function sendClosingMail(
  db: Db, cycleId: string, title: string, firstClose: boolean,
  due: Map<string, number>, bodyFor: (cents: number) => string,
) {
  if (!firstClose && !due.size) return;
  const costs = await closingCosts(db, cycleId);
  const accounts = [...new Set([...due.keys(), ...(firstClose ? costs.keys() : [])])];
  const emails = await getMemberEmails(db, accounts);
  const items = accounts.map((memberId) => {
    const dueCents = due.get(memberId) ?? 0;
    return {
      memberId, email: emails.get(memberId), cycleTitle: title,
      settlementMail: { cycleId, dueCents },
      href: dueCents ? `/ricarica?cycleId=${cycleId}` : `/storico?cycleId=${cycleId}`,
      ...closingMessage(costs.get(memberId), dueCents, dueCents ? bodyFor(dueCents) : ""),
    };
  });
  await dispatchWithBodies(db, items, "order_closed");
}
