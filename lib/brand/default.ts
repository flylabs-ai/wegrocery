import type { BrandConfig, BrandTheme } from "./types";

// WeGrocery's own colours, from its logo. They belong to the product (the
// demo, a fresh installation) and never reach a group that has its own name:
// see groupTheme().
export const WEGROCERY_THEME: BrandTheme = {
  primary: "#125641",
  primaryLight: "#e4efe9",
  accent: "#5c7937",
  accentLight: "#eef3e4",
  background: "#faf8f5",
  frame: "#dedbd2",
};

export const DEFAULT_BRAND: BrandConfig = {
  appName: "WeGrocery",
  shortName: "WeGrocery",
  description: "Group orders, shared ledger and supplier management for buying clubs and food co-ops",
  orgName: "WeGrocery",
  locale: "en",
  currency: "EUR",
  logoUrl: "/logo.png",
  supportEmail: "hello@example.com",
  techEmail: "hello@example.com",
  archiveCcEmail: null,
  headerShowName: true,
  flylabsSignature: true,
  privacyUrl: null,
  termsUrl: null,
  membershipUrl: null,
  minBalance: null,
  bankTransfer: null,
  theme: WEGROCERY_THEME,
};

/**
 * The colours a deploy starts from. A group with its own name and no colours
 * keeps the neutral palette of the kit (lib/brand/tokens.ts), so a change to
 * WeGrocery's look never repaints an installation that did not ask for it.
 */
export function groupTheme(appName: unknown): BrandTheme {
  return appName === undefined || appName === DEFAULT_BRAND.appName ? WEGROCERY_THEME : {};
}
