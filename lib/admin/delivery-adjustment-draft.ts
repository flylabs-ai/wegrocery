type DeliveryLine = {
  orderLineId: string;
  productId: string;
  orderedQuantity: number;
  orderedTotalCents: number;
  actualQuantity: number;
  actualTotalCents: number;
  unitPriceCents: number;
};

export function parseDeliveredQuantity(value: string) {
  const normalized = value.trim().replace(",", ".");
  return /^(?:\d+(?:\.\d{0,3})?|\.\d{1,3})$/.test(normalized) ? Number(normalized) : NaN;
}

export function parseSupplierRefund(value: string) {
  const normalized = value.trim().replace(",", ".");
  if (normalized === "") return null;
  if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(normalized)) return NaN;
  const cents = Math.round(Number(normalized) * 100);
  return Number.isSafeInteger(cents) ? cents : NaN;
}

export function deliveryDraft(
  lines: readonly DeliveryLine[],
  missingProducts: ReadonlySet<string>,
  quantities: Readonly<Record<string, string>>,
) {
  const invalidLines = new Set<string>();
  const changes = [];
  for (const line of lines) {
    const { orderLineId, productId, orderedQuantity, actualQuantity, actualTotalCents } = line;
    const missing = missingProducts.has(productId);
    if (!missing && quantities[orderLineId] === undefined) continue;
    const quantity = missing ? 0 : parseDeliveredQuantity(quantities[orderLineId]);
    if (!Number.isFinite(quantity) || quantity > orderedQuantity) {
      invalidLines.add(orderLineId);
      continue;
    }
    if (quantity === actualQuantity && (!missing || actualTotalCents === 0)) continue;
    const total = quantity === orderedQuantity
      ? line.orderedTotalCents
      : Math.min(Math.round(quantity * line.unitPriceCents), line.orderedTotalCents);
    changes.push({ orderLineId, actualQuantity: quantity, actualTotalCents: missing ? 0 : total });
  }
  return { invalidLines, changes };
}
