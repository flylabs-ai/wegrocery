import type { GuardiaConfig } from "./config";

export const RULE_IDS = [
  "palette-brand", "text-neutral", "legacy-classes", "white-on-brand", "text-opacity",
  "primary-as-text", "accent-as-text", "white-surface", "white-text", "foreground-fill", "faint-overlay",
  "mono-style", "compact-controls", "card-shadow", "spacing-pixels", "text-size", "brand-hex",
  "radius-pixels", "hex-colors", "arbitrary-colors", "warning-hex", "focus-outline", "browser-confirm",
  "palette-basic", "palette-colors", "sheet-dialog", "base-ui", "drawn-svg", "icon-glyphs",
  "raw-fields", "glyph-buttons", "mono-words", "font-layout", "font-css", "control-css",
  "fixed-contrast", "css-text-size", "legacy-css", "ui-dependencies",
] as const;
export type RuleId = typeof RULE_IDS[number];
type Metadata = { id: RuleId; description: string; reason: string };
export type GuardRule = Metadata & (
  | { kind: "line"; scope: "ui" | "all"; test: (line: string, file: string) => boolean }
  | { kind: "source"; scope: "ui" | "tokens" | "layout" | "package"; check: (source: string, file: string) => number[] }
);

const lineNumber = (source: string, index: number): number => source.slice(0, index).split("\n").length;
const allMatches = (source: string, re: RegExp): number[] => [...source.matchAll(re)].map((match) => lineNumber(source, match.index));
const required = (source: string, expressions: RegExp[]): number[] => expressions.every((re) => re.test(source)) ? [] : [1];
const mono = /(?<![\w-])(font-mono|label-caps)(?![\w-])/;
const glyphs = /^[✕✎✏×+−\-⋯…⇅↑↓←→🗑️\s]+$/u;

