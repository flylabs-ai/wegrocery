import { describe, expect, it } from "vitest";
import { DEMO_CYCLES, DEMO_LOCALES, DEMO_OTHERS, DEMO_PRODUCTS, DEMO_SUPPLIERS, DEMO_TEXT, demoBaskets, demoLocale, seededRandom } from "./demo-data";

describe("the demo's data", () => {
  it("reads as a real group: enough people, products and cycles", () => {
    expect(DEMO_OTHERS.length + 2).toBe(25);
    expect(DEMO_PRODUCTS).toHaveLength(30);
    expect(DEMO_CYCLES.filter((c) => c.state === "completed").length).toBeGreaterThanOrEqual(8);
    for (const state of ["delivery", "open"] as const) expect(DEMO_CYCLES.filter((c) => c.state === state)).toHaveLength(1);
  });

  it("gives the tour's closed cycle one supplier, so its summary can be sent", () => {
    expect(DEMO_CYCLES.find((c) => c.state === "delivery")!.suppliers).toHaveLength(1);
  });

  it("has no two members with one name, or address, in either language", () => {
    for (const lang of DEMO_LOCALES) {
      const names = DEMO_OTHERS.map((m) => m.name[lang]);
      expect(new Set(names).size).toBe(names.length);
      expect(names.join("")).toMatch(/^[a-zA-Z ]+$/);
    }
  });

  it("keeps every address fake and every text without an em dash", () => {
    for (const s of Object.values(DEMO_SUPPLIERS)) expect(s.email).toMatch(/@[a-z]+\.example\.com$/);
    expect(JSON.stringify({ DEMO_TEXT, DEMO_PRODUCTS, DEMO_CYCLES, DEMO_SUPPLIERS })).not.toContain("\u2014");
  });

  it("keeps each cycle's days in order", () => {
    for (const c of DEMO_CYCLES) {
      expect(c.open).toBeLessThan(c.close);
      expect(c.close).toBeLessThan(c.pickup);
    }
  });
});

describe("demoBaskets", () => {
  const items = [{ appeal: 9 }, { appeal: 5 }, { appeal: 1 }];
  it("is the same every night", () => {
    const run = () => [...demoBaskets(seededRandom(7), [10, 5, 0], items, 1)];
    expect(run()).toEqual(run());
  });

  it("never lists a product twice, nor a member who never orders", () => {
    const random = seededRandom(1);
    for (let i = 0; i < 50; i++) {
      const baskets = demoBaskets(random, [10, 0], items, 1);
      expect(baskets.has(1)).toBe(false);
      const lines = baskets.get(0)!;
      expect(new Set(lines.map((l) => l.product)).size).toBe(lines.length);
      for (const l of lines) expect(l.quantity).toBeGreaterThan(0);
    }
  });
});

it("demoLocale: English unless told, and never a language without data", () => {
  expect(demoLocale(undefined)).toBe("en");
  expect(demoLocale(" it ")).toBe("it");
  expect(() => demoLocale("fr")).toThrow(/DEMO_LOCALE/);
});
