import type { GuardiaConfig } from "./config";

export const config: GuardiaConfig = {
  dirs: ["app", "components"], libDirs: ["lib"], tokenFiles: ["app/globals.css"],
  layoutFiles: ["app/layout.tsx"], packageFile: "package.json",
  translations: { it: { short: "FOUR WORDS AT THE MOST", ok: "TWO WORDS" } },
  contrastRatio: (a, b) => a === b ? 1 : 5,
};

// Independent examples from the two existing guards, not generated from their patterns.
export const cases: [string, string, string][] = [
  ["palette-brand", "bg-brand-orange", "bg-primary"],
  ["text-neutral", "text-neutral/50", "text-neutral-foreground"],
  ["legacy-classes", "hover:border-t-brand-gray", "hover:border-t-border"],
  ["white-on-brand", "peer-checked:bg-primary hover:text-white", "bg-primary text-primary-foreground"],
  ["text-opacity", "dark:text-primary-text/50", "text-primary-text"],
  ["primary-as-text", "hover:text-primary/50", "text-primary-text"],
  ["accent-as-text", "dark:text-accent", "text-accent-text"],
  ["white-surface", "hover:bg-white", "bg-card"],
  ["white-text", "dark:text-white", "text-primary-foreground"],
  ["foreground-fill", "hover:bg-foreground", "bg-inverse"],
  ["faint-overlay", "bg-black/10", "bg-black/40"],
  ["mono-style", "font-mono text-[11px]", "label-caps"],
  ["compact-controls", "hover:min-h-9", "min-h-[var(--control-h)]"],
  ["card-shadow", "border border-border bg-card p-4 shadow-sm", "border border-border bg-card p-4"],
  ["spacing-pixels", "dark:gap-x-[18px]", "gap-x-4.5"],
  ["text-size", "peer-checked:text-[0.7rem]", "text-[12px]"],
  ["brand-hex", "#a07020", "var(--primary)"],
  ["radius-pixels", "hover:rounded-[14px]", "rounded-card"],
  ["hex-colors", "#aabbcc", "var(--foreground)"],
  ["arbitrary-colors", "hover:fill-[#abc]", "fill-primary"],
  ["warning-hex", "#b45309", "text-warning"],
  ["focus-outline", "focus-visible:ring-2", "focus-visible:underline"],
  ["browser-confirm", "window.confirm(\"Delete?\")", "openConfirmDialog()"],
  ["palette-basic", "hover:bg-red-500", "bg-danger"],
  ["palette-colors", "dark:stroke-fuchsia-500", "stroke-primary"],
  ["sheet-dialog", "fixed inset-0", "relative"],
  ["base-ui", 'import "@radix-ui/react-dialog"', 'import "@base-ui/react/dialog"'],
  ["drawn-svg", "<svg viewBox=\"0 0 10 10\">", "<Check />"],
  ["icon-glyphs", "<span aria-hidden>✕</span>", "<X />"],
];

export const sourceCases: [string, string, string][] = [
  ["raw-fields", '<input\n onChange={() => undefined}\n type="text" />', '<input type="checkbox" />'],
  ["glyph-buttons", '<button\n onClick={() => undefined}>\n +\n</button>', '<button aria-label="Add">+</button>'],
  ["mono-words", 'label-caps\n{t.short}', 'label-caps\n{t.ok}'],
  ["font-layout", 'import { Geist_Mono } from "next/font/google"', 'import { Geist, Inter, JetBrains_Mono } from "next/font/google"'],
  ["font-css", '--font-sans: var(--font-geist);', '--font-sans: var(--font-inter); --font-mono: var(--font-jetbrains-mono); h1, h2, h3 { font-family: var(--font-display); }'],
  ["control-css", '--control-h: 32px;', '--control-h: 40px; @media (pointer: coarse) { --control-h: 44px; }'],
  ["fixed-contrast", '--danger: #ffffff; --warning: #ffffff; --inverse: #ffffff;', '--danger: #123456; --warning: #123456; --inverse: #123456;'],
  ["css-text-size", '--text-a: 10px;', '--text-a: 12px; --text-b: 1rem; --text-c: 14px; --text-d: 16px; --text-e: 18px; --text-f: 20px;'],
  ["legacy-css", '--color-brand-gray: #abc;', '--color-muted-foreground: var(--muted-foreground);'],
  ["ui-dependencies", '{"dependencies":{"@radix-ui/react-dialog":"1"}}', '{"dependencies":{"@base-ui/react":"1","lucide-react":"1"}}'],
];
