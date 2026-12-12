import { inArray } from "drizzle-orm";
import type { getDb } from "@/lib/db/client";
import { notificationPreferences } from "@/lib/db/schema";
import { resolvePreferences, type ChannelPrefs, type NotificationCategory, type StoredPreferenceRow } from "./categories";

type Db = ReturnType<typeof getDb>;

export type ResolvedPrefs = Record<NotificationCategory, ChannelPrefs>;

// Each requested person gets effective preferences, including defaults for
// people with no stored rows.
export async function getResolvedPreferences(
  db: Db,
  memberIds: ReadonlyArray<string>,
): Promise<Map<string, ResolvedPrefs>> {
  const result = new Map<string, ResolvedPrefs>();
  const unique = [...new Set(memberIds)];
  if (unique.length === 0) return result;

  const rows = await db
    .select({
      memberId: notificationPreferences.memberId,
      category: notificationPreferences.category,
      appEnabled: notificationPreferences.appEnabled,
      emailEnabled: notificationPreferences.emailEnabled,
    })
    .from(notificationPreferences)
    .where(inArray(notificationPreferences.memberId, unique));

  const byMember = new Map<string, StoredPreferenceRow[]>();
  for (const { memberId, ...row } of rows) {
    const list = byMember.get(memberId) ?? [];
    list.push(row);
    byMember.set(memberId, list);
  }

  for (const id of unique) {
    result.set(id, resolvePreferences(byMember.get(id) ?? []));
  }
  return result;
}
