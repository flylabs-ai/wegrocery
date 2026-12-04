// Keeps test cycles ready on the STAGING database: an open wallet cycle, two
// open card cycles (one with SEPA Direct Debit, one closing too soon for it)
// and a planned cycle of each mode. Idempotent: run it as often as you like
// (nightly from .github/workflows/demo-reset.yml). Plan in
// scripts/staging-fixtures-lib.ts.
//
// Touches only cycles whose id starts with cyc_test_, and never deletes one
// that holds a money movement. Writes straight to the database: no notice
// goes out for the new cycles (the app's cron announces the planned ones
// when they open).
//
// CI:  DATABASE_URL=$STAGING_DATABASE_URL STAGING_FIXTURES=true npx tsx scripts/staging-fixtures.ts
import { neon } from "@neondatabase/serverless";
import { planFixtures, TEST_CYCLE_PREFIX, type ExistingCycle } from "./staging-fixtures-lib";

/** Members with a real address a staging database may hold (its admins). */
const MAX_REAL_MEMBERS = 3;
/** Only the staging database has the preview login accounts (docs/operating-two-environments.md). */
const STAGING_MARKER_MEMBER = "mem_preview_admin";
const SHIPPING_PER_MEMBER = "1.50";
const CARD_FEE_PERCENT = "2.00";

if (process.env.STAGING_FIXTURES !== "true") {
  console.error("Refusing to run: STAGING_FIXTURES is not 'true'. This script writes test cycles.");
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}

const sql = neon(process.env.DATABASE_URL);
const like = `${TEST_CYCLE_PREFIX}%`;

async function assertStaging(): Promise<void> {
  const [row] = await sql`
    SELECT
      (SELECT count(*)::int FROM members WHERE email NOT ILIKE '%@example.com') AS real_members,
      (SELECT count(*)::int FROM members WHERE member_id = ${STAGING_MARKER_MEMBER}) AS marker`;
  if (row.marker !== 1 || row.real_members > MAX_REAL_MEMBERS) {
    console.error(
      `Refusing to run: this does not look like the staging database (marker ${row.marker}, real members ${row.real_members}).`,
    );
    process.exit(1);
  }
}

async function main() {
  await assertStaging();
  const now = new Date();

  const rows = await sql`
    SELECT c.cycle_id, c.status, c.order_open_at, c.order_close_at,
      (EXISTS (SELECT 1 FROM ledger_entries l WHERE l.cycle_id = c.cycle_id)
        OR EXISTS (SELECT 1 FROM payments p WHERE p.cycle_id = c.cycle_id)
        OR EXISTS (SELECT 1 FROM refunds r WHERE r.cycle_id = c.cycle_id)) AS has_money,
      (EXISTS (SELECT 1 FROM orders o WHERE o.cycle_id = c.cycle_id)
        OR EXISTS (SELECT 1 FROM order_drafts d WHERE d.cycle_id = c.cycle_id)
        OR EXISTS (SELECT 1 FROM cycle_pickups k WHERE k.cycle_id = c.cycle_id)
        OR EXISTS (SELECT 1 FROM cycle_open_alerts a WHERE a.cycle_id = c.cycle_id)) AS in_use
    FROM order_cycles c WHERE c.cycle_id LIKE ${like}`;
  const existing: ExistingCycle[] = rows.map((r) => ({
    cycleId: r.cycle_id,
    status: r.status,
    orderOpenAt: r.order_open_at ? new Date(r.order_open_at) : null,
    orderCloseAt: r.order_close_at ? new Date(r.order_close_at) : null,
    hasMoney: r.has_money,
    inUse: r.in_use,
  }));

  const plan = planFixtures(existing, now);
  const queries = [];
  for (const id of plan.remove) {
    // A cycle with money is never in plan.remove; re-checked here in the same
    // transaction so a payment arriving meanwhile makes the delete a no-op.
    for (const table of ["orders", "products", "order_cycles"] as const) {
      queries.push(sql.query(
        `DELETE FROM ${table} WHERE cycle_id = $1
           AND NOT EXISTS (SELECT 1 FROM ledger_entries l WHERE l.cycle_id = $1)
           AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.cycle_id = $1)
           AND NOT EXISTS (SELECT 1 FROM refunds r WHERE r.cycle_id = $1)`,
        [id],
      ));
    }
  }
  for (const c of plan.create) {
    const card = c.paymentMode === "per_order";
    queries.push(sql`
      INSERT INTO order_cycles (cycle_id, title, pickup_date, pickup_end_time, order_open_at, order_close_at,
        status, access_level, shipping_mode, shipping_cost_per_member, created_by, created_at,
        payment_mode, handling_fee_type, handling_fee_value, dates_tentative)
      VALUES (${c.cycleId}, ${c.title}, ${c.pickupDate.toISOString()}, '19:00', ${c.orderOpenAt.toISOString()},
        ${c.orderCloseAt.toISOString()}, ${c.status}, 'utenti', 'fixed_per_member', ${SHIPPING_PER_MEMBER},
        'system:staging-fixtures', ${now.toISOString()}, ${c.paymentMode},
        ${card ? "percent" : null}, ${card ? CARD_FEE_PERCENT : null}, ${c.datesTentative})`);
    queries.push(sql`
      INSERT INTO products (product_id, cycle_id, name, variant, format, unit, unit_price, price_per_kg,
        supplier, supplier_id, category, emoji, sort_order, active)
      SELECT ${c.cycleId} || '_' || sp.catalog_product_id, ${c.cycleId}, sp.name, sp.variant, sp.format, sp.unit,
        sp.unit_price, sp.price_per_kg, s.name, s.supplier_id, sp.category, sp.emoji,
        row_number() OVER (ORDER BY sp.catalog_product_id), true
      FROM supplier_products sp JOIN suppliers s ON s.supplier_id = sp.supplier_id
      WHERE sp.active AND sp.archived_at IS NULL AND s.active`);
  }
  if (queries.length > 0) await sql.transaction(queries);

  for (const c of plan.create) console.log(`Created ${c.cycleId}: ${c.title}`);
  for (const id of plan.remove) console.log(`Deleted ${id}`);
  for (const id of plan.keptWithMoney) {
    console.log(`::warning::${id} is past its close and holds money: close or cancel it by hand if it is in the way.`);
  }
  if (queries.length === 0) console.log("All test cycles are in place.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
