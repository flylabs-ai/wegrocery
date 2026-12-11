// Notification categories are the user-facing grouping shown in the
// preferences panel (four since 1.57: payments, order to confirm, cycles,
// pickup). They are a level above the raw `notifications.type`
// values emitted by the server: several legacy types collapse into one
// category (e.g. order_paid and topup_received are both "payments").
//
// Storage model is sparse: an absent notification_preferences row means "use
// the default from CATEGORY_DEFAULTS". Nothing is back-filled for existing
// members; the defaults live here in code.

export const NOTIFICATION_CATEGORIES = ["payments", "draft_reminder", "cycles", "pickup"] as const;

// A person who joined a family gets the account's notices of these groups on
// their own channels; the draft reminder stays with the account holder.
export const FAMILY_CATEGORIES = ["payments", "cycles", "pickup"] as const satisfies readonly NotificationCategory[];

export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export type ChannelPrefs = { app: boolean; email: boolean };

// Per-category defaults. Everything that moves the member's money (payments,
// charges, refunds, top-ups, order corrections that change the amount) also
// arrives by email, as does the one useful reminder outside the app (an
// unconfirmed draft before the deadline). New cycles and pickup news stay in
// the app: one email per member per cycle weighs on the email quota. Members
// who saved their preferences keep them: only the absent rows follow these.
export const CATEGORY_DEFAULTS: Record<NotificationCategory, ChannelPrefs> = {
  payments: { app: true, email: true },
  draft_reminder: { app: true, email: true },
  cycles: { app: true, email: false },
  pickup: { app: true, email: false },
};

// The seven groups before 1.57 (2026-12), still in stored preference rows and
// in unsubscribe links of older emails, folded into the four above. A member's
// legacy rows count until they save that group again (which deletes them).
export const LEGACY_CATEGORIES = {
  order_charge: "payments",
  order_updates: "payments",
  wallet_topup: "payments",
  cycle_opened: "cycles",
  picked_up: "pickup",
} as const satisfies Record<string, NotificationCategory>;

type LegacyCategory = keyof typeof LEGACY_CATEGORIES;

// What the old groups did when the member had saved nothing.
const LEGACY_DEFAULTS: Record<LegacyCategory, ChannelPrefs> = {
  order_charge: { app: true, email: false },
  order_updates: { app: true, email: false },
  wallet_topup: { app: true, email: false },
  cycle_opened: { app: true, email: false },
  picked_up: { app: false, email: false },
};

// The old groups a current one gathers, its own name included where it kept
// it (pickup and draft_reminder existed before with a narrower meaning).
function sourcesOf(category: NotificationCategory): string[] {
  const legacy = (Object.keys(LEGACY_CATEGORIES) as LegacyCategory[]).filter((k) => LEGACY_CATEGORIES[k] === category);
  return category === "pickup" || category === "draft_reminder" ? [category, ...legacy] : legacy;
}

/** The legacy group names a current one replaces (their rows go when it is saved). */
export function legacyCategoriesOf(category: NotificationCategory): string[] {
  return sourcesOf(category).filter((c) => c !== category);
}

/** A current group, or the current group an old name (unsubscribe link, stored row) now belongs to. */
export function currentCategory(value: string): NotificationCategory | null {
  if (isNotificationCategory(value)) return value;
  return Object.hasOwn(LEGACY_CATEGORIES, value) ? LEGACY_CATEGORIES[value as LegacyCategory] : null;
}

// Maps a raw `notifications.type` value to its category. Legacy DB values are
// kept unchanged (historical rows and the demo seed keep working); this only
// classifies them. Unknown types return null: dispatch treats that as
// "deliver in-app, never email" so a new type can never silently email people.
//
// `cycle_closing_reminder` is deliberately absent. The feature was removed, but
// notifications sent before that stay in members' inboxes; they now fall
// through to the unknown-type branch, which renders them in-app and never
// emails.
const TYPE_TO_CATEGORY: Record<string, NotificationCategory> = {
  // Charges: the close of a wallet cycle, a settlement to pay, manual Cassa
  // charges and the membership fee (lib/actions/admin.ts).
  order_closed: "payments",
  settlement_due: "payments",
  manual_charge_recorded: "payments",
  membership_fee_charged: "payments",
  // Payments: pay-per-order paid and confirmed, a balance paid (lib/payments).
  order_paid: "payments",
  balance_paid: "payments",
  // Money coming back or in: top-ups, manual credits, balance paid out, card
  // refunds and a refund that failed after being accepted (back on the balance).
  topup_received: "payments",
  manual_credit_recorded: "payments",
  payout_sent: "payments",
  order_refund_sent: "payments",
  refund_failed: "payments",
  // The admin corrected the order or the delivered quantities: the amount changes.
  order_corrected: "payments",
  order_adjusted: "payments",
  // Cycles: opened, its close moved (adminUpdateCycle), cancelled.
  cycle_opened: "cycles",
  cycle_deadline_changed: "cycles",
  cycle_cancelled: "cycles",
  // Pickup: day or hours set, changed or cleared (lib/notifications/pickup.ts),
  // the order marked collected (lib/actions/admin-pickups.ts).
  pickup_changed: "pickup",
  order_picked_up: "pickup",
  order_draft_reminder: "draft_reminder",
};

export function categoryForType(type: string): NotificationCategory | null {
  return TYPE_TO_CATEGORY[type] ?? null;
}

export function isNotificationCategory(value: string): value is NotificationCategory {
  return (NOTIFICATION_CATEGORIES as readonly string[]).includes(value);
}

export type StoredPreferenceRow = {
  category: string;
  appEnabled: boolean;
  emailEnabled: boolean;
};

// Builds the effective preference map. A row saved under a current group
// wins; otherwise the old groups it gathers count, each with its row or its
// old default, and a channel is on when it was on in any of them, so nobody
// loses a notification they received; with no row at all, the defaults.
export function resolvePreferences(
  rows: ReadonlyArray<StoredPreferenceRow>,
): Record<NotificationCategory, ChannelPrefs> {
  const byCategory = new Map(rows.map((r) => [r.category, { app: r.appEnabled, email: r.emailEnabled }]));
  const out = {} as Record<NotificationCategory, ChannelPrefs>;
  for (const category of NOTIFICATION_CATEGORIES) {
    const own = byCategory.get(category);
    const legacy = legacyCategoriesOf(category);
    if (!legacy.some((c) => byCategory.has(c))) {
      out[category] = own ?? { ...CATEGORY_DEFAULTS[category] };
      continue;
    }
    // A name the group kept had the same default before.
    const sources = sourcesOf(category).map(
      (c) => byCategory.get(c) ?? (c === category ? CATEGORY_DEFAULTS[category] : LEGACY_DEFAULTS[c as LegacyCategory]),
    );
    out[category] = { app: sources.some((p) => p.app), email: sources.some((p) => p.email) };
  }
  return out;
}

// Effective channels for a raw notification type given a member's resolved
// preferences. Unknown type → app-only, never email.
export function channelsForType(
  type: string,
  resolved: Record<NotificationCategory, ChannelPrefs>,
): ChannelPrefs {
  const category = categoryForType(type);
  if (category === null) return { app: true, email: false };
  return resolved[category];
}
