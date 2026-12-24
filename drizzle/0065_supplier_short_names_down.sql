-- Rollback of 0065_supplier_short_names.sql. Deploy code without 'names'
-- first. The suppliers on 'names' go to 'totals', which sends no name at all.
-- Remove the _migrations row before applying 0065 again.
UPDATE suppliers SET order_sheet = 'totals' WHERE order_sheet = 'names';
ALTER TABLE suppliers DROP CONSTRAINT IF EXISTS suppliers_order_sheet_check;
ALTER TABLE suppliers ADD CONSTRAINT suppliers_order_sheet_check CHECK (order_sheet IN ('members', 'totals'));
