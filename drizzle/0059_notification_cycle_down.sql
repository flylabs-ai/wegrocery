-- Rollback of 0059_notification_cycle.sql. Deploy code that does not read
-- notifications.cycle_id first. The column is derived data (it comes from the
-- link), so nothing is lost. Remove the corresponding _migrations row before
-- reapplying the migration.
DROP INDEX IF EXISTS notifications_cycle_id_idx;
ALTER TABLE notifications DROP COLUMN IF EXISTS cycle_id;
