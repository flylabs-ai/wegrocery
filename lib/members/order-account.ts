import { sql, type SQL } from "drizzle-orm";
import type { getDb } from "@/lib/db/client";

// Transfers advance the stored account at write time. Undo and delayed
// payments follow only handoffs since that particular event. An order
// added after closing has no earlier position and uses the current account.
export function responsibleAccount(person: SQL, cycle: SQL, since?: SQL): SQL {
  if (since) return sql`balance_after_transfer(${person}, ${since})`;
  return sql`coalesce(
    (select pos.account_id from cycle_positions pos
      where pos.cycle_id = ${cycle} and pos.payer_id = ${person}),
    (select coalesce(owner.household_of,owner.merged_into,owner.member_id)
      from members owner where owner.member_id = ${person}))`;
}

type Db = ReturnType<typeof getDb>;

export async function orderAccounts(db: Db, cycleId: string, ids: string[]) {
  const result = new Map<string, string>();
  if (ids.length) {
    const { rows } = await db.execute<{ original: string; account: string }>(sql`
      select src.member_id as original, ${responsibleAccount(sql`src.member_id`, sql`${cycleId}`)} as account
      from members src where src.member_id in (${sql.join([...new Set(ids)].map(id => sql`${id}`), sql`,`)})
    `);
    for (const row of rows) result.set(row.original, row.account);
  }
  const lookup = (id: string) => {
    const account = result.get(id);
    if (!account) throw new Error("Missing order account");
    return account;
  };
  // Lock both ends, then check in a new statement (fresh snapshot after
  // waiting on a concurrent merge). Abort the batch on a changed owner.
  const locks = [...new Set([...result.keys(), ...result.values()])];
  const guards = locks.length ? [
    db.execute(sql`SELECT 1 FROM members WHERE member_id IN
      (${sql.join(locks.map(id => sql`${id}`), sql`,`)}) ORDER BY member_id FOR SHARE`),
    db.execute(sql`SELECT 1 / CASE WHEN NOT EXISTS (
      SELECT 1 FROM jsonb_each_text(${JSON.stringify(Object.fromEntries(result))}::jsonb) pair
      WHERE ${responsibleAccount(sql`pair.key`, sql`${cycleId}`)} IS DISTINCT FROM pair.value
    ) THEN 1 ELSE 0 END AS account_guard`),
  ] : [];
  return Object.assign(lookup, { guards });
}

// A reversal must name its source member (reversal_pairs). Shipping also
// needs one live share per ORIGINAL order for subsequent splits. In the same
// transaction neutralize that change on the source and post the exact delta
// to the holder. Neither the order nor the charge history changes owner.
export function routeShipping(db: Db, cycleId: string, admin: string, note: string,
  changes: { memberId: string; oldShare: number; newShare: number }[], account: (id: string) => string) {
  const rows = changes.flatMap(c => {
    const dest = account(c.memberId);
    if (dest === c.memberId) return [];
    const cents = Math.round(c.oldShare * 100) - Math.round(c.newShare * 100);
    return [sql`(${c.memberId}, ${-cents}::numeric)`, sql`(${dest}, ${cents}::numeric)`];
  });
  return rows.length ? [db.execute(sql`
    insert into ledger_entries(entry_id,member_id,entry_date,type,amount,cycle_id,note,created_by,created_at,routing_only)
    select 'led_' || gen_random_uuid(), id, now(), 'correction', sum(cents)/100, ${cycleId}, ${note}, ${admin}, now(), true
    from (values ${sql.join(rows,sql`,`)}) as delta(id,cents)
    group by id having sum(cents) <> 0
  `)] : [];
}
