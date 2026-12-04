// Test cycles kept ready on STAGING (scripts/staging-fixtures.ts): which ones
// to create and which old ones to delete. Pure, unit tested.
//
// Five kinds, always present: a wallet cycle open for about a week, a card
// cycle that closes far enough for SEPA Direct Debit, a card cycle that
// closes too soon for it (lib/payments/delayed-methods.ts), and a planned
// cycle of each payment mode. A test cycle is never deleted while it holds a
// money movement (ledger append-only), nor while someone uses it before its
// close: a replacement is created next to it instead.

import { dayOf } from "@/lib/calendar";
import { APP_TIME_ZONE } from "@/lib/i18n/format";
import { zonedLocalToUtc } from "@/lib/i18n/zoned-time";
import { businessDaysBetween, isBusinessDay, SEPA_MIN_BUSINESS_DAYS } from "@/lib/payments/delayed-methods";

export const TEST_CYCLE_PREFIX = "cyc_test_";

export const KINDS = ["wallet_open", "card_long", "card_short", "wallet_planned", "card_planned"] as const;
export type Kind = (typeof KINDS)[number];

export type ExistingCycle = {
  cycleId: string;
  status: string;
  orderOpenAt: Date | null;
  orderCloseAt: Date | null;
  /** Ledger rows, payments or refunds on the cycle. */
  hasMoney: boolean;
  /** Order lines, drafts, pickups or open alerts on the cycle. */
  inUse: boolean;
};

export type NewCycle = {
  cycleId: string;
  kind: Kind;
  title: string;
  status: "open" | "planned";
  paymentMode: "wallet" | "per_order";
  orderOpenAt: Date;
  orderCloseAt: Date;
  pickupDate: Date;
  datesTentative: boolean;
};

export type Plan = {
  create: NewCycle[];
  /** Test cycles to delete with their products, orders and drafts. */
  remove: string[];
  /** Test cycles past their use that hold money: left to an admin. */
  keptWithMoney: string[];
};

/** Close time of every test cycle, group time zone. */
const CLOSE_TIME = "22:00";
const PICKUP_TIME = "17:00";
/** The SEPA cycle is created this many business days ahead. */
const LONG_BUSINESS_DAYS = 10;
/** The no-SEPA cycle is created this many business days ahead. */
const SHORT_BUSINESS_DAYS = 3;
const WALLET_DAYS = 7;
const PLANNED_OPEN_IN_DAYS = 7;
const PLANNED_LENGTH_DAYS = 7;
const PICKUP_AFTER_CLOSE_DAYS = 2;

function shift(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

function addBusinessDays(day: string, n: number): string {
  let d = day;
  for (let left = n; left > 0; ) {
    d = shift(d, 1);
    if (isBusinessDay(d)) left--;
  }
  return d;
}

const at = (day: string, time: string) => zonedLocalToUtc(`${day}T${time}`)!;

/** The kind written in a test cycle id, or null for any other cycle. */
export function kindOf(cycleId: string): Kind | null {
  if (!cycleId.startsWith(TEST_CYCLE_PREFIX)) return null;
  const rest = cycleId.slice(TEST_CYCLE_PREFIX.length);
  return KINDS.find((k) => rest.startsWith(`${k}_`)) ?? null;
}

/** Whether a test cycle still serves its kind at `now`. */
export function isValid(kind: Kind, c: ExistingCycle, now: Date): boolean {
  const close = c.orderCloseAt;
  if (!close || close.getTime() <= now.getTime()) return false;
  switch (kind) {
    case "wallet_open":
      return c.status === "open" && close.getTime() - now.getTime() >= 3 * 86_400_000;
    case "card_long":
      // SEPA offered today and tomorrow.
      return c.status === "open" && businessDaysBetween(now, close) > SEPA_MIN_BUSINESS_DAYS;
    case "card_short": {
      const bd = businessDaysBetween(now, close);
      return c.status === "open" && bd >= 1 && bd < SEPA_MIN_BUSINESS_DAYS;
    }
    case "wallet_planned":
    case "card_planned":
      return c.status === "planned" && !!c.orderOpenAt && dayOf(c.orderOpenAt) > dayOf(now);
  }
}

const dayLabel = new Intl.DateTimeFormat("it-IT", { timeZone: APP_TIME_ZONE, weekday: "short", day: "numeric", month: "short" });
const label = (d: Date) => dayLabel.format(d).replace(/\./g, "");

function compact(now: Date): string {
  return now.toISOString().slice(0, 16).replace(/[-:T]/g, "");
}

/** The new test cycle of a kind, created at `now`. */
export function newCycle(kind: Kind, now: Date): NewCycle {
  const today = dayOf(now);
  const cycleId = `${TEST_CYCLE_PREFIX}${kind}_${compact(now)}`;
  const card = kind.startsWith("card");
  let openAt = now;
  let closeDay: string;
  let status: "open" | "planned" = "open";
  let title: string;
  switch (kind) {
    case "wallet_open":
      closeDay = shift(today, WALLET_DAYS);
      title = `Prova borsellino: chiude ${label(at(closeDay, "12:00"))}`;
      break;
    case "card_long":
      closeDay = addBusinessDays(today, LONG_BUSINESS_DAYS);
      title = `Prova carta: chiude ${label(at(closeDay, "12:00"))} (SEPA sì)`;
      break;
    case "card_short":
      closeDay = addBusinessDays(today, SHORT_BUSINESS_DAYS);
      title = `Prova carta: chiude ${label(at(closeDay, "12:00"))} (SEPA no)`;
      break;
    case "wallet_planned":
    case "card_planned": {
      const openDay = shift(today, PLANNED_OPEN_IN_DAYS);
      openAt = at(openDay, "00:00");
      closeDay = shift(openDay, PLANNED_LENGTH_DAYS);
      status = "planned";
      title = `Prova ${card ? "carta" : "borsellino"} in programma: apre ${label(at(openDay, "12:00"))}`;
      break;
    }
  }
  return {
    cycleId,
    kind,
    title,
    status,
    paymentMode: card ? "per_order" : "wallet",
    orderOpenAt: openAt,
    orderCloseAt: at(closeDay, CLOSE_TIME),
    pickupDate: at(shift(closeDay, PICKUP_AFTER_CLOSE_DAYS), PICKUP_TIME),
    datesTentative: status === "planned",
  };
}

/**
 * What to do at `now`: one new cycle for each kind with no valid one; the
 * test cycles no longer valid are deleted when nobody touched them, or after
 * their close when they hold no money.
 */
export function planFixtures(existing: ExistingCycle[], now: Date): Plan {
  const plan: Plan = { create: [], remove: [], keptWithMoney: [] };
  const valid = new Set<Kind>();
  for (const c of existing) {
    const kind = kindOf(c.cycleId);
    if (!kind) continue;
    if (isValid(kind, c, now)) {
      valid.add(kind);
      continue;
    }
    const closed = !c.orderCloseAt || c.orderCloseAt.getTime() <= now.getTime();
    if (c.hasMoney) {
      if (closed) plan.keptWithMoney.push(c.cycleId);
    } else if (!c.inUse || closed) {
      plan.remove.push(c.cycleId);
    }
  }
  for (const kind of KINDS) if (!valid.has(kind)) plan.create.push(newCycle(kind, now));
  return plan;
}
