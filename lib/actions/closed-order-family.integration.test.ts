import { afterAll, expect, it, vi } from "vitest";
import { getDb } from "@/lib/db/client";
import { mergeMembers } from "@/lib/members/merge-store";
import { describeDb, makeScope } from "@/test/int/fixtures";
import { adminEditClosedOrder } from "./admin";
import { applyCycleDelivery, previewCycleDelivery, previewCycleDeliveryUndo, undoCycleDelivery } from "./delivery";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({
  requireOrderManager: async () => ({ access: "admin", email: "int-test@example.invalid" }),
}));
vi.mock("@/lib/email/resend", () => ({ sendMail: async () => ({}), sendMailBatch: async () => ({}) }));
vi.mock("@/lib/push/notification-queue", () => ({ pushNotices: vi.fn() }));

describeDb("closed orders after joining a family", () => {
  const scope = makeScope("closed_family");
  const { sql } = scope;
  afterAll(() => scope.cleanup());

  async function closedOrder(name: string) {
    const holder = await scope.createExtraMember(name + "_holder");
    const person = await scope.createExtraMember(name + "_person");
    const { cycleId, productIds: [productId] } = await scope.createCycle(name, { products: [{ name: "Rice", unitPrice: 5 }] });
    const orderLineId = scope.id(name + "_line");
    await sql`INSERT INTO orders (order_line_id, cycle_id, member_id, product_id, quantity, unit_price_snapshot, line_total, updated_at)
      VALUES (${orderLineId}, ${cycleId}, ${person}, ${productId}, 2, 5, 10, now())`;
    await scope.addLedger(name, person, "order_charge", -10, cycleId);
    await sql`UPDATE order_cycles SET status = 'closed' WHERE cycle_id = ${cycleId}`;

    async function join(transferCents = -1000) {
      const inviteId = scope.id(name + "_invite");
      await sql`INSERT INTO family_invites (invite_id, account_id, member_id, invited_by, created_at, expires_at)
        VALUES (${inviteId}, ${holder}, ${person}, 'int-test@example.invalid', now(), now() + interval '7 days')`;
      const { result } = await mergeMembers(getDb(), {
        survivorId: holder, absorbedId: person, actingMemberId: person,
        adminEmail: "int-test@example.invalid", mode: "link", inviteId,
      });
      expect(result).toMatchObject({ transferCents });
    }

    async function check(expectedBalance: number, notices: number) {
      const [row] = await sql`SELECT
        sum(amount) FILTER (WHERE member_id = ${person})::float8 AS personal,
        sum(amount) FILTER (WHERE member_id = ${holder})::float8 AS family,
        (SELECT member_id FROM orders WHERE order_line_id = ${orderLineId}) AS owner,
        (SELECT count(*)::int FROM notifications WHERE cycle_id = ${cycleId} AND member_id = ${holder}) AS notices
        FROM ledger_entries WHERE member_id IN (${person}, ${holder})`;
      expect(row).toEqual({ personal: 0, family: expectedBalance, owner: person, notices });
    }

    return { cycleId, person, holder, productId, orderLineId, join, check };
  }

  it("credits the holder, then debits the holder on undo, notifying the family both times", async () => {
    const { cycleId, orderLineId, join, check } = await closedOrder("delivery");
    const changes = [{ orderLineId, actualQuantity: 0, actualTotalCents: 0 }];
    await join();
    await check(-10, 0);
    const preview = await previewCycleDelivery(cycleId, changes);
    if (!preview.ok) throw new Error(preview.error);
    const applied = await applyCycleDelivery(cycleId, changes, preview.preview.snapshot);
    if (!applied.ok) throw new Error(applied.error);
    await check(0, 1);
    const undo = await previewCycleDeliveryUndo(cycleId, applied.adjustmentId);
    if (!undo.ok) throw new Error(undo.error);
    expect(await undoCycleDelivery(cycleId, applied.adjustmentId, undo.preview.snapshot)).toMatchObject({ ok: true });
    await check(-10, 2);
  });

  it("edits the original lines but reports the holder's new balance and notifies the family", async () => {
    const { cycleId, person, productId, join, check } = await closedOrder("edit");
    await join();
    const result = await adminEditClosedOrder({
      cycleId, memberId: person, baseline: [{ productId, quantity: 2 }], lines: [{ productId, quantity: 1 }],
    });
    await check(-5, 1);
    expect(result).toMatchObject({ newBalance: -5, delta: -5 });
  });

  it("sends one combined notice when two original orders now share a balance", async () => {
    const { cycleId, person, holder, productId, orderLineId, join } = await closedOrder("both");
    const holderLine = scope.id("holder_line");
    await sql`INSERT INTO orders (order_line_id, cycle_id, member_id, product_id, quantity, unit_price_snapshot, line_total, updated_at)
      VALUES (${holderLine}, ${cycleId}, ${holder}, ${productId}, 1, 5, 5, now())`;
    await scope.addLedger("both_holder", holder, "order_charge", -5, cycleId);
    await scope.addLedger("both_fee", person, "shipping_charge", -2, cycleId);
    await join(-1200);
    const changes = [orderLineId, holderLine].map((id) => ({ orderLineId: id, actualQuantity: 0, actualTotalCents: 0 }));
    const preview = await previewCycleDelivery(cycleId, changes);
    if (!preview.ok) throw new Error(preview.error);
    expect(preview.preview.members).toMatchObject([{ memberId: holder, nextTotalCents: 200, deltaCents: 1500 }]);
    expect(await applyCycleDelivery(cycleId, changes, preview.preview.snapshot)).toMatchObject({ ok: true });
    const notices = await sql`SELECT member_id FROM notifications WHERE cycle_id = ${cycleId}`;
    expect(notices.map((row) => row.member_id).sort()).toEqual([person, holder].sort());
  });

  it("rejects a delivery preview prepared before the family joined", async () => {
    const { cycleId, orderLineId, join, check } = await closedOrder("stale");
    const changes = [{ orderLineId, actualQuantity: 0, actualTotalCents: 0 }];
    const preview = await previewCycleDelivery(cycleId, changes);
    if (!preview.ok) throw new Error(preview.error);
    await join();
    expect(await applyCycleDelivery(cycleId, changes, preview.preview.snapshot)).toEqual({ ok: false, error: "stale" });
    await check(-10, 0);
  });
});
