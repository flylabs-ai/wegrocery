import { describe, expect, it } from "vitest";
import { memberMovementView } from "./member-movement";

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

  it("hides the costs of a card cycle from the list, keeping the ledger sign", () => {
    for (const type of ["order_charge", "shipping_charge", "handling_charge", "correction"]) {
      expect(memberMovementView({ type, amount: "-1.00", cyclePaymentMode: "per_order" })).toEqual({ amount: -1, card: false, accounting: true });
    }
  });

  it("keeps wallet cycles and manual movements as they are", () => {
    expect(memberMovementView({ type: "order_charge", amount: "-9.00", cyclePaymentMode: "wallet" }).accounting).toBe(false);
    expect(memberMovementView({ type: "correction", amount: "2.00", cyclePaymentMode: null }).accounting).toBe(false);
    expect(memberMovementView({ type: "topup", amount: "20.00" })).toEqual({ amount: 20, card: false, accounting: false });
  });
});
