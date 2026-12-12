"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { requireActiveMember } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { pushConsents } from "@/lib/db/schema";
import { PUSH_DETAILS_PREFERENCE } from "@/lib/push/consents";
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

/** The person's phone channels and lock-screen preference. */
export async function readPushSettingsAction(): Promise<{ channels: Record<NotificationCategory, boolean>; showDetails: boolean }> {
  const { personId } = await requireActiveMember();
  const channels = Object.fromEntries(NOTIFICATION_CATEGORIES.map((category) => [category, false])) as Record<NotificationCategory, boolean>;
  if (!channelExists()) return { channels, showDetails: true };
  const rows = await getDb()
    .select({ category: pushConsents.category, enabled: pushConsents.enabled })
    .from(pushConsents)
    .where(eq(pushConsents.personId, personId));
  for (const row of rows) if (isNotificationCategory(row.category)) channels[row.category] = row.enabled;
  const showDetails = rows.find((row) => row.category === PUSH_DETAILS_PREFERENCE)?.enabled ?? true;
  return { channels, showDetails };
}

export async function writePushConsentAction(category: unknown, enabled: unknown): Promise<{ ok: boolean }> {
  const { personId } = await requireActiveMember();
  if (typeof category !== "string" || !isNotificationCategory(category) || typeof enabled !== "boolean" || !channelExists()) {
    return { ok: false };
  }
  await writePushSetting(personId, category, enabled);
  return { ok: true };
}

export async function writePushDetailsAction(enabled: unknown): Promise<{ ok: boolean }> {
  const { personId } = await requireActiveMember();
  if (typeof enabled !== "boolean" || !channelExists()) return { ok: false };
  await writePushSetting(personId, PUSH_DETAILS_PREFERENCE, enabled);
  revalidatePath("/profilo/notifiche");
  return { ok: true };
}

async function writePushSetting(personId: string, category: string, enabled: boolean): Promise<void> {
  await getDb()
    .insert(pushConsents)
    .values({ personId, category, enabled })
    .onConflictDoUpdate({
      target: [pushConsents.personId, pushConsents.category],
      set: { enabled, updatedAt: new Date() },
    });
}
