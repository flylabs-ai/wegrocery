-- What a supplier receives with the order (Admin -> Fornitori, and per send in
-- Ciclo -> Fornitore): 'members' is the round-trip sheet with a column per
-- member, 'totals' only the quantities per product, with no member name.
--
-- The column default is 'members', what every supplier received so far: the
-- existing ones keep it. The app writes 'totals' for the suppliers created
-- from now on (lib/suppliers/order-sheet.ts).
--
-- Apply:    node scripts/db-migrate.mjs --dir drizzle (before deploying).
--           Additive and idempotent.
-- Rollback: drizzle/0063_supplier_order_sheet_down.sql.

ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS order_sheet text NOT NULL DEFAULT 'members';

ALTER TABLE suppliers DROP CONSTRAINT IF EXISTS suppliers_order_sheet_check;
ALTER TABLE suppliers ADD CONSTRAINT suppliers_order_sheet_check CHECK (order_sheet IN ('members', 'totals'));
