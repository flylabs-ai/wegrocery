// The public demo is one database for every visitor, so whoever starts the
// guided tour may find that someone else closed the cycle it orders in, or
// ordered as the same member. Each step asks here for its page first: what
// the step needs is put back, and nothing a visitor may be using is touched.
// Called only under DEMO_MODE (lib/demo/actions.ts); the full reset is still
// the nightly one (scripts/seed-demo.ts).
import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { DEMO_LOGIN_EMAILS } from "@/lib/auth/plugins";
import type { getDb } from "@/lib/db/client";
import { members, orderCycles, orderDrafts, orders, products, suppliers } from "@/lib/db/schema";
import { DEMO_OTHERS, DEMO_SUPPLIERS, demoEmail, type DemoLocale, type SupplierKey } from "./data";
import { openCycleRows } from "./open-cycle";
import { DEMO_DELIVERY_CYCLE_ID, DEMO_OPEN_CYCLE_ID, TOUR_STEPS, tourHref } from "./tour";

type Db = ReturnType<typeof getDb>;

/** An order younger than this may belong to a visitor still on the tour. */
export const TOUR_ORDER_KEPT_MINUTES = 10;

const generation = (cycleId: string) => Number(cycleId.slice(DEMO_OPEN_CYCLE_ID.length + 1) || 1);

/** The page of one step, with what it shows back in place. */
export async function prepareTourStep(db: Db, step: number, lang: DemoLocale, now: Date): Promise<string> {
  await restoreProfiles(db);
  const { href } = TOUR_STEPS[step];
  if (step === 0) return tourHref(href, await orderableCycle(db, lang, now));
  if (href.includes(DEMO_OPEN_CYCLE_ID)) return tourHref(href, (await tourCycles(db))[0]?.cycleId ?? DEMO_OPEN_CYCLE_ID);
  if (href.includes(DEMO_DELIVERY_CYCLE_ID)) return tourHref(href, await closedCycle(db));
  return href;
}

// A visitor who enters as admin can switch either profile off, or change its role.
async function restoreProfiles(db: Db): Promise<void> {
  for (const [email, role] of [[DEMO_LOGIN_EMAILS.admin, "admin"], [DEMO_LOGIN_EMAILS.user, "utenti"]]) {
    await db
      .update(members)
      .set({ active: true, role })
      .where(and(eq(members.email, email), sql`(NOT ${members.active} OR ${members.role} <> ${role})`));
  }
}

/** The cycles the tour has ordered in since the last reset, newest first. */
async function tourCycles(db: Db) {
  const rows = await db
    .select({
      cycleId: orderCycles.cycleId,
      // Column names in full: in a select list Drizzle drops the table's name.
      usable: sql<boolean>`order_cycles.status = 'open' AND order_cycles.access_level = 'utenti'
        AND order_cycles.payment_mode = 'wallet' AND order_cycles.order_close_at > now()
        AND EXISTS (SELECT 1 FROM products p WHERE p.cycle_id = order_cycles.cycle_id AND p.active)`,
    })
    .from(orderCycles)
    .where(sql`${orderCycles.cycleId} ~ ${`^${DEMO_OPEN_CYCLE_ID}(_[0-9]+)?$`}`);
  return rows.sort((a, b) => generation(b.cycleId) - generation(a.cycleId));
}

async function orderableCycle(db: Db, lang: DemoLocale, now: Date): Promise<string> {
  const cycles = await tourCycles(db);
  const usable = cycles.find((c) => c.usable);
  if (usable) {
    await clearOldOrder(db, usable.cycleId);
    return usable.cycleId;
  }
  // A closed cycle stays closed, with its charges: the ledger only grows.
  const next = cycles.length ? generation(cycles[0].cycleId) + 1 : 1;
  const cycleId = next === 1 ? DEMO_OPEN_CYCLE_ID : `${DEMO_OPEN_CYCLE_ID}_${next}`;
  const emails = [DEMO_LOGIN_EMAILS.admin, DEMO_LOGIN_EMAILS.user, ...DEMO_OTHERS.map((m) => demoEmail(m.name[lang]))];
  const [people, producers] = await Promise.all([
    db.select({ id: members.memberId, email: members.email }).from(members).where(inArray(members.email, emails)),
    db.select({ id: suppliers.supplierId, name: suppliers.name }).from(suppliers),
  ]);
  const supplierIds: Partial<Record<SupplierKey, string>> = {};
  for (const key of Object.keys(DEMO_SUPPLIERS) as SupplierKey[]) {
    supplierIds[key] = producers.find((s) => s.name === DEMO_SUPPLIERS[key].name[lang])?.id;
  }
  const memberIds = emails.map((e) => people.find((p) => p.email === e)?.id ?? null);
  const rows = openCycleRows({ cycleId, lang, now, memberIds, supplierIds });
  await db.batch([
    db.insert(orderCycles).values(rows.cycle).onConflictDoNothing(),
    db.insert(products).values(rows.products).onConflictDoNothing(),
    ...(rows.orders.length ? [db.insert(orders).values(rows.orders).onConflictDoNothing()] : []),
  ]);
  return cycleId;
}

/** The last visitor's order, once they have surely gone: an open cycle has charged nothing yet. */
async function clearOldOrder(db: Db, cycleId: string): Promise<void> {
  const mine = sql`(SELECT ${members.memberId} FROM ${members} WHERE ${members.email} = ${DEMO_LOGIN_EMAILS.user})`;
  const since = sql`now() - make_interval(mins => ${TOUR_ORDER_KEPT_MINUTES})`;
  const recent = sql`EXISTS (SELECT 1 FROM orders o WHERE o.cycle_id = ${cycleId} AND o.member_id = ${mine} AND o.updated_at > ${since})
    OR EXISTS (SELECT 1 FROM order_drafts d WHERE d.cycle_id = ${cycleId} AND d.member_id = ${mine} AND d.updated_at > ${since})`;
  const stillOpen = sql`EXISTS (SELECT 1 FROM order_cycles c WHERE c.cycle_id = ${cycleId} AND c.status = 'open')`;
  await db.batch([
    db.delete(orders).where(and(eq(orders.cycleId, cycleId), sql`${orders.memberId} = ${mine}`, stillOpen, sql`NOT (${recent})`)),
    db.delete(orderDrafts).where(and(eq(orderDrafts.cycleId, cycleId), sql`${orderDrafts.memberId} = ${mine}`, sql`NOT (${recent})`)),
  ]);
}

/** The closed cycle whose summary the tour shows; if it was cancelled, the latest closed one with a single supplier. */
async function closedCycle(db: Db): Promise<string> {
  const [row] = await db
    .select({ cycleId: orderCycles.cycleId })
    .from(orderCycles)
    .where(and(eq(orderCycles.status, "closed"), isNotNull(orderCycles.supplierId)))
    .orderBy(desc(eq(orderCycles.cycleId, DEMO_DELIVERY_CYCLE_ID)), desc(orderCycles.closedAt))
    .limit(1);
  return row?.cycleId ?? DEMO_DELIVERY_CYCLE_ID;
}
