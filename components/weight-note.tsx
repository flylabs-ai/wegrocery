import { t } from "@/lib/i18n";
import { formatMoney, formatNumber } from "@/lib/i18n/format";
import { shownPricePerKg, type byWeight } from "@/lib/products/weight";

/** "Circa 1,5 kg, 8,00 €/kg: paghi il peso vero", next to a product paid by weight. */
export function WeightNote({ product }: { product: NonNullable<ReturnType<typeof byWeight>> }) {
  return (
    <span className="tabular-nums">
      {t.order.byWeight(formatNumber(product.expectedKg), formatMoney(shownPricePerKg(product)))}
    </span>
  );
}
