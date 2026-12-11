-- The cycle a notification is about (the notifications page shows it as a
-- label and can group by it). Set when the notification is created, from the
-- cycleId in its link; the rows already stored are filled from their link
-- once, only when that cycle exists.
--
-- Apply:    node scripts/db-migrate.mjs --dir drizzle (before deploying).
--           Additive and idempotent: a nullable column, an index, and a
--           backfill that only touches rows where the column is still empty.
-- Rollback: drizzle/0059_notification_cycle_down.sql.

ALTER TABLE notifications ADD COLUMN IF NOT EXISTS cycle_id text;

CREATE INDEX IF NOT EXISTS notifications_cycle_id_idx ON notifications(cycle_id);

UPDATE notifications n
SET cycle_id = c.cycle_id
FROM order_cycles c
WHERE n.cycle_id IS NULL
  AND n.href ~ '[?&]cycleId=[^&]+'
  AND c.cycle_id = substring(n.href from '[?&]cycleId=([^&]+)');
