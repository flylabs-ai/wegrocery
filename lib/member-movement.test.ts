import { describe, expect, it } from "vitest";
import { foldCardCorrections, memberMovementView } from "./member-movement";

describe("memberMovementView", () => {
  it("shows a card payment as money out of the member's pocket", () => {
    expect(memberMovementView({ type: "order_payment", amount: "15.57" })).toEqual({ amount: -15.57, card: true, accounting: false });
    expect(memberMovementView({ type: "balance_payment", amount: "3.88" }).amount).toBe(-3.88);
  });

  it("shows a refund to the card as money coming back", () => {
    expect(memberMovementView({ type: "order_refund", amount: "-0.19" })).toEqual({ amount: 0.19, card: true, accounting: false });
  });

  it("does not return a negative zero", () => {
    expect(Object.is(memberMovementView({ type: "order_refund", amount: "0.00" }).amount, 0)).toBe(true);
  });

  it("marks the costs of a card cycle as accounting, read as costs", () => {
    for (const type of ["order_charge", "shipping_charge", "handling_charge", "correction"]) {
      expect(memberMovementView({ type, amount: "-1.00", cyclePaymentMode: "per_order" })).toEqual({ amount: 1, card: false, accounting: true });
    }
    // A recalculation that lowers the cost reads negative.
    expect(memberMovementView({ type: "correction", amount: "0.60", cyclePaymentMode: "per_order" }).amount).toBe(-0.6);
  });

  it("keeps wallet cycles and manual movements as they are", () => {
    expect(memberMovementView({ type: "order_charge", amount: "-9.00", cyclePaymentMode: "wallet" }).accounting).toBe(false);
    expect(memberMovementView({ type: "correction", amount: "2.00", cyclePaymentMode: null }).accounting).toBe(false);
    expect(memberMovementView({ type: "topup", amount: "20.00" })).toEqual({ amount: 20, card: false, accounting: false });
  });
});

describe("foldCardCorrections", () => {
  const row = (entryId: string, type: string, amount: string, at: string, over: Record<string, unknown> = {}) => ({
    entryId,
    type,
    amount,
    note: `nota ${entryId}`,
    cycleId: "cyc_1",
    cyclePaymentMode: "per_order",
    entryDate: new Date(at),
    paymentId: null as string | null,
    ...over,
  });

  it("folds the per-product corrections of one moment into one row with its parts", () => {
    const rows = [
      row("a", "order_refund", "-0.19", "2026-12-04T07:09:30Z", { paymentId: "pay_1" }),
      row("b", "correction", "-1.90", "2026-12-04T07:09:00Z"),
      row("c", "correction", "-0.75", "2026-12-04T07:09:00Z"),
      row("d", "correction", "1.50", "2026-12-04T07:09:01Z"),
      row("e", "shipping_charge", "-0.60", "2026-12-04T07:09:00Z"),
    ];
    const out = foldCardCorrections(rows);
    expect(out.map((r) => r.entryId)).toEqual(["a", "fold:b", "e"]);
    const folded = out[1];
    expect(folded.amount).toBe("-1.15");
    expect(folded.parts?.map((p) => p.amount)).toEqual([1.9, 0.75, -1.5]);
  });

  it("keeps a lone correction, other cycles and wallet cycles apart", () => {
    const rows = [
      row("a", "correction", "-1.00", "2026-12-04T07:09:00Z"),
      row("b", "correction", "-1.00", "2026-12-04T07:09:00Z", { cycleId: "cyc_2" }),
      row("c", "correction", "-1.00", "2026-12-04T07:09:00Z", { cyclePaymentMode: "wallet" }),
      row("d", "correction", "-1.00", "2026-12-01T07:09:00Z"),
    ];
    expect(foldCardCorrections(rows).map((r) => r.entryId)).toEqual(["a", "b", "c", "d"]);
  });
});
