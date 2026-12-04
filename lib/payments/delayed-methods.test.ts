import { describe, expect, it } from "vitest";
import { businessDaysBetween, excludedOrderMethods, isBusinessDay, SEPA_MIN_BUSINESS_DAYS } from "./delayed-methods";

// Times are UTC; the group's time zone (Europe/Rome in the tests' brand) keeps
// these on the same calendar day.
const at = (iso: string) => new Date(iso);

describe("isBusinessDay", () => {
  it("skips weekends and TARGET2 holidays", () => {
    expect(isBusinessDay("2026-12-04")).toBe(true); // Friday
    expect(isBusinessDay("2026-12-05")).toBe(false); // Saturday
    expect(isBusinessDay("2026-12-06")).toBe(false); // Sunday
    expect(isBusinessDay("2026-12-08")).toBe(true); // Italian holiday, but SEPA settles
    expect(isBusinessDay("2026-12-25")).toBe(false);
    expect(isBusinessDay("2026-12-26")).toBe(false);
    expect(isBusinessDay("2027-01-01")).toBe(false);
    expect(isBusinessDay("2027-05-01")).toBe(false);
    // Easter 2027 is 28 March: Good Friday 26 March, Easter Monday 29 March.
    expect(isBusinessDay("2027-03-26")).toBe(false);
    expect(isBusinessDay("2027-03-29")).toBe(false);
    expect(isBusinessDay("2027-03-30")).toBe(true);
  });
});

describe("businessDaysBetween", () => {
  it("counts the business days after the payment up to the close", () => {
    // Friday morning, close Tuesday morning: Monday and Tuesday.
    expect(businessDaysBetween(at("2026-12-04T07:31:00Z"), at("2026-12-08T08:16:00Z"))).toBe(2);
    expect(businessDaysBetween(at("2026-12-04T07:31:00Z"), at("2026-12-04T20:00:00Z"))).toBe(0);
    expect(businessDaysBetween(at("2026-12-01T09:00:00Z"), at("2026-12-15T09:00:00Z"))).toBe(10);
    // Christmas week: 24, 28, 29, 30, 31 (25 and 26 are closed).
    expect(businessDaysBetween(at("2026-12-23T09:00:00Z"), at("2026-12-31T09:00:00Z"))).toBe(5);
  });

  it("is zero for a close in the past", () => {
    expect(businessDaysBetween(at("2026-12-10T09:00:00Z"), at("2026-12-01T09:00:00Z"))).toBe(0);
  });
});

describe("excludedOrderMethods", () => {
  const now = at("2026-12-04T07:31:00Z");

  it("leaves SEPA out when the cycle closes too soon for the bank", () => {
    expect(excludedOrderMethods({ closeAt: at("2026-12-08T08:16:00Z"), now })).toEqual(["sepa_debit"]);
  });

  it("keeps SEPA when the cycle closes far enough ahead", () => {
    // Friday 4 → Friday 11: 5 business days.
    expect(SEPA_MIN_BUSINESS_DAYS).toBe(5);
    expect(excludedOrderMethods({ closeAt: at("2026-12-11T08:00:00Z"), now })).toEqual([]);
    expect(excludedOrderMethods({ closeAt: at("2026-12-10T08:00:00Z"), now })).toEqual(["sepa_debit"]);
  });

  it("leaves SEPA out without a close date and when replacing a waiting payment", () => {
    expect(excludedOrderMethods({ closeAt: null, now })).toEqual(["sepa_debit"]);
    expect(excludedOrderMethods({ closeAt: at("2027-01-29T08:00:00Z"), now, replacing: true })).toEqual(["sepa_debit"]);
  });
});
