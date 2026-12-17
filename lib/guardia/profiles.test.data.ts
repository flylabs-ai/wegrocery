import type { GuardiaConfig } from "./config";
import { RULE_IDS, type RuleId } from "./rules";

/** The README uses these settings; application imports stay in its config. */
export function weGroceryConfig(translations: Readonly<Record<string, unknown>>, contrastRatio: (a: string, b: string) => number): GuardiaConfig {
  return {
    dirs: ["app", "components"], libDirs: ["lib"], tokenFiles: ["app/globals.css"],
    layoutFiles: ["app/layout.tsx"], packageFile: "package.json", minTextPx: 12,
    translations, labelArguments: ["WeGrocery", 12], contrastRatio,
    disabled: {
      "hex-colors": "WeGrocery checks specific brand hex and arbitrary utilities; other literal colours were not forbidden by its guard.",
      "css-text-size": "WeGrocery did not check the CSS type scale in design-guard; preserve that scope.",
      "palette-colors": "Use palette-basic to preserve WeGrocery's original utility and palette list.",
    },
    exceptions: [
      { rule: "sheet-dialog", file: "components/ui/sheet.tsx", reason: "The shared Sheet implements the backdrop." },
      { rule: "sheet-dialog", file: "components/ui/confirm-dialog.tsx", reason: "The shared confirmation primitive implements the backdrop." },
      { rule: "drawn-svg", file: "components/movement-icon.tsx", reason: "Domain movement icons are intentionally custom." },
      { rule: "drawn-svg", file: "components/admin/tab-statistiche.tsx", reason: "Charts draw their own SVG." },
      { rule: "drawn-svg", file: "components/by-flylabs.tsx", reason: "The FlyLabs wordmark is a brand asset." },
      { rule: "raw-fields", file: "components/ui/**", reason: "Input primitives own the native fields." },
    ],
  };
}

export const STELLAR_RULES: readonly RuleId[] = ["hex-colors", "white-text", "primary-as-text", "text-size", "css-text-size", "palette-colors", "arbitrary-colors"];
export function stellarConfig(): GuardiaConfig {
  return {
    dirs: ["app", "components"], tokenFiles: ["app/globals.css"], minTextPx: 12,
    disabled: Object.fromEntries(RULE_IDS.filter((id) => !STELLAR_RULES.includes(id)).map((id) => [id,
      "WeGrocery-only check absent from Stellar's current style guard; adoption requires a separate style review.",
    ]).concat([["text-opacity", "Stellar currently fades foreground and muted-foreground in five UI locations; keep the existing guard green until a separate contrast review."]])),
    exceptions: [
      ...["hex-colors", "arbitrary-colors"].flatMap((rule) => [
        { rule: rule as RuleId, file: "app/manifest.ts", reason: "Browser manifest JSON cannot use CSS variables." },
        { rule: rule as RuleId, file: "app/apple-icon.tsx", reason: "next/og renders a PNG without the stylesheet." },
        { rule: rule as RuleId, file: "components/PlatformLogo.tsx", reason: "Third-party platform logos keep their brand colours." },
      ]),
      { rule: "hex-colors", file: "components/BrandMark.tsx", reason: "The existing guard excludes the product brand mark asset." },
    ],
  };
}
