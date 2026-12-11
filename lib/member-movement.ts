// How a member reads a ledger row. The ledger has one sign convention, the
// wallet's: a card payment is a credit (+), the costs charged when the cycle
// settles are debits (-), a card refund is a debit (-). For the person who
// paid by card this is upside down (the payment is money out of their pocket,
// the refund is money coming back), so Storico and Home show the card flows
// with the member's sign and keep the ledger's costs in an accounting view.
// Pure, so it can be unit tested; no ledger row is ever changed.

// Money that really moved on the member's card: payment of an order, payment
// of an amount due after the final prices, refund to the card.
const CARD_FLOW_TYPES = new Set(["order_payment", "balance_payment", "order_refund"]);

// Costs and corrections of a pay-per-order cycle: internal allocations of
// money already paid, not movements of the member's money.
const CARD_ACCOUNTING_TYPES = new Set(["order_charge", "shipping_charge", "handling_charge", "correction"]);

export type MemberMovementInput = {
  type: string;
  amount: string | number;
  // payment_mode of the cycle the row belongs to, when it has one.
  cyclePaymentMode?: string | null;
};

export type MemberMovementView = {
  // Signed from the member's point of view: - leaves their pocket (card or
  // wallet), + comes back to them. On an `accounting` row it is the cost
  // seen from the order (a cost is positive, a price drop negative): such a
  // row moves no money, so it never carries the pocket's sign.
  amount: number;
  card: boolean;
  // Cost allocation of a card cycle: hidden from the movement list, shown in
  // the order detail and in the accounting view.
  accounting: boolean;
};

export function memberMovementView(entry: MemberMovementInput): MemberMovementView {
  const raw = typeof entry.amount === "string" ? parseFloat(entry.amount) : entry.amount;
  if (CARD_FLOW_TYPES.has(entry.type)) return { amount: raw === 0 ? 0 : -raw, card: true, accounting: false };
  const accounting = entry.cyclePaymentMode === "per_order" && CARD_ACCOUNTING_TYPES.has(entry.type);
  return { amount: accounting ? (raw === 0 ? 0 : -raw) : raw, card: false, accounting };
}

// The recalculation of the final prices writes one `correction` per product
// in the same moment. For the bank each card payment and each refund is one
// movement; the per-product rows of the accounting view fold into one row
// per cycle and moment, the products listed in its detail. Rows come newest
// first, as getMemberLedger returns them.
export type MovementPart = { note: string | null; amount: number };
type Mergeable = {
  entryId: string;
  type: string;
  amount: string;
  note: string | null;
  cycleId: string | null;
  cyclePaymentMode?: string | null;
  entryDate: Date | string;
  paymentId: string | null;
};
const MERGE_WINDOW_MS = 60_000;

export function foldCardCorrections<T extends Mergeable>(rows: readonly T[]): Array<T & { parts?: MovementPart[] }> {
  const out: Array<T & { parts?: MovementPart[] }> = [];
  let group: T[] = [];
  const isFoldable = (r: T) => r.type === "correction" && r.cyclePaymentMode === "per_order" && !r.paymentId && r.cycleId !== null;
  const flush = () => {
    if (group.length > 1) {
      const cents = group.reduce((sum, r) => sum + Math.round(parseFloat(r.amount) * 100), 0);
      out.push({
        ...group[0],
        entryId: `fold:${group[0].entryId}`,
        amount: (cents / 100).toFixed(2),
        note: null,
        parts: group.map((r) => ({ note: r.note, amount: -parseFloat(r.amount) || 0 })),
      });
    } else if (group.length === 1) out.push(group[0]);
    group = [];
  };
  for (const r of rows) {
    const last = group[group.length - 1];
    const sameBatch =
      last !== undefined &&
      isFoldable(r) &&
      last.cycleId === r.cycleId &&
      Math.abs(new Date(last.entryDate).getTime() - new Date(r.entryDate).getTime()) <= MERGE_WINDOW_MS;
    if (sameBatch) {
      group.push(r);
      continue;
    }
    flush();
    if (isFoldable(r)) group = [r];
    else out.push(r);
  }
  flush();
  return out;
}
