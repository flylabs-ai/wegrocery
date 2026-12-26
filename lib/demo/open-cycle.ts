// The rows of the demo's open cycle, with the other members' orders already
// in: written by the nightly seed (scripts/seed-demo.ts) and again by the
// guided tour when a visitor has closed it (lib/demo/restore.ts). Pure. Every
// id comes from the cycle's, so two visitors writing it together write it once.
import type { orderCycles, orders, products } from "@/lib/db/schema";
import { DEMO_LOGIN_EMAILS } from "@/lib/auth/plugins";
import { utcToZonedLocalInput, zonedLocalToUtc } from "@/lib/i18n/zoned-time";
import {
  DEMO_CYCLES, DEMO_HABITS, DEMO_PRODUCTS, DEMO_SHIPPING_CENTS, DEMO_SUPPLIERS,
  demoBaskets, seededRandom, type DemoLocale, type SupplierKey,
} from "./data";

type Input = {
  cycleId: string;
  lang: DemoLocale;
  now: Date;
  /** In the order of DEMO_HABITS: admin, member, the others. Null: gone. */
  memberIds: readonly (string | null)[];
  supplierIds: Partial<Record<SupplierKey, string>>;
};

const euros = (cents: number) => (cents / 100).toFixed(2);

/** `hour` o'clock in the group's time zone, `days` from today there. */
function dayAt(now: Date, days: number, hour: number): Date {
  const day = new Date(`${utcToZonedLocalInput(now).slice(0, 10)}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return zonedLocalToUtc(`${day.toISOString().slice(0, 10)}T${String(hour).padStart(2, "0")}:00`)!;
}

export function openCycleRows({ cycleId, lang, now, memberIds, supplierIds }: Input) {
  const c = DEMO_CYCLES.find((x) => x.state === "open")!;
  const cycle: typeof orderCycles.$inferInsert = {
    cycleId,
    title: c.title[lang],
    pickupDate: dayAt(now, c.pickup, 18),
    pickupEndTime: "19:30",
    shippingCostPerMember: euros(DEMO_SHIPPING_CENTS),
    shippingMode: "fixed_per_member",
    orderOpenAt: dayAt(now, c.open, 9),
    orderCloseAt: dayAt(now, c.close, 22),
    status: "open",
    accessLevel: "utenti",
    createdBy: DEMO_LOGIN_EMAILS.admin,
    createdAt: dayAt(now, c.open, 9),
  };

  const items = DEMO_PRODUCTS.filter((p) => c.suppliers.includes(p.supplier));
  const productId = (i: number) => `prd_${cycleId}_${i}`;
  const productRows = items.map((p, i): typeof products.$inferInsert => ({
    productId: productId(i),
    cycleId,
    name: p.name[lang],
    format: p.format[lang],
    unitPrice: p.price.toFixed(2),
    unit: p.unit[lang],
    supplier: DEMO_SUPPLIERS[p.supplier].name[lang],
    sortOrder: i,
    active: true,
    supplierId: supplierIds[p.supplier] ?? null,
    category: p.category[lang],
    emoji: p.emoji,
  }));

  const orderRows: (typeof orders.$inferInsert)[] = [];
  for (const [member, basket] of demoBaskets(seededRandom(2027), DEMO_HABITS, items, c.turnout)) {
    const memberId = memberIds[member];
    // The first two are the visitor's own profiles: their order is theirs to make.
    if (member < 2 || !memberId) continue;
    for (const line of basket) {
      orderRows.push({
        orderLineId: `ord_${cycleId}_${member}_${line.product}`,
        cycleId,
        memberId,
        productId: productId(line.product),
        quantity: line.quantity,
        unitPriceSnapshot: items[line.product].price.toFixed(2),
        lineTotal: euros(Math.round(items[line.product].price * 100) * line.quantity),
        updatedAt: new Date(now.getTime() - ((member + 1) * 3_600_000) / 2),
      });
    }
  }
  return { cycle, products: productRows, orders: orderRows };
}
