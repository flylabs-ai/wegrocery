import { sql } from "drizzle-orm";
import { after } from "next/server";
import type { getDb } from "@/lib/db/client";
import { categoryForType } from "@/lib/notifications/categories";
import { getResolvedPreferences } from "@/lib/notifications/preferences";
import { reportError } from "@/lib/observability";
import { DRAFT_REMINDER_EVENT } from "./queue";
import { runPushQueue } from "./queue-runtime";

// The "Telefono" channel of the notification groups. A push is the same
// message as the in-app notice it follows (notifications row), booked in the
// queue of lib/push/queue.ts for each device of the person who got the notice
// and who left that group's App and Phone channels on. The holder's draft
// reminder keeps its own booking, and a relative's follows their notice.
// Nothing here changes orders, the ledger, payments or preferences.

type Db = ReturnType<typeof getDb>;

export const NOTIFICATION_PUSH_EVENT = "notification";
/** A push not delivered in this time is dropped: an old notice is worse than none. */
export const NOTIFICATION_PUSH_HOURS = 12;

export const notificationEventKey = (notificationId: string) => `${NOTIFICATION_PUSH_EVENT}:${notificationId}`;

export type PushableNotice = { notificationId: string; memberId: string; type: string };

/** Books the jobs for these notices. Returns how many were booked; 0 without a push channel. */
export async function bookNotificationPushes(db: Db, notices: ReadonlyArray<PushableNotice>, now: Date = new Date()): Promise<number> {
  if (!process.env.VAPID_PUBLIC_KEY?.trim()) return 0;
  const candidates = notices.flatMap((notice) => {
    const category = categoryForType(notice.type);
    return category ? [{ ...notice, category }] : [];
  });
  const preferences = await getResolvedPreferences(db, candidates.map((row) => row.memberId));
  const rows = candidates.filter((row) => preferences.get(row.memberId)![row.category].app);
  if (rows.length === 0) return 0;
  const booked = await db.execute(sql`
    INSERT INTO push_deliveries (event_key, subscription_id, status, not_before, expires_at, created_at, updated_at)
    SELECT ${NOTIFICATION_PUSH_EVENT} || ':' || v.notification_id, s.subscription_id, 'pending',
      ${now}::timestamptz, ${now}::timestamptz + make_interval(hours => ${NOTIFICATION_PUSH_HOURS}), ${now}::timestamptz, ${now}::timestamptz
    FROM (VALUES ${sql.join(rows.map((row) => sql`(${row.notificationId}::text, ${row.memberId}::text, ${row.category}::text, ${row.type}::text)`), sql`, `)})
      AS v(notification_id, member_id, category, type)
    -- The holder's draft reminder is booked with its own statement (lib/push/queue.ts); a relative's rides on their notice.
    JOIN members m ON m.member_id = v.member_id AND m.active AND m.merged_into IS NULL
      AND (v.type <> ${DRAFT_REMINDER_EVENT} OR m.household_of IS NOT NULL)
    JOIN push_subscriptions s ON s.person_id = v.member_id
    JOIN push_consents pc ON pc.person_id = v.member_id AND pc.category = v.category AND pc.enabled
    ON CONFLICT (event_key, subscription_id) DO NOTHING
    RETURNING 1`);
  return booked.rows.length;
}

/**
 * After an in-app notice is stored: book its pushes and send them once the
 * response has gone out. Never throws: a push problem must not undo the
 * caller's work. Outside a request (a script, a test) the hourly cron
 * (/api/cron/push-deliveries) sends what is booked.
 */
export async function pushNotices(db: Db, notices: ReadonlyArray<PushableNotice>): Promise<void> {
  try {
    if ((await bookNotificationPushes(db, notices)) === 0) return;
    try {
      after(() => runPushQueue(db, new Date()));
    } catch {
      // not in a request: the cron picks the jobs up
    }
  } catch (error) {
    reportError("push_book", error);
  }
}
