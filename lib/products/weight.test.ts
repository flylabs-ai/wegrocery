import { describe, expect, it } from "vitest";
import { byWeight, parseExpectedWeight, shownPricePerKg, weighedCostCents } from "./weight";

const zucca = { unitPriceCents: 1200, pricePerKg: 8, expectedKg: 1.5 };

describe("products paid by weight", () => {
  it("reads a weight with a comma or a dot, and nothing else", () => {
    expect(["", " ", null, "1,5", "1.25", "0,3"].map(parseExpectedWeight)).toEqual([null, null, null, 1.5, 1.25, 0.3]);
    for (const wrong of ["0", "-1", "abc", "1,2345", "1001", "1e3", "NaN", "1.000,5"]) {
      expect(parseExpectedWeight(wrong)).toBe("invalid");
    }
  });

  it("costs the ordered price at the expected weight, whatever the price per kg says", () => {
    for (const pricePerKg of [null, 0, 8, 7.99, 12, 999]) {
      for (const [unitPriceCents, expectedKg] of [[1200, 1.5], [999, 0.35], [1, 3], [1050, 1.333]]) {
        expect(weighedCostCents({ unitPriceCents, pricePerKg, expectedKg }, expectedKg)).toBe(unitPriceCents);
      }
    }
  });

  it("uses the written price per kg only when it matches the price of the piece", () => {
    expect(weighedCostCents(zucca, 1.72)).toBe(1376);
    // 12 €/kg would give 20,64: the price column was imported twice.
    expect(weighedCostCents({ ...zucca, pricePerKg: 12 }, 1.72)).toBe(1376);
    // 7,99 × 1,25 = 9,99: the written rate is the exact one, 1 kg is 7,99.
    expect(weighedCostCents({ unitPriceCents: 999, pricePerKg: 7.99, expectedKg: 1.25 }, 2.37)).toBe(1894);
  });

  it("shows the price per kg the piece is really sold at", () => {
    expect(shownPricePerKg(zucca)).toBe(8);
    expect(shownPricePerKg({ ...zucca, pricePerKg: 12 })).toBe(8);
    expect(shownPricePerKg({ ...zucca, pricePerKg: null })).toBe(8);
  });

  it("rounds to the cent from whole grams, and zero costs nothing", () => {
    expect(weighedCostCents({ unitPriceCents: 100, pricePerKg: 1, expectedKg: 1 }, 1.005)).toBe(101);
    expect(weighedCostCents(zucca, 0)).toBe(0);
  });

  it("is off for a product with no expected weight", () => {
    expect(byWeight({ unitPrice: "12.00", pricePerKg: "8.00", expectedWeightKg: null })).toBeNull();
    expect(byWeight({ unitPrice: "12.00", pricePerKg: "8.00", expectedWeightKg: "1.500" })).toEqual(zucca);
  });
});
