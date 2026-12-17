import type { GuardiaConfig } from "./lib/guardia/config";
import { it } from "./lib/i18n/it";
import { en } from "./lib/i18n/en";
import { contrastRatio } from "./lib/brand/contrast";

const config: GuardiaConfig = {
    dirs: ["app", "components"], libDirs: ["lib"], tokenFiles: ["app/globals.css"],
    layoutFiles: ["app/layout.tsx"], packageFile: "package.json", minTextPx: 12,
    translations: { it, en }, labelArguments: ["WeGrocery", 12], contrastRatio,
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
export default config;
