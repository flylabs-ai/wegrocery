import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { t } from "@/lib/i18n";
import { FAMILY_CATEGORIES, NOTIFICATION_CATEGORIES, type ChannelPrefs, type NotificationCategory } from "@/lib/notifications/categories";
import { NotificationPreferencesForm } from "./notification-preferences-form";

vi.mock("@/lib/actions/notifications", () => ({}));
vi.mock("@/lib/actions/push-consents", () => ({}));
vi.mock("@/components/app-ui/toast", () => ({ toast: {} }));

const all = <T,>(value: T) => Object.fromEntries(NOTIFICATION_CATEGORIES.map((category) => [category, value])) as Record<NotificationCategory, T>;

it("shows the Telefono column and its hint only with a push channel", () => {
  const prefs = all<ChannelPrefs>({ app: true, email: false });
  const without = renderToStaticMarkup(<NotificationPreferencesForm initial={prefs} />);
  expect(without).not.toContain(t.notifications.settings.channelPhone);
  expect(without).not.toContain(t.notifications.settings.phoneHint);
  const withPhone = renderToStaticMarkup(<NotificationPreferencesForm initial={prefs} phone={all(true)} />);
  expect(withPhone.split(`>${t.notifications.settings.channelPhone}</span>`)).toHaveLength(NOTIFICATION_CATEGORIES.length + 1);
  expect(withPhone).toContain(t.notifications.settings.phoneHint);
});

it("turns the Telefono choice off, and disabled, where the app channel is off", () => {
  const prefs = { ...all<ChannelPrefs>({ app: true, email: false }), cycles: { app: false, email: false } };
  const html = renderToStaticMarkup(<NotificationPreferencesForm initial={prefs} phone={all(true)} />);
  // Radix checkboxes render role=checkbox with aria-checked and a disabled attribute.
  const phoneBoxes = html.split(`>${t.notifications.settings.channelPhone}</span>`).slice(1).map((chunk) => chunk.split("</label>")[0]);
  expect(phoneBoxes).toHaveLength(NOTIFICATION_CATEGORIES.length);
  const cycles = phoneBoxes[NOTIFICATION_CATEGORIES.indexOf("cycles")];
  expect(cycles).toContain('aria-checked="false"');
  expect(cycles).toContain("disabled");
  expect(phoneBoxes[NOTIFICATION_CATEGORIES.indexOf("payments")]).toContain('aria-checked="true"');
});

it("shows only the groups given, for a person of a family", () => {
  const prefs = all<ChannelPrefs>({ app: true, email: false });
  const html = renderToStaticMarkup(<NotificationPreferencesForm initial={prefs} phone={all(true)} categories={FAMILY_CATEGORIES} />);
  expect(html.split(`>${t.notifications.settings.channelPhone}</span>`)).toHaveLength(FAMILY_CATEGORIES.length + 1);
  expect(html).not.toContain(t.notifications.settings.categories.draft_reminder.label);
  expect(html).toContain(t.notifications.settings.categories.pickup.label);
});
