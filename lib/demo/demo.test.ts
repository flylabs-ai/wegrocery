import { describe, expect, it } from "vitest";
import { DEFAULT_BRAND } from "@/lib/brand/default";
import { resolvePalette, brandContrastWarnings } from "@/lib/brand/roles";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";
import { fr } from "@/lib/i18n/fr";
import { it as itStrings } from "@/lib/i18n/it";
import { DEMO_COLORS, demoLogo, parseDemoBrand, withDemoBrand } from "./brand";
import { demoLanguages } from "./language";
import { onTourPage, parseTourStep, TOUR_STEPS } from "./tour";

describe("the visitor's own brand", () => {
  it("takes a name and a colour, from the form or from the cookie", () => {
    expect(parseDemoBrand({ name: "  GAS   Nord ", color: "#1F5FA8" })).toEqual({ name: "GAS Nord", color: "#1f5fa8" });
    expect(parseDemoBrand('{"name":"GAS Nord","color":"#1f5fa8"}')).toEqual({ name: "GAS Nord", color: "#1f5fa8" });
  });

  it("refuses anything else: the colour goes into a stylesheet", () => {
    for (const bad of [
      null, "", "x", "{}", [], { name: "", color: "#123456" }, { name: "a".repeat(31), color: "#123456" },
      { name: "GAS", color: "red" }, { name: "GAS", color: "#123456;}</style>" }, { name: 1, color: "#123456" },
    ]) expect(parseDemoBrand(bad)).toBeNull();
  });

  it("changes name, logo and main colour, and nothing else", () => {
    const b = withDemoBrand(DEFAULT_BRAND, { name: "GAS Nord", color: "#1f5fa8" });
    expect(b).toMatchObject({ appName: "GAS Nord", supportEmail: DEFAULT_BRAND.supportEmail });
    expect(resolvePalette(b.theme).primary).toBe("#1f5fa8");
    expect(withDemoBrand(DEFAULT_BRAND, null)).toBe(DEFAULT_BRAND);
  });

  it("draws a logo that no name can break out of", () => {
    const svg = decodeURIComponent(demoLogo({ name: "<script>", color: "#1f5fa8" }));
    expect(svg).toContain(">S</text>");
    expect(svg).not.toContain("<script");
    expect(decodeURIComponent(demoLogo({ name: "!!", color: "#1f5fa8" }))).toContain(">?</text>");
  });

  it("suggests colours that read well", () => {
    for (const color of DEMO_COLORS) expect(brandContrastWarnings(withDemoBrand(DEFAULT_BRAND, { name: "x", color }).theme)).toEqual([]);
  });
});

describe("the guided tour", () => {
  it("has a text for every step and a name for every colour, in the four languages", () => {
    for (const lang of [itStrings, en, es, fr]) {
      expect(lang.demo.tour.steps).toHaveLength(TOUR_STEPS.length);
      expect(lang.demo.brand.colorNames).toHaveLength(DEMO_COLORS.length);
    }
  });

  it("resumes only at a step it has", () => {
    expect(parseTourStep("0")).toBe(0);
    expect(parseTourStep(String(TOUR_STEPS.length))).toBeNull();
    for (const bad of [null, "", "-1", "x"]) expect(parseTourStep(bad)).toBeNull();
  });

  it("knows whether its page is on screen", () => {
    const cassa = { profile: "admin", href: "/admin?tab=cassa" } as const;
    expect(onTourPage(cassa, "/admin", "tab=cassa&balance=negative")).toBe(true);
    expect(onTourPage(cassa, "/admin", "tab=soci")).toBe(false);
    expect(onTourPage(cassa, "/", "")).toBe(false);
  });
});

describe("the language switch", () => {
  const url = "https://demo.example.com";
  it("links the other language only", () => {
    expect(demoLanguages("en", url)).toEqual([
      { code: "it", name: "Italiano", href: "https://demo.example.com/" },
      { code: "en", name: "English", href: null },
    ]);
    expect(demoLanguages("it", url)!.map((l) => l.href)).toEqual([null, "https://demo.example.com/"]);
  });

  it("stays away without a twin demo, with a bad address or in a third language", () => {
    for (const bad of [undefined, "", "demo", "http://demo.example.com", "javascript:alert(1)"]) expect(demoLanguages("en", bad)).toBeNull();
    expect(demoLanguages("fr", url)).toBeNull();
  });
});
