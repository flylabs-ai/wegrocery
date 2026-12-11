"use server";

import { and, eq } from "drizzle-orm";
import { requireActiveMember } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { pushConsents } from "@/lib/db/schema";
import { NOTIFICATION_CATEGORIES, isNotificationCategory, type NotificationCategory } from "@/lib/notifications/categories";

// The "Telefono" column of the notification preferences: one row per person
// and notification group (push_consents). Absent row = off; linking a device
// writes the "on" rows once (lib/push/consents.ts). A person's phone choices
// are theirs: they never touch the app/email preferences of the account.

const channelExists = () => Boolean(process.env.VAPID_PUBLIC_KEY?.trim());

export async function readPushConsentAction(category: unknown): Promise<boolean> {
  const { personId } = await requireActiveMember();
  if (typeof category !== "string" || !isNotificationCategory(category) || !channelExists()) return false;
  const [row] = await getDb()
    .select({ enabled: pushConsents.enabled })
    .from(pushConsents)
    .where(and(eq(pushConsents.personId, personId), eq(pushConsents.category, category)));
  return row?.enabled ?? false;
}

/** The phone choice for every notification group, all off without a push channel. */
export async function readPushConsentsAction(): Promise<Record<NotificationCategory, boolean>> {
  const { personId } = await requireActiveMember();
  const result = Object.fromEntries(NOTIFICATION_CATEGORIES.map((category) => [category, false])) as Record<NotificationCategory, boolean>;
  if (!channelExists()) return result;
  const rows = await getDb()
    .select({ category: pushConsents.category, enabled: pushConsents.enabled })
    .from(pushConsents)
    .where(eq(pushConsents.personId, personId));
  for (const row of rows) if (isNotificationCategory(row.category)) result[row.category] = row.enabled;
  return result;
}

export async function writePushConsentAction(category: unknown, enabled: unknown): Promise<{ ok: boolean }> {
  const { personId } = await requireActiveMember();
  if (typeof category !== "string" || !isNotificationCategory(category) || typeof enabled !== "boolean" || !channelExists()) {
    return { ok: false };
  }
  await getDb()
    .insert(pushConsents)
    .values({ personId, category, enabled })
    .onConflictDoUpdate({
      target: [pushConsents.personId, pushConsents.category],
      set: { enabled, updatedAt: new Date() },
    });
  return { ok: true };
}
