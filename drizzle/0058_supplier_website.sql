-- The supplier's website (Admin -> Fornitori), shown to members as a link in
-- the cycle card on the order page. Only https addresses with a host that has
-- a dot, at most 300 characters; lib/suppliers/website.ts checks the same
-- before saving and normalizes what the admin typed.
--
-- Apply:    node scripts/db-migrate.mjs --dir drizzle (before deploying).
--           Additive and idempotent: the column starts empty, so the CHECK
--           holds on every existing row.
-- Rollback: drizzle/0058_supplier_website_down.sql.

ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS website text;

ALTER TABLE suppliers DROP CONSTRAINT IF EXISTS suppliers_website_https;
ALTER TABLE suppliers ADD CONSTRAINT suppliers_website_https
  CHECK (website IS NULL OR (website ~ '^https://[^/?#@[:space:]]+\.[^/?#@[:space:]]+' AND char_length(website) <= 300));
