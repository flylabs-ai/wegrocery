import { describe, it, expect } from "vitest";
import {
  CATEGORY_DEFAULTS,
  NOTIFICATION_CATEGORIES,
  categoryForType,
  channelsForType,
  currentCategory,
  isNotificationCategory,
  legacyCategoriesOf,
  resolvePreferences,
} from "./categories";

describe("CATEGORY_DEFAULTS", () => {
  it("has an entry for every category, all in the app", () => {
    for (const category of NOTIFICATION_CATEGORIES) {
      expect(CATEGORY_DEFAULTS[category].app).toBe(true);
    }
  });

  it("emails money and the draft reminder by default, nothing else", () => {
    for (const category of NOTIFICATION_CATEGORIES) {
      expect(CATEGORY_DEFAULTS[category].email, category).toBe(category === "payments" || category === "draft_reminder");
    }
  });
});

describe("categoryForType", () => {
  it("pins every known type", () => {
    const expected: Record<string, string> = {
      order_closed: "payments",
      settlement_due: "payments",
      manual_charge_recorded: "payments",
      membership_fee_charged: "payments",
      order_paid: "payments",
      balance_paid: "payments",
      topup_received: "payments",
      manual_credit_recorded: "payments",
      payout_sent: "payments",
      order_refund_sent: "payments",
      refund_failed: "payments",
      order_corrected: "payments",
      order_adjusted: "payments",
      cycle_opened: "cycles",
      cycle_deadline_changed: "cycles",
      cycle_cancelled: "cycles",
      pickup_changed: "pickup",
      order_picked_up: "pickup",
      order_draft_reminder: "draft_reminder",
    };
    for (const [type, category] of Object.entries(expected)) {
      expect(categoryForType(type), type).toBe(category);
    }
  });

  it("returns null for unknown and retired types", () => {
    expect(categoryForType("constructor")).toBeNull();
    expect(categoryForType("shipping_charge")).toBeNull();
    expect(categoryForType("something_new")).toBeNull();
    expect(categoryForType("cycle_closing_reminder")).toBeNull();
  });
});

describe("isNotificationCategory and currentCategory", () => {
  it("knows only the four current groups", () => {
    expect(isNotificationCategory("payments")).toBe(true);
    expect(isNotificationCategory("order_charge")).toBe(false);
    expect(isNotificationCategory("order_closed")).toBe(false); // a type, not a category
    expect(isNotificationCategory("")).toBe(false);
  });

  it("maps the old group names to their current group", () => {
    expect(currentCategory("order_charge")).toBe("payments");
    expect(currentCategory("order_updates")).toBe("payments");
    expect(currentCategory("wallet_topup")).toBe("payments");
    expect(currentCategory("cycle_opened")).toBe("cycles");
    expect(currentCategory("picked_up")).toBe("pickup");
    expect(currentCategory("pickup")).toBe("pickup");
    expect(currentCategory("cycle_closing_reminder")).toBeNull();
    expect(currentCategory("toString")).toBeNull();
  });

  it("lists the old names a group replaces", () => {
    expect(legacyCategoriesOf("payments").sort()).toEqual(["order_charge", "order_updates", "wallet_topup"]);
    expect(legacyCategoriesOf("cycles")).toEqual(["cycle_opened"]);
    expect(legacyCategoriesOf("pickup")).toEqual(["picked_up"]);
    expect(legacyCategoriesOf("draft_reminder")).toEqual([]);
  });
});

describe("resolvePreferences", () => {
  it("returns the defaults with no rows, without sharing them", () => {
    const resolved = resolvePreferences([]);
    expect(resolved).toEqual(CATEGORY_DEFAULTS);
    resolved.payments.email = false;
    expect(CATEGORY_DEFAULTS.payments.email).toBe(true);
  });

  it("uses a row saved under a current group", () => {
    const resolved = resolvePreferences([{ category: "payments", appEnabled: false, emailEnabled: false }]);
    expect(resolved.payments).toEqual({ app: false, email: false });
    expect(resolved.cycles).toEqual(CATEGORY_DEFAULTS.cycles);
  });

  it("folds old rows into their group: a channel on in any old group stays on", () => {
    const resolved = resolvePreferences([
      { category: "order_charge", appEnabled: false, emailEnabled: false },
      { category: "wallet_topup", appEnabled: false, emailEnabled: true },
    ]);
    // order_updates had no row: its old default (app on, email off) counts too.
    expect(resolved.payments).toEqual({ app: true, email: true });
  });

  it("keeps an old choice of no emails at all: the new default does not override it", () => {
    const resolved = resolvePreferences([
      { category: "order_charge", appEnabled: true, emailEnabled: false },
    ]);
    expect(resolved.payments).toEqual({ app: true, email: false });
  });

  it("folds the old cycle and pickup groups", () => {
    const resolved = resolvePreferences([
      { category: "cycle_opened", appEnabled: false, emailEnabled: true },
      { category: "picked_up", appEnabled: false, emailEnabled: true },
    ]);
    expect(resolved.cycles).toEqual({ app: false, email: true });
    // pickup had no row: its default (app on) counts with picked_up's email.
    expect(resolved.pickup).toEqual({ app: true, email: true });
  });

  it("reads a pickup row alone as before", () => {
    const resolved = resolvePreferences([{ category: "pickup", appEnabled: false, emailEnabled: false }]);
    expect(resolved.pickup).toEqual({ app: false, email: false });
  });

  it("ignores rows for unknown categories", () => {
    const resolved = resolvePreferences([
      { category: "cycle_closing_reminder", appEnabled: false, emailEnabled: true },
      { category: "bogus", appEnabled: false, emailEnabled: true },
    ]);
    expect(resolved).toEqual(CATEGORY_DEFAULTS);
  });
});

describe("channelsForType", () => {
  const resolved = resolvePreferences([{ category: "payments", appEnabled: false, emailEnabled: false }]);

  it("resolves a known type through its category preferences", () => {
    expect(channelsForType("order_closed", resolved)).toEqual({ app: false, email: false });
    expect(channelsForType("cycle_opened", resolved)).toEqual({ app: true, email: false });
  });

  it("delivers unknown types in-app only, never by email", () => {
    expect(channelsForType("shipping_charge", resolved)).toEqual({ app: true, email: false });
  });
});

it.each(["order_adjusted", "order_corrected"])("%s respects app preferences and suppresses email", (type) => {
  for (const app of [true, false]) {
    const prefs = { ...CATEGORY_DEFAULTS, payments: { app, email: true } };
    expect(channelsForType(type, prefs)).toEqual({ app, email: false });
    expect(channelsForType("order_paid", prefs)).toEqual({ app, email: true });
  }
});
