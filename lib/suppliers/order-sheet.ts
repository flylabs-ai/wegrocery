import { t } from "@/lib/i18n";
import { formatMoney } from "@/lib/i18n/format";

// What a supplier receives with the order (drizzle/0063): the round-trip sheet
// with a column per member, or the quantities per product and nothing about
// who ordered them.
export type OrderSheet = "members" | "totals";

/** For a supplier created in the app; the ones already there keep 'members'. */
export const NEW_SUPPLIER_ORDER_SHEET: OrderSheet = "totals";

export function normalizeOrderSheet(value: unknown): OrderSheet {
  return value === "totals" ? "totals" : "members";
}

/** One product of an order, summed over the members: no member in it. */
export type OrderTotal = {
  name: string;
  variant: string | null;
  format: string | null;
  unitPrice: number;
  quantity: number;
  amount: number;
};

const oneLine = (value: string | null) => (value ?? "").replace(/\s+/g, " ").trim();

/** "12 × Zucca Delica (Bio), al kg": a line of the email and of the copied text. */
export function orderTotalLine(p: OrderTotal): string {
  const variant = oneLine(p.variant);
  const format = oneLine(p.format);
  return `${p.quantity} × ${oneLine(p.name)}${variant ? ` (${variant})` : ""}${format ? `, ${format}` : ""}`;
}

/** The order as plain text, to paste in a chat with the supplier. */
export function orderTotalsText(input: { orgName: string; cycleTitle: string; totals: readonly OrderTotal[]; grandTotal: number }): string {
  return [
    t.email.supplierOrderSubject(input.orgName, input.cycleTitle),
    "",
    ...input.totals.map((p) => `• ${orderTotalLine(p)}`),
    "",
    `${t.csv.totalOrder}: ${formatMoney(input.grandTotal)}`,
  ].join("\n");
}
