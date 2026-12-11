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
  // wallet), + comes back to them.
  amount: number;
  card: boolean;
  // Cost allocation of a card cycle: hidden from the movement list, shown in
  // the order detail and in the accounting view.
  accounting: boolean;
};

// `ledgerSigns` keeps the ledger's own sign (the accounting view).
export function memberMovementView(entry: MemberMovementInput, options: { ledgerSigns?: boolean } = {}): MemberMovementView {
  const raw = typeof entry.amount === "string" ? parseFloat(entry.amount) : entry.amount;
  if (CARD_FLOW_TYPES.has(entry.type) && options.ledgerSigns) return { amount: raw, card: true, accounting: false };
  if (CARD_FLOW_TYPES.has(entry.type)) return { amount: raw === 0 ? 0 : -raw, card: true, accounting: false };
  const accounting = entry.cyclePaymentMode === "per_order" && CARD_ACCOUNTING_TYPES.has(entry.type);
  return { amount: raw, card: false, accounting };
}
