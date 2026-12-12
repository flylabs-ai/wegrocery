import { describe, expect, it } from "vitest";
import { initialOrderQuantities } from "./edit-closed-order-state";

describe("initialOrderQuantities", () => {
  it("restores the selected member's current quantities by product", () => {
    expect(initialOrderQuantities([
      { productId: "p1", quantity: 2 },
      { productId: "p2", quantity: 5 },
    ])).toEqual({ p1: 2, p2: 5 });
  });

  it("starts with no quantities for a member without lines", () => {
    expect(initialOrderQuantities([])).toEqual({});
  });
});
