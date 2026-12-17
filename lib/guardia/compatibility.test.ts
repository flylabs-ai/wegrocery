import { describe, expect, it } from "vitest";
import { scanSources } from "./scan";
import { createRules } from "./rules";
import { cases, sourceCases } from "./cases.test.data";
import { weGroceryConfig, stellarConfig } from "./profiles.test.data";

const profiles = {
  WeGrocery: weGroceryConfig({ it: { short: "FIVE WORDS SHOULD FAIL HERE", ok: "TWO WORDS" } }, (a, b) => a === b ? 1 : 5),
  Stellar: stellarConfig(),
};
const css = "--font-sans: var(--font-inter); --font-mono: var(--font-jetbrains-mono); h1, h2, h3 { font-family: var(--font-display); } --control-h: 40px; @media (pointer: coarse) { --control-h: 44px; } --danger: #123456; --warning: #123456; --inverse: #123456; --text-a: 12px; --text-b: 1rem; --text-c: 14px; --text-d: 16px; --text-e: 18px; --text-f: 20px;";
for (const [app, config] of Object.entries(profiles)) {
  describe(`${app} configured parity`, () => {
    const check = (file: string, text: string) => {
      const files: Record<string, string> = {
        "app/globals.css": css, "app/layout.tsx": 'import { Geist, Inter, JetBrains_Mono } from "next/font/google"',
        "package.json": '{"dependencies":{"@base-ui/react":"1","lucide-react":"1"}}', [file]: text,
      };
      return scanSources({ root: "/fixture", config,
        read: (absolute) => files[absolute.slice("/fixture/".length)],
        list: (absolute) => {
          const dir = absolute.slice("/fixture/".length);
          const names = new Map<string, boolean>();
          for (const name of Object.keys(files)) if (name.startsWith(`${dir}/`)) {
            const [part, ...rest] = name.slice(dir.length + 1).split("/"); names.set(part, rest.length > 0);
          }
          return [...names].map(([name, directory]) => ({ name, directory }));
        },
      });
    };
    for (const [id, bad, good] of [...cases, ...sourceCases]) {
      const rule = createRules(config).find((r) => r.id === id)!;
      if (Object.hasOwn(config.disabled ?? {}, id)) continue;
      const file = rule.scope === "tokens" ? "app/globals.css" : rule.scope === "layout" ? "app/layout.tsx" : rule.scope === "package" ? "package.json" : "components/example.tsx";
      it(`${id} rejects the existing guard's bad example`, () => {
        expect(check(file, bad).some((hit) => hit.rule === id)).toBe(true);
        expect(check(file, good).filter((hit) => hit.rule === id)).toEqual([]);
      });
    }
    it("keeps the existing valid baseline green", () => expect(check("components/example.tsx", "bg-card text-foreground")).toEqual([]));
  });
}
