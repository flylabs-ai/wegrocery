// The amounts summary and next steps of the money emails (kit email 2.2):
// rows that add up to the total, or no rows at all when they would not.
import { t } from "@/lib/i18n";
import { formatMoney } from "@/lib/i18n/format";
import type { EmailRow, EmailSection } from "./email-sections";

const euros = (cents: number): string => formatMoney(cents / 100);

/** Rows of the non-zero parts, plus the total, only when the parts add up to it. */
function summary(title: string, parts: readonly [label: string, cents: number][], total: [label: string, cents: number]): EmailSection | null {
  const shown = parts.filter(([, cents]) => cents !== 0);
  const sum = shown.reduce((s, [, cents]) => s + cents, 0);
  // One part alone says nothing the total does not; a mismatch would mislead.
  if (shown.length < 2 || sum !== total[1]) return null;
  const rows: EmailRow[] = shown.map(([label, cents]) => ({ label, value: euros(cents) }));
  return { title, rows, total: { label: total[0], value: euros(total[1]) } };
}

export type PaidOrderParts = {
  productsCents: number;
  shippingCents: number;
  feeCents: number;
  depositCents?: number;
  coveredCents?: number;
  walletCreditCents?: number;
};

/** "Cosa hai pagato" and what happens after the supplier's weighing, for a paid order. */
export function orderPaidSections(s: PaidOrderParts | null, amountCents: number, balanceCents: number): EmailSection[] {
  const m = t.notificationsServer.mail;
  if (!s) return [];
  const deposit = s.depositCents ?? 0;
  const paid = summary(
    m.whatYouPaid,
    [
      [m.products, s.productsCents],
      [m.shipping, s.shippingCents],
      [m.fee, s.feeCents],
      [m.deposit, deposit],
      [m.previousBalance, balanceCents],
      [m.walletCredit, -(s.walletCreditCents ?? 0)],
      [m.alreadyPaid, -(s.coveredCents ?? 0)],
    ],
    [m.totalPaid, amountCents],
  );
  const next: EmailSection = { title: m.next, bullets: [m.settleProducts, deposit > 0 && m.depositBack] };
  return paid ? [paid, next] : [next];
}

/** "Cosa ti è stato addebitato" for a wallet close with shipping or a fee. */
export function orderClosedSections(orderCents: number, shippingCents: number, feeCents: number, adjustments = 0): EmailSection[] {
  const m = t.notificationsServer.mail;
  const charged = summary(
    m.whatYouWereCharged,
    [
      [m.order, orderCents],
      [m.adjustments, adjustments],
      [m.shipping, shippingCents],
      [m.fee, feeCents],
    ],
    [m.totalCharged, orderCents + shippingCents + feeCents + adjustments],
  );
  return charged ? [charged] : [];
}

/** A pay-per-order close: the cost is provisional until the supplier's sheet. */
export function provisionalSections(): EmailSection[] {
  const m = t.notificationsServer.mail;
  return [{ title: m.next, bullets: [m.weighing, m.settleDifference] }];
}

/** A pay-per-order cost made final by the supplier's sheet. */
export function settleSections(): EmailSection[] {
  const m = t.notificationsServer.mail;
  return [{ title: m.next, bullets: [m.settleDifference] }];
}
