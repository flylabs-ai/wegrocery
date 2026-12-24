import { t } from "@/lib/i18n";
import { formatNumber } from "@/lib/i18n/format";
import type { byWeight } from "@/lib/products/weight";

/** "Circa 1,5 kg: il prezzo finale dipende dal peso effettivo", under a product paid by weight. */
export function WeightNote({ product }: { product: NonNullable<ReturnType<typeof byWeight>> }) {
  return (
    <span className="tabular-nums">
      {t.order.byWeight(formatNumber(product.expectedKg))}
    </span>
  );
}
