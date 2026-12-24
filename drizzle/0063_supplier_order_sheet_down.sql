-- Rollback of 0063_supplier_order_sheet.sql. Deploy code that does not read
-- suppliers.order_sheet first. Every supplier goes back to the sheet with a
-- column per member. Remove the _migrations row before applying 0063 again.
ALTER TABLE suppliers DROP CONSTRAINT IF EXISTS suppliers_order_sheet_check;
ALTER TABLE suppliers DROP COLUMN IF EXISTS order_sheet;
