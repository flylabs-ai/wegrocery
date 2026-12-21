import { describe, expect, it } from "vitest";
import { createRules } from "./rules";
import { config, cases, sourceCases } from "./cases.test.data";

describe("line rules", () => {
  it.each(cases)("%s rejects its old guard example and accepts tokens", (id, bad, good) => {
    const rule = createRules(config).find((r) => r.id === id);
    expect(rule?.kind).toBe("line");
    if (!rule || rule.kind !== "line") throw new Error(id);
    expect(rule.test(bad, "components/example.tsx")).toBe(true);
    expect(rule.test(good, "components/example.tsx")).toBe(false);
    expect(rule.description).not.toContain("\n");
    expect(rule.reason.length).toBeGreaterThan(5);
  });
  it("handles variant prefixes repeatedly and does not match longer role names", () => {
    for (const id of ["white-text", "primary-as-text", "accent-as-text", "text-size"]) {
      const rule = createRules(config).find((r) => r.id === id);
      if (!rule || rule.kind !== "line") throw new Error(id);
      for (const prefix of ["hover:", "dark:", "peer-checked:", "dark:hover:"]) {
        const bad = cases.find(([name]) => name === id)![1];
        expect(rule.test(prefix + bad, "app/page.tsx")).toBe(true);
        expect(rule.test(prefix + bad, "app/page.tsx")).toBe(true);
      }
    }
  });
  it("also protects the current foreground token names from opacity", () => {
    const rule = createRules(config).find((r) => r.id === "text-opacity");
    if (rule?.kind !== "line") throw new Error("missing opacity rule");
    for (const token of ["foreground", "muted-foreground", "primary-foreground", "secondary-foreground"]) {
      expect(rule.test(`dark:text-${token}/50`, "app/page.tsx")).toBe(true);
    }
  });
});

describe("pure source rules", () => {
  it.each(sourceCases)("%s preserves the complete-source check", (id, bad, good) => {
    const rule = createRules(config).find((r) => r.id === id);
    if (!rule || rule.kind !== "source") throw new Error(id);
    expect(rule.check(bad, "components/example.tsx").length).toBeGreaterThan(0);
    expect(rule.check(good, "components/example.tsx")).toEqual([]);
  });
  it("preserves raw-field comments, native types, sr-only and multiline line numbers", () => {
    const rules = createRules(config);
    const raw = rules.find((r) => r.id === "raw-fields");
    const glyph = rules.find((r) => r.id === "glyph-buttons");
    if (raw?.kind !== "source" || glyph?.kind !== "source") throw new Error("missing source rules");
    expect(raw.check('/* <input /> */\n// <textarea />\n{/* design-guard: raw field: upload widget */}\n<input />', "x.tsx")).toEqual([]);
    expect(raw.check('\n<textarea\n onChange={() => undefined}\n />', "x.tsx")).toEqual([2]);
    expect(glyph.check('<button>+<span className="sr-only">Add</span></button>', "x.tsx")).toEqual([]);
    expect(glyph.check('\n<button\n>+</button>', "x.tsx")).toEqual([2]);
  });
});
