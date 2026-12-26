// Seeds the DEMO database with plausible fake data. Idempotent: truncates
// everything first. Refuses to run unless DEMO_MODE=true so it can never be
// pointed at production by accident (prod never sets that variable).
//
// DEMO_LOCALE=it|en picks the language of the data (lib/demo/data.ts);
// it goes with the "locale" of the deploy's brand JSON.
//
// Local:  npm run db:seed:demo   (reads .env.demo.local)
// CI:     DATABASE_URL=$DEMO_DATABASE_URL DEMO_MODE=true npx tsx scripts/seed-demo.ts
import crypto from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import {
  appSettings,
  authUsers,
  cyclePickups,
  groupIdentity,
  ledgerEntries,
  members,
  notifications,
  orderCycles,
  orders,
  products,
  suppliers,
  supplierProducts,
} from "../lib/db/schema";
import { APP_TIME_ZONE } from "../lib/i18n/format";
import { DEMO_LOGIN_EMAILS } from "../lib/auth/plugins";
import { DEMO_DELIVERY_CYCLE_ID, DEMO_OPEN_CYCLE_ID } from "../lib/demo/tour";
import {
  DEMO_ADMIN, DEMO_CYCLES, DEMO_HABITS, DEMO_MEMBER, DEMO_OTHERS, DEMO_PRODUCTS, DEMO_SHIPPING_CENTS, DEMO_SUPPLIERS, DEMO_TEXT,
  demoBaskets, demoEmail, demoLocale, seededRandom, type SupplierKey,
} from "../lib/demo/data";
import { openCycleRows } from "../lib/demo/open-cycle";

// The times below are the group's (pickup at 18:00), whatever machine runs this.
process.env.TZ = APP_TIME_ZONE;

if (process.env.DEMO_MODE !== "true") {
  console.error("Refusing to run: DEMO_MODE is not 'true'. This script WIPES the target database.");
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}

const sql = neon(process.env.DATABASE_URL);
const db = drizzle({ client: sql });

