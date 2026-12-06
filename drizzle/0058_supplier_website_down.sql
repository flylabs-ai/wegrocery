-- Rollback of 0058_supplier_website.sql. Deploy code that does not read
-- suppliers.website first. This drops the websites the admins typed.
-- Remove the corresponding _migrations row before reapplying the migration.
ALTER TABLE suppliers DROP CONSTRAINT IF EXISTS suppliers_website_https;
ALTER TABLE suppliers DROP COLUMN IF EXISTS website;
