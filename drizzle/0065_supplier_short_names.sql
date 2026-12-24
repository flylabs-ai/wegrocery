-- A third choice for what a supplier receives (0063): 'names' is the round-trip
-- sheet with first names only, numbered when shared (Anna 1, Anna 2). For
-- suppliers who prepare a bag per member and do not need the full names.
-- Only widens the check: no row changes.
--
-- Apply:    node scripts/db-migrate.mjs --dir drizzle (before deploying).
--           Idempotent.
-- Rollback: drizzle/0065_supplier_short_names_down.sql.

ALTER TABLE suppliers DROP CONSTRAINT IF EXISTS suppliers_order_sheet_check;
--> statement-breakpoint
ALTER TABLE suppliers ADD CONSTRAINT suppliers_order_sheet_check CHECK (order_sheet IN ('members', 'names', 'totals'));
