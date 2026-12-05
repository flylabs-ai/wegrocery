import { t } from "@/lib/i18n";
import type { OrderTotalBreakdown, OrderTotalRow } from "@/lib/payments/order-payment";
import { formatEur } from "@/lib/utils";

export function orderTotalRowLabel(kind: OrderTotalRow["kind"]): string {
  switch (kind) {
    case "products":
      return t.order.pay.products;
    case "shipping":
      return t.order.pay.shipping;
    case "fee":
      return t.order.pay.fee;
    case "feeEstimate":
      return t.order.feeEstimateLabel;
    case "deposit":
      return t.order.pay.deposit;
  }
}

// What an order's total is made of (orderTotalBreakdown), then the total and
// the line the order page shows under it: on a card cycle, shipping and
// weighing settle at the close; on a wallet cycle, the fee is charged then.
export function OrderTotalLines({ breakdown, className }: { breakdown: OrderTotalBreakdown; className?: string }) {
  const hint = breakdown.rows.some((r) => r.kind === "feeEstimate")
    ? t.order.feeEstimateHint
    : breakdown.rows.some((r) => r.kind !== "products")
      ? t.order.pay.feeHint
      : null;
  return (
    <div className={className}>
      <dl className="space-y-0.5 text-[14px] text-secondary-foreground">
        {breakdown.rows.map((r) => (
          <div key={r.kind} className="flex justify-between gap-3">
            <dt>{orderTotalRowLabel(r.kind)}</dt>
            <dd className="tabular-nums text-foreground">{formatEur(r.cents / 100)}</dd>
          </div>
        ))}
        <div className="flex justify-between gap-3 border-t border-border pt-1 font-bold text-foreground">
          <dt>{t.order.totalOrder}</dt>
          <dd className="tabular-nums">{formatEur(breakdown.totalCents / 100)}</dd>
        </div>
      </dl>
      {hint && <p className="mt-1.5 text-[13px] leading-[1.45] text-muted-foreground">{hint}</p>}
    </div>
  );
}
