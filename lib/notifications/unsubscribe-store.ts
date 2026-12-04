import { getDb } from "@/lib/db/client";
import { and, eq, inArray } from "drizzle-orm";
import { notificationPreferences } from "@/lib/db/schema";
import { CATEGORY_DEFAULTS, legacyCategoriesOf, type NotificationCategory } from "./categories";
import { getResolvedPreferences } from "./dispatch";

type Db = ReturnType<typeof getDb>;

/**
 * Turns off the email channel of one category for one member and keeps their
 * app channel as it is (a saved choice, or the default). Safe to repeat.
 */
export async function disableEmailForCategory(db: Db, memberId: string, category: NotificationCategory): Promise<void> {
  const resolved = (await getResolvedPreferences(db, [memberId])).get(memberId);
  const appEnabled = resolved?.[category]?.app ?? CATEGORY_DEFAULTS[category].app;
  const now = new Date();
  const legacy = legacyCategoriesOf(category);
  await db.batch([
    db
      .insert(notificationPreferences)
      .values({ memberId, category, appEnabled, emailEnabled: false, updatedAt: now })
      .onConflictDoUpdate({
        target: [notificationPreferences.memberId, notificationPreferences.category],
        set: { emailEnabled: false, updatedAt: now },
      }),
    // The old groups this one gathers stop counting: the saved row is the choice.
    db
      .delete(notificationPreferences)
      .where(
        and(
          eq(notificationPreferences.memberId, memberId),
          inArray(notificationPreferences.category, legacy.length > 0 ? legacy : ["-"]),
        ),
      ),
  ]);
}
