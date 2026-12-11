import { describe, expect, it } from "vitest";
import { orderClosedSections, orderPaidSections } from "./money-sections";

const parts = { productsCents: 7130, shippingCents: 0, feeCents: 143, depositCents: 713 };

describe("orderPaidSections", () => {
  it("lists the non-zero parts that add up to what was paid, with the deposit note", () => {
    const [paid, next] = orderPaidSections(parts, 8029, 43);
    expect(paid.rows?.map((r) => r.label)).toEqual(["Products", "Order preparation fee", "Weighing deposit", "Previous balance"]);
    expect(paid.total?.value).toContain("80.29");
    expect(next.bullets?.filter(Boolean)).toHaveLength(2);
  });
  it("subtracts wallet credit and what was already paid", () => {
    const [paid] = orderPaidSections({ ...parts, depositCents: 0, walletCreditCents: 100, coveredCents: 1000 }, 7130 + 143 - 1100, 0);
    expect(paid.rows?.map((r) => r.label)).toEqual(["Products", "Order preparation fee", "Wallet credit", "Already paid"]);
  });
  it("shows no summary when the parts would not add up, and no deposit note without a deposit", () => {
    const sections = orderPaidSections({ ...parts, depositCents: 0 }, 9999, 0);
    expect(sections).toHaveLength(1);
    expect(sections[0].bullets?.filter(Boolean)).toHaveLength(1);
  });
});

describe("orderClosedSections", () => {
  it("shows order, shipping and fee only when there is more than the order", () => {
    expect(orderClosedSections(1000, 0, 0)).toEqual([]);
    const [charged] = orderClosedSections(1000, 200, 0);
    expect(charged.rows?.map((r) => r.label)).toEqual(["Order", "Shipping"]);
    expect(charged.total?.value).toContain("12.00");
  });
});
