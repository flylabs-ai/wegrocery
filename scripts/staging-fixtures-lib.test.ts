import { describe, expect, it } from "vitest";
import { businessDaysBetween, SEPA_MIN_BUSINESS_DAYS } from "@/lib/payments/delayed-methods";
import { isValid, kindOf, KINDS, newCycle, planFixtures, type ExistingCycle } from "./staging-fixtures-lib";

// Friday 4 December 2026, 02:00 UTC (03:00 in Rome): the nightly run.
const NOW = new Date("2026-12-04T02:00:00Z");
const DAY = 86_400_000;

const asExisting = (now: Date, over: Partial<ExistingCycle> = {}) =>
  KINDS.map((k) => {
    const c = newCycle(k, now);
    return { cycleId: c.cycleId, status: c.status, orderOpenAt: c.orderOpenAt, orderCloseAt: c.orderCloseAt, hasMoney: false, inUse: false, ...over };
  });

describe("newCycle", () => {
  it("gives every kind the dates it is for", () => {
    const long = newCycle("card_long", NOW);
    const short = newCycle("card_short", NOW);
    expect(businessDaysBetween(NOW, long.orderCloseAt)).toBeGreaterThan(SEPA_MIN_BUSINESS_DAYS);
    expect(businessDaysBetween(NOW, short.orderCloseAt)).toBeLessThan(SEPA_MIN_BUSINESS_DAYS);
    expect(long.paymentMode).toBe("per_order");
    expect(newCycle("wallet_open", NOW).paymentMode).toBe("wallet");
    const planned = newCycle("card_planned", NOW);
    expect(planned.status).toBe("planned");
    expect(planned.datesTentative).toBe(true);
    expect(planned.orderOpenAt.getTime()).toBeGreaterThan(NOW.getTime() + 6 * DAY);
    expect(planned.orderCloseAt.getTime()).toBeGreaterThan(planned.orderOpenAt.getTime());
  });

  it("closes at 22:00 in Rome with pickup two days later, and names the day", () => {
    const short = newCycle("card_short", NOW);
    // Three business days after Friday 4: Wednesday 9 December.
    expect(short.orderCloseAt.toISOString()).toBe("2026-12-09T21:00:00.000Z");
    expect(short.pickupDate.toISOString()).toBe("2026-12-11T16:00:00.000Z");
    expect(short.title).toBe("Prova carta: chiude mer 9 dic (SEPA no)");
    expect(short.cycleId).toBe("cyc_test_card_short_202612040200");
  });

  it("is valid for its own kind when just created", () => {
    for (const k of KINDS) {
      const c = newCycle(k, NOW);
      expect(isValid(k, { ...c, hasMoney: false, inUse: false }, NOW)).toBe(true);
    }
  });
});

describe("kindOf", () => {
  it("reads only test cycle ids", () => {
    expect(kindOf("cyc_test_card_long_202612040200")).toBe("card_long");
    expect(kindOf("cyc_test_wallet_planned_202612040200")).toBe("wallet_planned");
    expect(kindOf("cyc_fake_card_long")).toBeNull();
    expect(kindOf("cyc_abc")).toBeNull();
  });
});

describe("planFixtures", () => {
  it("creates all five on an empty database", () => {
    const plan = planFixtures([], NOW);
    expect(plan.create.map((c) => c.kind)).toEqual([...KINDS]);
    expect(plan.remove).toEqual([]);
  });

  it("does nothing the next night when all are still valid", () => {
    const plan = planFixtures(asExisting(NOW), new Date(NOW.getTime() + DAY));
    expect(plan.create).toEqual([]);
    expect(plan.remove).toEqual([]);
  });

  it("ignores cycles that are not test cycles", () => {
    const other: ExistingCycle = { cycleId: "cyc_fake_3", status: "open", orderOpenAt: NOW, orderCloseAt: new Date(NOW.getTime() - DAY), hasMoney: false, inUse: false };
    expect(planFixtures([other], NOW).remove).toEqual([]);
  });

  it("replaces the short card cycle once it closes too soon, deleting it when untouched", () => {
    const later = new Date(NOW.getTime() + 5 * DAY); // Wednesday 9, the close day
    const plan = planFixtures(asExisting(NOW), later);
    expect(plan.create.map((c) => c.kind)).toContain("card_short");
    expect(plan.remove.some((id) => id.startsWith("cyc_test_card_short_"))).toBe(true);
  });

  it("keeps a no longer valid cycle someone is using until its close", () => {
    const later = new Date(NOW.getTime() + 8 * DAY); // Saturday 12
    const plan = planFixtures(asExisting(NOW, { inUse: true }), later);
    expect(plan.create.map((c) => c.kind)).toContain("card_long");
    // card_long is no longer valid for SEPA but still open with orders on it.
    expect(plan.remove.some((id) => id.startsWith("cyc_test_card_long_"))).toBe(false);
  });

  it("deletes a used cycle after its close when it holds no money", () => {
    const afterAll = new Date(NOW.getTime() + 30 * DAY);
    const plan = planFixtures(asExisting(NOW, { inUse: true }), afterAll);
    expect(plan.remove).toHaveLength(KINDS.length);
    expect(plan.create).toHaveLength(KINDS.length);
  });

  it("never deletes a cycle with money, and reports it after its close", () => {
    const afterAll = new Date(NOW.getTime() + 30 * DAY);
    const plan = planFixtures(asExisting(NOW, { hasMoney: true, inUse: true }), afterAll);
    expect(plan.remove).toEqual([]);
    expect(plan.keptWithMoney).toHaveLength(KINDS.length);
  });

  it("replaces a planned cycle once it has opened", () => {
    const planned = newCycle("wallet_planned", NOW);
    const opened: ExistingCycle = { cycleId: planned.cycleId, status: "open", orderOpenAt: planned.orderOpenAt, orderCloseAt: planned.orderCloseAt, hasMoney: false, inUse: false };
    const plan = planFixtures([opened], new Date(planned.orderOpenAt.getTime() + DAY));
    expect(plan.create.map((c) => c.kind)).toContain("wallet_planned");
    expect(plan.remove).toEqual([planned.cycleId]);
  });
});
