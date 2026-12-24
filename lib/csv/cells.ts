import { MAX_WEIGHED_KG } from "@/lib/products/weight";

/** Diacritic-insensitive, case-insensitive, whitespace-normalized key, to match names written in a file. */
export function norm(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

/** What a spreadsheet cell holds, formula results and rich text unwrapped. */
export function plainCell(value: unknown): string | number | null {
  if (typeof value === "string" || typeof value === "number") return value;
  if (!value || typeof value !== "object") return null;
  const v = value as { result?: unknown; richText?: { text?: string }[]; text?: unknown };
  if (Array.isArray(v.richText)) return v.richText.map((part) => part.text ?? "").join("");
  if (v.result !== undefined) return plainCell(v.result);
  return v.text !== undefined ? plainCell(v.text) : null;
}

/** The kg in a cell ("1,72", "1.72 kg", "1720 g"): null when empty, NaN when it is not a weight. */
export function readKg(raw: unknown): number | null {
  const value = plainCell(raw);
  if (value === null) return raw && typeof raw === "object" ? NaN : null;
  let kg: number;
  if (typeof value === "number") {
    kg = value;
  } else {
    const text = value.trim().toLowerCase();
    if (!text || text === "-") return null;
    const m = /^(\d+(?:[.,]\d+)*|[.,]\d+)\s*(kg|gr?)?\.?$/.exec(text);
    if (!m) return NaN;
    // With both separators the last one is the decimal: "1.234,5".
    const decimal = Math.max(m[1].lastIndexOf(","), m[1].lastIndexOf("."));
    const whole = decimal < 0 ? m[1] : m[1].slice(0, decimal).replace(/[.,]/g, "");
    kg = Number(decimal < 0 ? whole : `${whole}.${m[1].slice(decimal + 1)}`);
    if (m[2]?.startsWith("g")) kg /= 1000;
  }
  const rounded = Math.round(kg * 1000) / 1000;
  return rounded >= 0 && rounded <= MAX_WEIGHED_KG ? rounded : NaN;
}
