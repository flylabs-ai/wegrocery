// "See it with your name" in the public demo: the visitor's group name and
// colour, kept in their browser's cookie and laid over the brand of the pages
// they alone see. Nothing reaches the database, so visitors do not repaint
// each other's demo. Read by lib/brand/get-brand.ts, only with DEMO_MODE=true.
import { parseHex, mixHex, pickOn } from "@/lib/brand/contrast";
import type { BrandConfig } from "@/lib/brand/types";

export const DEMO_BRAND_COOKIE = "wegrocery_demo_brand";
export const DEMO_NAME_MAX = 30;
/** Suggested colours: any other one works too. */
export const DEMO_COLORS = ["#125641", "#ad521e", "#1f5fa8", "#7a3b8f", "#b3261e", "#e0a100"] as const;

export type DemoBrand = { name: string; color: string };

/** The cookie's value, or what the form sends: null unless both are usable. */
export function parseDemoBrand(raw: unknown): DemoBrand | null {
  let value = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (typeof value !== "object" || value === null) return null;
  const { name, color } = value as Record<string, unknown>;
  if (typeof name !== "string" || typeof color !== "string") return null;
  const clean = name.replace(/[\p{C}\s]+/gu, " ").trim();
  if (!clean || [...clean].length > DEMO_NAME_MAX || !/^#[0-9a-f]{6}$/i.test(color)) return null;
  return { name: clean, color: color.toLowerCase() };
}

/** A plain logo for a group that has not uploaded one: its initial on its colour. */
export function demoLogo({ name, color }: DemoBrand): string {
  const initial = /[\p{L}\p{N}]/u.exec(name)?.[0].toUpperCase() ?? "?";
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><rect width="96" height="96" rx="22" fill="${color}"/>` +
    `<text x="48" y="66" text-anchor="middle" font-family="Arial, sans-serif" font-size="52" font-weight="700" fill="${pickOn(color, "#2d2b29")}">${initial}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export function withDemoBrand(base: BrandConfig, demo: DemoBrand | null): BrandConfig {
  if (!demo || !parseHex(demo.color)) return base;
  return {
    ...base,
    appName: demo.name,
    shortName: demo.name,
    orgName: demo.name,
    logoUrl: demoLogo(demo),
    theme: { ...base.theme, primary: demo.color, primaryLight: mixHex(demo.color, "#ffffff", 0.12) },
  };
}
