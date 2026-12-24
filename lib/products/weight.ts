// Products paid by weight (drizzle/0064_weighed_products.sql): members order
// pieces, each with an expected weight, and pay what theirs really weighs.

export const MAX_EXPECTED_KG = 1000;
export const MAX_WEIGHED_KG = 9_999.999;

/** The kg typed for one piece: null when empty, "invalid" when it is not a weight. */
export function parseExpectedWeight(raw: string | null | undefined): number | null | "invalid" {
  const text = raw?.trim().replace(",", ".") ?? "";
  if (!text) return null;
  if (!/^\d{1,4}(\.\d{1,3})?$/.test(text)) return "invalid";
  const kg = Number(text);
  return kg > 0 && kg <= MAX_EXPECTED_KG ? kg : "invalid";
}

type Priced = {
  /** The price of one piece, in cents: what the member agreed to. */
  unitPriceCents: number;
  /** The price per kg written on the product, for reference (price_per_kg). */
  pricePerKg: number | null;
  expectedKg: number;
};

// The written price per kg is for reference only and is often wrong (a price
// column mapped twice in an import), so it counts only when it gives back the
// price of the piece at its expected weight.
function writtenRateCents({ unitPriceCents, pricePerKg, expectedKg }: Priced): number | null {
  if (pricePerKg === null || !(pricePerKg > 0)) return null;
  const rate = Math.round(pricePerKg * 100);
  return Math.round((rate * Math.round(expectedKg * 1000)) / 1000) === unitPriceCents ? rate : null;
}

/** What the member reads: the price per kg the piece is really sold at, in euros. */
export function shownPricePerKg(product: Priced): number {
  const rate = writtenRateCents(product) ?? Math.round(product.unitPriceCents / product.expectedKg);
  return rate / 100;
}

/** The same cost as a spreadsheet formula, in euros, for the kg in `cell`. */
export function weighedCostFormula(product: Priced, cell: string): string {
  const rate = writtenRateCents(product);
  return rate !== null
    ? `ROUND(${cell}*${rate / 100},2)`
    : `ROUND(${cell}*${product.unitPriceCents / 100}/${product.expectedKg},2)`;
}

/** The cost of `kg`, in cents. Integer grams and cents, so no half cent is lost to a float. */
export function weighedCostCents(product: Priced, kg: number): number {
  const grams = Math.round(kg * 1000);
  const rate = writtenRateCents(product);
  return rate !== null
    ? Math.round((grams * rate) / 1000)
    : Math.round((grams * product.unitPriceCents) / Math.round(product.expectedKg * 1000));
}

/** A product row (catalogue or cycle) as `weighedCostCents` reads it, null when not paid by weight. */
export function byWeight(row: {
  unitPrice: string | number;
  pricePerKg: string | null | undefined;
  expectedWeightKg: string | null | undefined;
}): Priced | null {
  const expectedKg = Number(row.expectedWeightKg ?? 0);
  if (!(expectedKg > 0)) return null;
  return {
    unitPriceCents: Math.round(Number(row.unitPrice) * 100),
    pricePerKg: row.pricePerKg == null ? null : Number(row.pricePerKg),
    expectedKg,
  };
}
