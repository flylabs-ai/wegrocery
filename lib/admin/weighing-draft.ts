import type { WeighingLine, WeighingProduct } from "@/lib/actions/delivery";
import type { WeighingChange } from "@/lib/admin/delivery";
import { weighedCostCents } from "@/lib/products/weight";

/** The kg typed for one member: null when empty (as ordered), NaN when it is not a weight. */
export function parseWeighedKg(value: string): number | null {
  const text = value.trim().replace(",", ".");
  if (!text) return null;
  return /^(?:\d{1,4}(?:\.\d{0,3})?|\.\d{1,3})$/.test(text) ? Number(text) : NaN;
}

export type WeighedLine = {
  kg: number | null;
  invalid: boolean;
  /** What the line costs with this weight. */
  costCents: number;
  /** More than one and a half times what was expected: likely a slip. */
  heavy: boolean;
  changed: boolean;
};

/** One line with what is typed for it (undefined = not touched). */
export function weighedLine(product: Omit<WeighingProduct, "lines">, line: WeighingLine, typed: string | undefined): WeighedLine {
  const kg = typed === undefined ? line.weighedKg : parseWeighedKg(typed);
  const invalid = Number.isNaN(kg);
  const untouched = typed === undefined || kg === line.weighedKg;
  if (invalid || untouched) {
    return { kg, invalid, costCents: line.currentTotalCents, heavy: false, changed: invalid };
  }
  return {
    kg,
    invalid,
    costCents: kg === null
      ? line.orderedTotalCents
      : weighedCostCents({ unitPriceCents: line.unitPriceCents, pricePerKg: product.pricePerKg, expectedKg: product.expectedKg }, kg),
    heavy: kg !== null && kg > product.expectedKg * line.orderedQuantity * 1.5,
    changed: true,
  };
}

/** What the typed weights change, over every product of the cycle. */
export function weighingDraft(products: readonly WeighingProduct[], typed: Readonly<Record<string, string>>) {
  const changes: WeighingChange[] = [];
  const invalidLines = new Set<string>();
  const heavy: { product: string; member: string; kg: number }[] = [];
  for (const product of products) {
    for (const line of product.lines) {
      const result = weighedLine(product, line, typed[line.orderLineId]);
      if (result.invalid) invalidLines.add(line.orderLineId);
      else if (result.changed) {
        changes.push({ orderLineId: line.orderLineId, kg: result.kg });
        if (result.heavy) heavy.push({ product: product.name, member: line.memberName, kg: result.kg as number });
      }
    }
  }
  return { changes, invalidLines, heavy };
}

// The typed weights stay on this device until they are applied: a phone that
// locks at the scales, or orders that changed meanwhile, lose nothing. Only
// line ids and numbers, no names.
const key = (cycleId: string) => `wegrocery:weighings:${cycleId}`;

export function readTypedWeights(cycleId: string): Record<string, string> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key(cycleId)) ?? "{}");
    if (!saved || typeof saved !== "object") return {};
    return Object.fromEntries(Object.entries(saved).filter((e): e is [string, string] => typeof e[1] === "string"));
  } catch {
    return {};
  }
}

export function saveTypedWeights(cycleId: string, typed: Readonly<Record<string, string>>): void {
  try {
    if (Object.keys(typed).length > 0) localStorage.setItem(key(cycleId), JSON.stringify(typed));
    else localStorage.removeItem(key(cycleId));
  } catch {
    // Private browsing or a full store: the weights live until the page closes.
  }
}