/** Keep newlines while ignoring comments, as in WeGrocery's existing guard. */
function uncomment(source: string): string {
  return source.replace(/(?<=^|[{\s])\/\*[\s\S]*?\*\//gm, (comment) => comment.replace(/[^\n]/g, " "))
    .replace(/(?<=^|\s)\/\/[^\n]*/gm, "");
}
function tagEnd(source: string, start: number): number {
  let end = start;
  do end = source.indexOf(">", end + 1);
  while (end !== -1 && source[end - 1] === "=");
  return end;
}
function rawFields(source: string): number[] {
  const code = uncomment(source);
  const lines = source.split("\n");
  const hits: number[] = [];
  for (const match of code.matchAll(/<(input|textarea|select)(?=[\s/>])/g)) {
    const line = lineNumber(code, match.index);
    if (/design-guard: raw field/.test(lines[line - 2] ?? "")) continue;
    const type = code.slice(match.index, tagEnd(code, match.index)).match(/\stype="([^"]*)"/)?.[1];
    if (match[1] === "input" && type && /^(checkbox|radio|file|hidden|color|range)$/.test(type)) continue;
    hits.push(line);
  }
  return hits;
}
function glyphButtons(source: string): number[] {
  const hits: number[] = [];
  let at = 0;
  while ((at = source.indexOf("<button", at)) !== -1) {
    const close = source.indexOf("</button>", at);
    if (close === -1) break;
    const end = tagEnd(source, at);
    const tag = source.slice(at, end);
    const text = source.slice(end + 1, close).replace(/<span[^>]*sr-only[^>]*>[^<]*<\/span>/g, "sr-only")
      .replace(/<[^>]*>/g, "").replace(/\{["'`]([^"'`]*)["'`]\}/g, "$1");
    if (text.trim() && glyphs.test(text) && !/aria-label/.test(tag)) hits.push(lineNumber(source, at));
    at = close;
  }
  return hits;
}

/** Pure predicates. true means a violation; no source text is returned. */
export function createRules(config: GuardiaConfig): GuardRule[] {
  const rules: GuardRule[] = [];
  const line = (id: RuleId, description: string, reason: string, re: RegExp, scope: "ui" | "all" = "ui") => {
    rules.push({ id, description, reason, kind: "line", scope, test: (text) => re.test(text) });
  };
  const source = (id: RuleId, description: string, reason: string, scope: "ui" | "tokens" | "layout" | "package", check: (text: string, file: string) => number[]) => {
    rules.push({ id, description, reason, kind: "source", scope, check });
  };
  line("palette-brand", "Use role names instead of brand palette names.", "Playbook 2.2: brand independence", /brand-(orange|teal)/);
  line("text-neutral", "Do not use the fill-only neutral as text.", "Contrast: neutral is a fill", /(?<![\w-])text-neutral(?![\w-])/);
  line("legacy-classes", "Use current Playbook token names.", "Playbook 2.2: renamed role tokens", /(?<![\w-])(?:[\w-]+:)*(?:bg|text|border(?:-[trblxyse])?|ring(?:-offset)?|fill|stroke|from|to|via|outline|divide|decoration|caret|shadow)-(?:brand-[a-z-]+|surface|muted|primary-soft|accent-soft|danger-soft|danger-text|on-(?:primary|accent|danger|warning|inverse))(?![\w-])/, "all");
  const fill = String.raw`(?<![\w-])bg-(primary|accent)(?![-/\w])`;
  const white = String.raw`(?<![\w-])text-white(?![-\w])`;
  line("white-on-brand", "Do not put white text on a brand fill.", "Contrast: use the computed foreground", new RegExp(`${fill}.*${white}|${white}.*${fill}`));
  line("text-opacity", "Do not fade measured text tokens.", "Contrast: opacity invalidates the measurement", /text-((primary|accent)-text|(?:[a-z]+-)*foreground|muted|destructive|warning|success)\/\d/);
  line("primary-as-text", "Use primary-text instead of the primary fill.", "Contrast: fills are not text colours", /(?<![\w-])text-primary(?![-\w])/);
  line("accent-as-text", "Use accent-text instead of the accent fill.", "Contrast: fills are not text colours", /(?<![\w-])text-accent(?![-\w])/);
  line("white-surface", "Use surface role tokens instead of white fills.", "Dark theme: surfaces must change", /(?<![\w-])(?:[a-z-]+:)*bg-white(?![\w-])/);
  line("white-text", "Use a foreground role instead of white text.", "Contrast and dark theme: paired foreground", /(?<![\w-])text-white(?![-\w])/);
  line("foreground-fill", "Do not paint surfaces with the text foreground.", "Dark theme: use inverse or card", /(?<![\w-])(?:[a-z-]+:)*bg-foreground(?![\w-])/);
  line("faint-overlay", "Keep black overlays above the faint range.", "Contrast: a sheet needs a visible backdrop", /bg-black\/(\[0\.\d+\]|[0-9]|1[0-5])(?![\w-])/);
  rules.push({ id: "mono-style", description: "Keep mono for uppercase labels at least 12 px.", reason: "Playbook 2.1: readable short labels", kind: "line", scope: "ui", test: (text) => mono.test(text) && (!/uppercase|label-caps/.test(text) || !/text-label|label-caps|text-\[1[2-9]px\]/.test(text)) });
  line("compact-controls", "Size compact controls with control-h.", "Playbook 2.6: mouse and touch targets", /(?<![\w-])min-h-(8|9|10)(?![\w-])/);
  line("card-shadow", "Draw cards with a border without shadow.", "Playbook 2.9: card hierarchy", /border border-border bg-card (p-[46] )?shadow-sm/);
  line("spacing-pixels", "Use the spacing scale rather than arbitrary pixels.", "Playbook 2.1: consistent spacing", /(?<![\w-])-?(?:(?:p|m)[xytblr]?|gap(?:-[xy])?|space-[xy])-\[\d+px(?:_\d+px){0,2}\]/);
  rules.push({ id: "text-size", description: "Keep arbitrary text sizes above the configured minimum.", reason: "Playbook 2.4: readable text", kind: "line", scope: "ui", test: (text) => [...text.matchAll(/text-\[([\d.]+)(px|rem)\]/g)].some(([, value, unit]) => Number(value) * (unit === "rem" ? 16 : 1) < (config.minTextPx ?? 12)) });
  line("brand-hex", "Do not embed the former brand hex values.", "Playbook 2.2: use theme tokens", /#(a07020|f5a623|f9c8c8)/i);
  line("radius-pixels", "Use the radius scale instead of fixed pixels.", "Playbook 2.2: shape tokens", /rounded-\[\d+px\]/);
  line("hex-colors", "Explain every hand-written hex colour with a file exception.", "Playbook 2.2: colour tokens", /#[0-9a-f]{6}\b|#[0-9a-f]{3}\b(?![\w-])/i);
  line("arbitrary-colors", "Do not bypass tokens with arbitrary hex utilities.", "Playbook 2.2: measured role colours", /(bg|text|border|fill|stroke)-\[#/i);
  line("warning-hex", "Use warning instead of its fixed hex value.", "Playbook 2.2: warning role", /#b45309/i);
  line("focus-outline", "Leave keyboard focus to the global outline.", "Contrast: visible keyboard focus", /focus(-visible)?:(outline-none|ring-)/);
  line("browser-confirm", "Use ConfirmDialog instead of window.confirm.", "Playbook 2.7: consistent accessible dialogs", /window\.confirm\(/);
  line("palette-basic", "Use role tokens instead of the original palette utilities.", "Playbook 2.2: WeGrocery palette coverage", /\b(bg|text|border|ring)-(red|green|blue|amber|yellow|orange|teal|gray|slate|zinc|emerald|rose|sky|indigo|purple)-\d{2,3}\b/);
  line("palette-colors", "Use role tokens instead of any Tailwind palette utility.", "Playbook 2.2: Stellar palette coverage", /\b(bg|text|border|ring|fill|stroke|from|to|via)-(red|green|blue|amber|yellow|orange|teal|gray|slate|zinc|neutral|stone|emerald|rose|sky|indigo|purple|pink|lime|cyan|violet|fuchsia)-\d{2,3}\b/);
  line("sheet-dialog", "Open dialogs through the shared Sheet.", "Playbook 2.7: focus and dismissal behaviour", /fixed inset-0/);
  line("base-ui", "Build interface primitives on Base UI.", "Playbook 2.7: shared accessible components", /@radix-ui\//);
  line("drawn-svg", "Draw interface icons with lucide.", "Playbook 2.7: consistent icon language", /<svg[\s>]/);
  line("icon-glyphs", "Use icons rather than close, more or edit text glyphs.", "Playbook 2.7: accessible interface icons", /<span aria-hidden>[✕⋯✎]<\/span>|^\s*[✕⋯✎]( \{|$)/u);
  source("raw-fields", "Use Input, Textarea and NativeSelect for text fields.", "Contrast: shared control borders", "ui", rawFields);
  source("glyph-buttons", "Give glyph-only buttons an accessible name.", "Accessibility: screen-reader button names", "ui", glyphButtons);
  source("mono-words", "Keep translated mono labels to at most four words.", "Playbook 2.1: short uppercase labels", "ui", (text) => {
    if (!config.translations) throw new Error("mono-words requires translations");
    const lines = text.split("\n");
    return lines.flatMap((row, index) => {
      if (!mono.test(row)) return [];
      for (const match of lines.slice(index, index + 3).join(" ").matchAll(/\bt\.([\w.]+)/g)) {
        for (const dictionary of Object.values(config.translations!)) {
          let value: unknown = dictionary;
          for (const key of match[1].split(".")) value = (value as Record<string, unknown> | undefined)?.[key];
          if (typeof value === "function") value = (value as (...args: unknown[]) => unknown)(...(config.labelArguments ?? []));
          if (typeof value === "string" && value.trim().split(/\s+/).length > 4) return [index + 1];
        }
      }
      return [];
    });
  });
  source("font-layout", "Load Geist, Inter and JetBrains Mono through next/font.", "Playbook 2.1: shared font families", "layout", (text) => /Geist_Mono/.test(text) ? [1] : required(text, [/import \{ Geist, Inter, JetBrains_Mono \} from "next\/font\/google"/]));
  source("font-css", "Map text, mono and headings to their font roles.", "Playbook 2.1: typography roles", "tokens", (text) => required(text, [/--font-sans: var\(--font-inter\)/, /--font-mono: var\(--font-jetbrains-mono\)/, /h1,\s*h2,\s*h3 \{\s*font-family: var\(--font-display\)/]));
  source("control-css", "Keep control-h at 40 px and 44 px on touch.", "Playbook 2.6: touch targets", "tokens", (text) => required(text, [/--control-h: 40px/, /pointer: coarse[\s\S]*--control-h: 44px/]));
  source("fixed-contrast", "Keep fixed danger, warning and inverse fills AA with white.", "Contrast: at least 4.5 to 1", "tokens", (text) => {
    if (!config.contrastRatio) throw new Error("fixed-contrast requires contrastRatio");
    const invalid = ["danger", "warning", "inverse"].some((name) => {
      const hex = text.match(new RegExp(`--${name}: (#[0-9a-f]{6})`, "i"))?.[1];
      return !hex || !(config.contrastRatio!(hex, "#ffffff") >= 4.5);
    });
    return invalid ? [1] : [];
  });
  source("css-text-size", "Keep the CSS type scale and font sizes above the minimum.", "Playbook 2.4: readable stylesheet text", "tokens", (text) => {
    const matches = [...text.matchAll(/(?:--text-[a-z]+|font-size):\s*([\d.]+)(rem|px)/g)];
    if (matches.length <= 5) return [1];
    return matches.filter(([, value, unit]) => Number(value) * (unit === "rem" ? 16 : 1) < (config.minTextPx ?? 12)).map((match) => lineNumber(text, match.index));
  });
  source("legacy-css", "Remove legacy token declarations from the stylesheet.", "Playbook 2.2: current role names", "tokens", (text) => allMatches(text, /--(?:color-)?(?:brand-|surface|near-blk|warm-wh|gray|on-|danger-text|danger-soft|primary-soft|accent-soft)/g));
  source("ui-dependencies", "Depend on Base UI and lucide without Radix UI packages.", "Playbook 2.7: one component foundation", "package", (text) => {
    const pkg = JSON.parse(text) as { dependencies?: Record<string, unknown> };
    const names = Object.keys(pkg.dependencies ?? {});
    return names.includes("@base-ui/react") && names.includes("lucide-react") && !names.some((name) => name.startsWith("@radix-ui/")) ? [] : [1];
  });
  return rules;
}
