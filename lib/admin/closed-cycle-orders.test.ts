import { describe, expect, it } from "vitest";
import { normalizeCycleOrderDetails } from "./closed-cycle-orders";

describe("normalizeCycleOrderDetails", () => {
  it("keeps all returned rows and defaults omitted collections to empty arrays", () => {
    const orders = [{ memberId: "member-1" }];
    const shipping = [{ memberId: "member-2" }];

    expect(normalizeCycleOrderDetails({ orders, shipping })).toEqual({ orders, shipping, handling: [] });
  });

  it("returns empty collections for an empty response", () => {
    expect(normalizeCycleOrderDetails({})).toEqual({ orders: [], shipping: [], handling: [] });
  });
});
