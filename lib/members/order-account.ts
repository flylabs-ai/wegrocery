import { sql, type SQL } from "drizzle-orm";
import type { getDb } from "@/lib/db/client";

// Each transfer and its audit are committed together by mergeMembers. Both
// sides of member_merge have a counterpart and either side may be negative.
// The audit identifies the direction, even when zero means no pair exists.
// Follow only the FIRST outgoing event after each handoff. Leaving doesn't
// move a balance back. Timestamps advance even when A later joins B again.
export function responsibleAccount(person: SQL, cycle: SQL, since?: SQL): SQL {
  const start = since ?? sql`coalesce(
    (select min(charge.created_at) from ledger_entries charge
      where charge.member_id = ${person} and charge.cycle_id = ${cycle} and charge.type = 'order_charge'),
    (select oc.closed_at from order_cycles oc where oc.cycle_id = ${cycle}), now())`;
  return sql`(
    with recursive ownership(account_id, moved_at, depth) as (
      select ${person}::text, ${start}, 0
      union all
      select step.destination, step.at_time, chain.depth + 1
      from ownership chain
      cross join lateral (
        select coalesce(incoming.member_id, a.entity_id) as destination, a.created_at as at_time
        from audit_log a
        left join ledger_entries outgoing on outgoing.member_id = chain.account_id
          and outgoing.type = 'member_merge' and outgoing.created_at = a.created_at
        left join ledger_entries incoming on incoming.entry_id = outgoing.counterpart
          and incoming.counterpart = outgoing.entry_id and incoming.member_id = a.entity_id
          and incoming.type = 'member_merge' and incoming.amount = -outgoing.amount
        where a.action in ('join_family', 'merge_member') and a.entity_type = 'member'
          and a.created_at > chain.moved_at
          and a.payload_json::jsonb #>> '{absorbed,memberId}' = chain.account_id
        order by a.created_at, a.audit_id limit 1
      ) step
    )
    select coalesce(dest.household_of, dest.merged_into, dest.member_id)
    from ownership chain join members dest on dest.member_id = chain.account_id
    order by chain.depth desc limit 1
  )`;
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
    insert into ledger_entries(entry_id,member_id,entry_date,type,amount,cycle_id,note,created_by,created_at)
    select 'led_' || gen_random_uuid(), id, now(), 'correction', sum(cents)/100, ${cycleId}, ${note}, ${admin}, now()
    from (values ${sql.join(rows,sql`,`)}) as delta(id,cents)
    group by id having sum(cents) <> 0
  `)] : [];
}
