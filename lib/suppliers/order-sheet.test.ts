import { describe, expect, it } from "vitest";
import { supplierOrderEmail } from "@/lib/email/templates";
import { t } from "@/lib/i18n";
import { formatMoney } from "@/lib/i18n/format";
import { normalizeOrderSheet, orderTotalLine, orderTotalsText } from "./order-sheet";

const zucca = { name: "Zucca  Delica", variant: "Bio", format: "al kg", unitPrice: 2.4, quantity: 12, amount: 28.8 };
const pane = { name: "Pane", variant: null, format: null, unitPrice: 5.5, quantity: 1, amount: 5.5 };

describe("order sheet of a supplier", () => {
  it("reads anything unknown as the sheet by member, what every supplier received before", () => {
    expect(["totals", "members", "", null, undefined, "x"].map(normalizeOrderSheet)).toEqual([
      "totals", "members", "members", "members", "members", "members",
    ]);
  });

  it("writes a product on one line, with variety and format only when there are any", () => {
    expect(orderTotalLine(zucca)).toBe("12 × Zucca Delica (Bio), al kg");
    expect(orderTotalLine(pane)).toBe("1 × Pane");
  });

  it("copies the order as text with its total", () => {
    const text = orderTotalsText({ orgName: "GAS Prova", cycleTitle: "Verdura", totals: [zucca, pane], grandTotal: 34.3 });
    expect(text).toContain("• 12 × Zucca Delica (Bio), al kg\n• 1 × Pane\n");
    expect(text.endsWith(`${t.csv.totalOrder}: ${formatMoney(34.3)}`)).toBe(true);
  });

  it("lists the products in the totals email, and mentions members only in the other one", () => {
    const base = { cycleTitle: "Verdura", pickupDate: null, grandTotal: 34.3, productCount: 2, memberCount: 7 };
    const totals = supplierOrderEmail({ ...base, totals: [zucca, pane] });
    const members = supplierOrderEmail(base);
    expect(totals.subject).toBe(members.subject);
    expect(totals.text).toContain("• 12 × Zucca Delica (Bio), al kg");
    expect(totals.text).not.toMatch(/\bmembers?\b|\bsoci/i);
    expect(members.text).toContain("7");
  });
});
