// Payment methods whose outcome arrives days after the Checkout (Stripe calls
// them "delayed notification"). Pure, unit tested.
//
// SEPA Direct Debit: Stripe reports the outcome typically in 3-4 business
// days, up to 14. An order payment only becomes the member's order when the
// money lands, so on a cycle that closes sooner the order would miss the
// close and be refunded (lib/payments/order-credit.ts, creditLate). Top-ups
// keep every method: a late top-up is still a top-up.

import { utcToZonedLocalInput } from "@/lib/i18n/zoned-time";

const dayOf = (at: Date) => utcToZonedLocalInput(at).slice(0, 10);

export const DELAYED_ORDER_METHODS = ["sepa_debit"] as const;

/** A cycle must close at least this many business days ahead for SEPA Direct Debit. */
export const SEPA_MIN_BUSINESS_DAYS = 5;

/** Easter Sunday (Gregorian, anonymous algorithm) as "YYYY-MM-DD". */
function easter(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function shift(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** TARGET2 closing days, when SEPA does not settle. */
function isTargetHoliday(day: string): boolean {
  const mmdd = day.slice(5);
  if (mmdd === "01-01" || mmdd === "05-01" || mmdd === "12-25" || mmdd === "12-26") return true;
  const e = easter(Number(day.slice(0, 4)));
  return day === shift(e, -2) || day === shift(e, 1);
}

/** Monday to Friday and not a TARGET2 holiday ("YYYY-MM-DD"). */
export function isBusinessDay(day: string): boolean {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return weekday !== 0 && weekday !== 6 && !isTargetHoliday(day);
}

/**
 * Business days after `from`'s day up to `to`'s day, both in the group's time
 * zone: a payment on Friday for a close on Tuesday has 2 (Monday, Tuesday).
 */
export function businessDaysBetween(from: Date, to: Date): number {
  const last = dayOf(to);
  let day = shift(dayOf(from), 1);
  let n = 0;
  // A cycle months away needs no exact count.
  for (let guard = 0; day <= last && guard < 400; guard++, day = shift(day, 1)) {
    if (isBusinessDay(day)) n++;
  }
  return n;
}

/**
 * The delayed methods an order Checkout must leave out: all of them when the
 * cycle has no close date or closes too soon for the bank to answer, or when
 * the member is replacing a payment still waiting for its bank.
 */
export function excludedOrderMethods(input: { closeAt: Date | null; now: Date; replacing?: boolean }): string[] {
  const { closeAt, now, replacing } = input;
  if (replacing || !closeAt || businessDaysBetween(now, closeAt) < SEPA_MIN_BUSINESS_DAYS) {
    return [...DELAYED_ORDER_METHODS];
  }
  return [];
}
