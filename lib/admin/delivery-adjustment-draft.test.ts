import { describe, expect, it } from "vitest";
import { deliveryDraft, parseSupplierRefund } from "./delivery-adjustment-draft";

const first = {
  orderLineId: "first",
  productId: "apples",
  orderedQuantity: 2,
  orderedTotalCents: 500,
  actualQuantity: 2,
  actualTotalCents: 500,
  unitPriceCents: 250,
};
const second = { ...first, orderLineId: "second" };
const third = { ...first, orderLineId: "third", productId: "pears" };

describe("delivery draft", () => {
  it("applies a missing product to every member and prices a partial delivery", () => {
    const result = deliveryDraft([first, second, third], new Set(["apples"]), {
      first: "1",
      third: "1,325",
    });

    expect(result.invalidLines.size).toBe(0);
    expect(result.changes).toEqual([
      { orderLineId: "first", actualQuantity: 0, actualTotalCents: 0 },
      { orderLineId: "second", actualQuantity: 0, actualTotalCents: 0 },
      { orderLineId: "third", actualQuantity: 1.325, actualTotalCents: 331 },
    ]);
  });

  it("preserves unrelated actuals and uses the exact ordered total on restoration", () => {
    const result = deliveryDraft([
      { ...first, actualQuantity: 0, actualTotalCents: 0 },
      { ...second, actualTotalCents: 499 },
      { ...third, actualQuantity: 1, actualTotalCents: 240, orderedTotalCents: 499 },
    ], new Set(), { second: "2", third: "2" });

    expect(result.changes).toEqual([
      { orderLineId: "third", actualQuantity: 2, actualTotalCents: 499 },
    ]);
  });

  it.each(["", "-1", "3", "1.2345", "1e0"])("flags an invalid delivered quantity (%j)", (value) => {
    const result = deliveryDraft([first], new Set(), { first: value });
    expect(result.invalidLines).toEqual(new Set(["first"]));
    expect(result.changes).toEqual([]);
  });
});

describe("supplier refund comparison", () => {
  it("accepts both decimal separators, including a zero refund", () => {
    expect(parseSupplierRefund("   ")).toBeNull();
    expect(parseSupplierRefund("0")).toBe(0);
    expect(parseSupplierRefund("1,23")).toBe(123);
    expect(parseSupplierRefund(".5")).toBe(50);
  });

  it.each(["1.234", "-1", "1e3", "9007199254740991"])("rejects an invalid refund (%j)", (value) => {
    expect(parseSupplierRefund(value)).toBeNaN();
  });
});
