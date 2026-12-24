-- Rollback of drizzle/0064_weighed_products.sql: no product is paid by weight.
-- The costs already written after a weighing stay (actual_line_total and the
-- ledger); only the kg are lost.

ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_weighed_kg_check;
--> statement-breakpoint
ALTER TABLE products DROP CONSTRAINT IF EXISTS products_expected_weight_check;
--> statement-breakpoint
ALTER TABLE supplier_products DROP CONSTRAINT IF EXISTS supplier_products_expected_weight_check;
--> statement-breakpoint
ALTER TABLE orders DROP COLUMN IF EXISTS weighed_kg;
--> statement-breakpoint
ALTER TABLE products DROP COLUMN IF EXISTS expected_weight_kg;
--> statement-breakpoint
ALTER TABLE supplier_products DROP COLUMN IF EXISTS expected_weight_kg;
