import { describe, expect, it } from "vitest";
import { applyCycleProductStock } from "./cycle-product-stock";

describe("applyCycleProductStock", () => {
  it("adds reserved quantities by product id and defaults missing totals to zero", () => {
    const products = [{ productId: "p1", name: "Apple" }, { productId: "p2", name: "Pear" }];

    expect(applyCycleProductStock(products, { enabled: true, sold: { p1: 4 } })).toEqual([
      { productId: "p1", name: "Apple", sold: 4 },
      { productId: "p2", name: "Pear", sold: 0 },
    ]);
    expect(products).toEqual([{ productId: "p1", name: "Apple" }, { productId: "p2", name: "Pear" }]);
  });

  it("returns the original products when stock limits are off", () => {
    const products = [{ productId: "p1", name: "Apple" }];

    expect(applyCycleProductStock(products, { enabled: false, sold: {} })).toBe(products);
  });
});
