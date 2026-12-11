import { sql } from "drizzle-orm";
import type { getDb } from "@/lib/db/client";
import { NOTIFICATION_CATEGORIES } from "@/lib/notifications/categories";

type Db = ReturnType<typeof getDb>;

/**
 * Linking a device is the person's opt-in: every notification group they have
 * not chosen for the phone yet is turned on. A choice already stored (on or
 * off) is never changed, so linking a second device keeps what they set.
 */
export async function seedPushConsents(db: Db, personId: string): Promise<void> {
  await db.execute(sql`
    INSERT INTO push_consents (person_id, category, enabled)
    VALUES ${sql.join(NOTIFICATION_CATEGORIES.map((category) => sql`(${personId}, ${category}, true)`), sql`, `)}
    ON CONFLICT (person_id, category) DO NOTHING`);
}
