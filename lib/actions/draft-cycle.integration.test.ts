import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { GET as calendarFile } from "@/app/calendario/ics/[cycleId]/route";
import { getCalendarCycles } from "@/lib/db/calendar";
import { getPublicCycles } from "@/lib/db/public";
import { getOpenCycles } from "@/lib/db/queries";
import { readFileSync } from "node:fs";
import { describeDb, makeScope, runSql } from "@/test/int/fixtures";
import { adminCreateCycle, adminDeletePlannedCycle, adminOpenPlannedCycle, adminScheduleDraftCycle, type CreateCycleInput } from "./admin";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const viewer = vi.hoisted(() => ({ memberId: "" }));
vi.mock("@/lib/auth/session", () => ({
  requireAdmin: async () => ({ access: "admin", email: "int-test@example.invalid" }),
  requireOrderManager: async () => ({ access: "admin", email: "int-test@example.invalid" }),
}));
vi.mock("@/auth", () => ({
  auth: async () => ({ user: { email: "socio@example.invalid", memberId: viewer.memberId, role: "utenti", access: "member", active: true } }),
}));
vi.mock("@/lib/email/resend", () => ({ sendMail: async () => ({}), sendMailBatch: async () => ({}) }));
vi.mock("@/lib/push/notification-queue", () => ({ pushNotices: vi.fn() }));

// A draft through the real actions: created, filled, put in the calendar,
// opened or deleted, and what a member is shown and told at each step.
describeDb("a cycle prepared as a draft", () => {
  const scope = makeScope("draft_cycle");
  const { sql } = scope;
  const supplierId = scope.id("supplier");
  const created: string[] = [];
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

  async function create(over: Partial<CreateCycleInput> = {}) {
    const result = await adminCreateCycle({
      title: "Bozza di prova",
      orderCloseAt: `${day(7)}T20:00`,
      supplierId,
      accessLevel: "utenti",
      shippingMode: "none",
      paymentMode: "wallet",
      draft: true,
      ...over,
    } as CreateCycleInput);
    expect(result.error).toBeUndefined();
    created.push(result.cycleId!);
    return result.cycleId!;
  }
  const addProduct = (id: string) =>
    sql`INSERT INTO products (product_id, cycle_id, name, unit_price, sort_order, active) VALUES (${id + "_p"}, ${id}, 'Riso', 3, 0, true)`;
  const status = async (id: string) => (await sql`SELECT status FROM order_cycles WHERE cycle_id = ${id}`)[0]?.status;
  const notices = async (id: string) =>
    (await sql`SELECT count(*)::int AS n FROM notifications WHERE cycle_id = ${id} AND member_id = ${scope.memberId}`)[0].n;
  /** Where a member would find the cycle. */
  async function seen(id: string) {
    const has = (rows: { cycleId: string }[]) => rows.some((r) => r.cycleId === id);
    return {
      home: has(await getOpenCycles()),
      calendar: has(await getCalendarCycles("utenti", [scope.memberId])),
      publicPage: has(await getPublicCycles()),
      file: (await calendarFile(new Request("https://example.invalid/"), { params: Promise.resolve({ cycleId: id }) })).status === 200,
    };
  }
  const hidden = { home: false, calendar: false, publicPage: false, file: false };

  beforeAll(async () => {
    for (const s of readFileSync("drizzle/0062_draft_cycles.sql", "utf8").split("--> statement-breakpoint")) await runSql(s.trim());
    await scope.createMember();
    viewer.memberId = scope.memberId;
    await sql`INSERT INTO suppliers (supplier_id, name, created_at) VALUES (${supplierId}, ${supplierId}, now())`;
  });
  afterAll(async () => {
    await sql`DELETE FROM notifications WHERE cycle_id = ANY(${created})`;
    await sql`DELETE FROM products WHERE cycle_id = ANY(${created})`;
    await sql`DELETE FROM order_cycles WHERE cycle_id = ANY(${created})`;
    await scope.cleanup();
    await sql`DELETE FROM suppliers WHERE supplier_id = ${supplierId}`;
  });

  it("is hidden from members and tells nobody, until its orders open", async () => {
    const id = await create();
    expect(await status(id)).toBe("draft");
    expect(await seen(id)).toEqual(hidden);
    expect((await adminOpenPlannedCycle(id)).error).toBeTruthy();
    expect(await status(id)).toBe("draft");
    await addProduct(id);
    expect(await seen(id)).toEqual(hidden);
    expect(await notices(id)).toBe(0);
    expect(await adminOpenPlannedCycle(id)).toEqual({});
    expect(await seen(id)).toEqual({ home: true, calendar: true, publicPage: true, file: true });
    expect(await notices(id)).toBe(1);
  });

  it("goes in the calendar without a notice, only once", async () => {
    const id = await create();
    expect((await adminScheduleDraftCycle(id, { orderOpenAt: day(9), datesTentative: false })).error).toBeTruthy();
    expect(await status(id)).toBe("draft");
    expect(await adminScheduleDraftCycle(id, { orderOpenAt: day(3), datesTentative: true })).toEqual({});
    expect(await status(id)).toBe("planned");
    expect(await seen(id)).toEqual({ home: false, calendar: true, publicPage: true, file: true });
    expect(await notices(id)).toBe(0);
    expect((await adminScheduleDraftCycle(id, { orderOpenAt: day(3), datesTentative: false })).error).toBeTruthy();
  });

  it("is deleted with its products", async () => {
    const id = await create();
    await addProduct(id);
    expect(await adminDeletePlannedCycle(id)).toEqual({});
    expect(await status(id)).toBeUndefined();
    expect(await sql`SELECT 1 FROM products WHERE cycle_id = ${id}`).toEqual([]);
  });

  it("opens now, with its notice, when asked to, as before", async () => {
    const id = await create({ draft: false });
    expect(await status(id)).toBe("open");
    expect(await notices(id)).toBe(1);
  });
});
