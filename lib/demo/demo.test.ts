import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_BRAND } from "@/lib/brand/default";
import { resolvePalette, brandContrastWarnings } from "@/lib/brand/roles";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";
import { fr } from "@/lib/i18n/fr";
import { it as itStrings } from "@/lib/i18n/it";
import { DEMO_COLORS, demoLogo, parseDemoBrand, withDemoBrand } from "./brand";
import { t } from "@/lib/i18n";
import { demoLanguages } from "./language";
import { demoShare } from "./share";
import { onTourPage, parseTourPlace, TOUR_STEPS, tourHref, tourPlace } from "./tour";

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
    TOUR_STEPS.forEach(({ href }, step) => expect(parseTourPlace(tourPlace({ step, href }))).toEqual({ step, href }));
    // "2": what the version before kept.
    for (const bad of [null, "", "-1 /", "x", "2", `${TOUR_STEPS.length} /`, "0 https://example.com"]) expect(parseTourPlace(bad)).toBeNull();
  });

  it("moves a step to another cycle and changes nothing else", () => {
    expect(TOUR_STEPS.map(({ href }) => tourHref(href, "cyc_x"))).toEqual([
      "/ordine?cycleId=cyc_x",
      "/storico?tab=movimenti",
      "/admin?tab=ciclo&view=ordini&cycle=cyc_x",
      "/admin?tab=ciclo&view=fornitore&cycle=cyc_x",
      "/admin?tab=cassa",
    ]);
  });

  it("knows whether its page is on screen", () => {
    const cassa = "/admin?tab=cassa";
    expect(onTourPage(cassa, "/admin", "tab=cassa&balance=negative")).toBe(true);
    expect(onTourPage(cassa, "/admin", "tab=soci")).toBe(false);
    expect(onTourPage(cassa, "/", "")).toBe(false);
  });
});

describe("a link to the demo", () => {
  it("shows what the app does, and only on the demo", () => {
    vi.stubEnv("DEMO_MODE", "");
    expect(demoShare()).toEqual({});
    vi.stubEnv("DEMO_MODE", "true");
    const { description, openGraph } = demoShare();
    expect(description).toContain(t.demo.share);
    const [image] = openGraph!.images as { url: string; width: number; height: number }[];
    // Width and height are in a PNG's first bytes.
    const png = readFileSync(`public${image.url}`);
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([image.width, image.height]);
    vi.unstubAllEnvs();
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