const lang = demoLocale(process.env.DEMO_LOCALE);
const id = (prefix: string) => `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
const euros = (cents: number) => (cents / 100).toFixed(2);
const daysFromNow = (d: number, hour = 12, minute = 0) => {
  const date = new Date();
  date.setDate(date.getDate() + d);
  date.setHours(hour, minute, 0, 0);
  return date;
};

const CREATED_BY = DEMO_LOGIN_EMAILS.admin;

async function main() {
  console.log("Truncating demo tables…");
  await sql`TRUNCATE TABLE orders, order_drafts, ledger_entries, products, supplier_products,
    order_cycles, suppliers, notifications, audit_log, app_settings, members CASCADE`;

  const random = seededRandom(2026);

  // ── Members ────────────────────────────────────────────────────────
  const now = new Date();
  const mk = (fullName: string, email: string, role: string, ordersReferent = false, lastLoginAt: Date | null = null) => ({
    memberId: id("mem"),
    fullName,
    email,
    aliasEmail: null,
    role,
    ordersReferent,
    active: true,
    lastLoginAt,
    createdAt: daysFromNow(-150),
    updatedAt: now,
  });
  const demoAdmin = mk(DEMO_ADMIN[lang], DEMO_LOGIN_EMAILS.admin, "admin");
  const demoMember = mk(DEMO_MEMBER[lang], DEMO_LOGIN_EMAILS.user, "utenti");
  const others = DEMO_OTHERS.map((m) =>
    mk(
      m.name[lang],
      demoEmail(m.name[lang]),
      m.role,
      m.referent,
      m.habit ? daysFromNow(-Math.ceil((11 - m.habit) * (1 + random() * 3)), 20) : null,
    ),
  );
  const allMembers = [demoAdmin, demoMember, ...others];
  await db.insert(members).values(allMembers);
  // The two sign-in identities exist before anyone enters, so two visitors
  // arriving together right after the reset do not both try to create them.
  await db
    .insert(authUsers)
    .values([demoAdmin, demoMember].map((m) => ({ id: id("usr"), email: m.email, name: "", emailVerified: true })))
    .onConflictDoNothing();
  console.log(`Inserted ${allMembers.length} members`);

  // ── Suppliers + catalog ────────────────────────────────────────────
  const supplierIds = Object.fromEntries(Object.keys(DEMO_SUPPLIERS).map((k) => [k, id("sup")])) as Record<SupplierKey, string>;
  await db.insert(suppliers).values(
    Object.entries(DEMO_SUPPLIERS).map(([key, s]) => ({
      supplierId: supplierIds[key as SupplierKey],
      name: s.name[lang],
      macroCategory: s.category[lang],
      contactName: null,
      phone: null,
      email: s.email,
      address: null,
      notes: s.notes[lang],
      active: true,
      createdAt: daysFromNow(-150),
    })),
  );
  await db.insert(supplierProducts).values(
    DEMO_PRODUCTS.map((p) => ({
      catalogProductId: id("cat"),
      supplierId: supplierIds[p.supplier],
      name: p.name[lang],
      variant: null,
      format: p.format[lang],
      unit: p.unit[lang],
      unitPrice: p.price.toFixed(2),
      pricePerKg: null,
      notes: null,
      category: p.category[lang],
      emoji: p.emoji,
      active: true,
      createdAt: daysFromNow(-150),
      archivedAt: null,
    })),
  );
  console.log(`Inserted ${Object.keys(supplierIds).length} suppliers, ${DEMO_PRODUCTS.length} catalog products`);

  // ── Cycles, orders, ledger ─────────────────────────────────────────
  const cycleRows: (typeof orderCycles.$inferInsert)[] = [];
  const productRows: (typeof products.$inferInsert)[] = [];
  const orderRows: (typeof orders.$inferInsert)[] = [];
  const pickupRows: (typeof cyclePickups.$inferInsert)[] = [];
  const ledgerRows: (typeof ledgerEntries.$inferInsert)[] = [];
  const balance = new Map<string, number>();
  const move = (memberId: string, when: Date, type: string, cents: number, note: string, cycleId: string | null = null) => {
    balance.set(memberId, (balance.get(memberId) ?? 0) + cents);
    ledgerRows.push({
      entryId: id("led"), memberId, entryDate: when, type, amount: euros(cents), cycleId, note,
      createdBy: CREATED_BY, createdAt: when, updatedAt: null, updatedBy: null,
    });
  };
  // Everyone who orders starts with a top-up, and tops up again when the
  // balance runs low, except one member who forgets and goes into debt.
  const forgets = others[7].memberId;
  allMembers.forEach((m, i) => {
    if (DEMO_HABITS[i] > 0) move(m.memberId, daysFromNow(-115, 10), "topup", m.memberId === forgets ? 5000 : 10000, DEMO_TEXT.topup[lang]);
  });

  for (const c of DEMO_CYCLES) {
    if (c.state === "open") {
      const rows = openCycleRows({ cycleId: DEMO_OPEN_CYCLE_ID, lang, now, memberIds: allMembers.map((m) => m.memberId), supplierIds });
      cycleRows.push(rows.cycle);
      productRows.push(...rows.products);
      orderRows.push(...rows.orders);
      continue;
    }
    // Fixed, like the open one's, for the guided tour (lib/demo/tour.ts).
    const cycleId = c.state === "delivery" ? DEMO_DELIVERY_CYCLE_ID : id("cyc");
    const closed = c.state === "completed" || c.state === "delivery";
    const closeAt = daysFromNow(c.close, 22);
    cycleRows.push({
      cycleId,
      title: c.title[lang],
      pickupDate: daysFromNow(c.pickup, 18),
      pickupEndTime: "19:30",
      pickup2Date: null,
      pickup2EndTime: null,
      shippingCostPerMember: euros(DEMO_SHIPPING_CENTS),
      shippingMode: "fixed_per_member",
      shippingTotal: null,
      orderOpenAt: daysFromNow(c.open, 9),
      orderCloseAt: closeAt,
      status: closed ? "closed" : c.state,
      accessLevel: "utenti",
      notes: null,
      createdBy: CREATED_BY,
      createdAt: daysFromNow(Math.min(c.open, 0), 9),
      closedAt: closed ? closeAt : null,
      supplierExternalAt: c.state === "completed" ? closeAt : null,
      deliveryVerifiedAt: c.state === "completed" ? daysFromNow(c.pickup, 21) : null,
      completedAt: c.state === "completed" ? daysFromNow(c.pickup, 21) : null,
      supplierId: c.suppliers.length === 1 ? supplierIds[c.suppliers[0]] : null,
    });

    const items = DEMO_PRODUCTS.filter((p) => c.suppliers.includes(p.supplier));
    const itemIds = items.map(() => id("prd"));
    items.forEach((p, i) =>
      productRows.push({
        productId: itemIds[i],
        cycleId,
        name: p.name[lang],
        variant: null,
        format: p.format[lang],
        unitPrice: p.price.toFixed(2),
        pricePerKg: null,
        unit: p.unit[lang],
        supplier: DEMO_SUPPLIERS[p.supplier].name[lang],
        notes: null,
        sortOrder: i,
        active: true,
        supplierId: supplierIds[p.supplier],
        category: p.category[lang],
        emoji: p.emoji,
      }),
    );

    for (const [member, basket] of demoBaskets(random, DEMO_HABITS, items, c.turnout)) {
      const m = allMembers[member];
      const when = daysFromNow(c.close - 1, 9 + (member % 12), (member * 7) % 60);
      let total = 0;
      for (const line of basket) {
        const cents = Math.round(items[line.product].price * 100) * line.quantity;
        total += cents;
        orderRows.push({
          orderLineId: id("ord"),
          cycleId,
          memberId: m.memberId,
          productId: itemIds[line.product],
          quantity: line.quantity,
          unitPriceSnapshot: items[line.product].price.toFixed(2),
          lineTotal: euros(cents),
          actualQuantity: null,
          actualLineTotal: null,
          updatedAt: when,
        });
      }
      if (m.memberId !== forgets && (balance.get(m.memberId) ?? 0) - total - DEMO_SHIPPING_CENTS < 1000) {
        move(m.memberId, daysFromNow(c.close - 1, 9), "topup", total > 6000 ? 15000 : 10000, DEMO_TEXT.topup[lang]);
      }
      move(m.memberId, closeAt, "order_charge", -total, DEMO_TEXT.orderCharge[lang], cycleId);
      move(m.memberId, closeAt, "shipping_charge", -DEMO_SHIPPING_CENTS, DEMO_TEXT.shipping[lang], cycleId);
      if (c.state === "completed") {
        const at = daysFromNow(c.pickup, 18, (member * 3) % 80);
        pickupRows.push({ cycleId, memberId: m.memberId, pickedUpAt: at, collectedBy: null, note: null, recordedBy: CREATED_BY, recordedAt: at });
      }
    }
  }
  await db.insert(orderCycles).values(cycleRows);
  await db.insert(products).values(productRows);
  await db.insert(orders).values(orderRows);
  await db.insert(ledgerEntries).values(ledgerRows);
  await db.insert(cyclePickups).values(pickupRows);
  console.log(`Inserted ${cycleRows.length} cycles, ${productRows.length} products, ${orderRows.length} order lines, ${ledgerRows.length} ledger entries`);

  // ── Notifications ──────────────────────────────────────────────────
  const last = DEMO_CYCLES.findIndex((c) => c.state === "delivery");
  const open = DEMO_CYCLES.findIndex((c) => c.state === "open");
  await db.insert(notifications).values([
    {
      notificationId: id("not"),
      memberId: demoMember.memberId,
      role: null,
      type: "topup_received",
      title: DEMO_TEXT.topup[lang],
      body: DEMO_TEXT.topupBody[lang],
      href: "/storico",
      readAt: daysFromNow(-114),
      createdAt: daysFromNow(-115),
    },
    {
      notificationId: id("not"),
      memberId: demoMember.memberId,
      role: null,
      type: "order_closed",
      title: DEMO_TEXT.closedTitle[lang],
      body: DEMO_TEXT.closedBody(cycleRows[last].title)[lang],
      href: `/storico?cycleId=${cycleRows[last].cycleId}`,
      readAt: null,
      createdAt: cycleRows[last].closedAt!,
    },
    {
      notificationId: id("not"),
      memberId: demoMember.memberId,
      role: null,
      type: "cycle_opened",
      title: DEMO_TEXT.openTitle[lang],
      body: DEMO_TEXT.openBody(cycleRows[open].title)[lang],
      href: "/ordine",
      readAt: null,
      createdAt: cycleRows[open].orderOpenAt!,
    },
  ]);

  // ── Settings and identity ──────────────────────────────────────────
  await db.insert(appSettings).values({
    id: 1,
    // The IBAN every manual uses as its example, with a holder that says so.
    bankTransferEnabled: true,
    bankHolder: DEMO_TEXT.bankHolder[lang],
    bankIban: "IT60X0542811101000000123456",
    onlinePaymentsEnabled: false,
    groupInfo: DEMO_TEXT.groupInfo[lang],
    updatedAt: now,
    updatedBy: "system:seed-demo",
  });
  // Back to the deploy's own brand every night: a visitor who enters as admin
  // may have changed name, logo or colours. The setup counts as done, or every
  // admin would be asked to finish it. The contact is who to write to, on
  // Login, Profile and Join; without one the brand JSON's stays.
  const contact = process.env.DEMO_CONTACT_EMAIL?.trim();
  const identity = {
    overrides: contact ? { supportEmail: contact, techEmail: contact } : {},
    logoBase64: null,
    logoType: null,
    logoUpdatedAt: null,
    setupCompletedAt: daysFromNow(-150),
    updatedAt: now,
    updatedBy: "system:seed-demo",
  };
  await db.insert(groupIdentity).values({ id: 1, ...identity }).onConflictDoUpdate({ target: groupIdentity.id, set: identity });

  console.log("Demo seed completed ✔");
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
