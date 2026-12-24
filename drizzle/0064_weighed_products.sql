-- Products paid by weight (lib/products/weight.ts): members order pieces, the
-- group weighs them at delivery, and each member pays the real weight.
--
-- supplier_products.expected_weight_kg  what one piece should weigh, in kg.
-- products.expected_weight_kg           NULL = not paid by weight, as before.
--                                       The cycle's product takes the
--                                       catalogue's value and can change it.
-- orders.weighed_kg                     the kg weighed for the line, 0 = not
--                                       delivered. NULL = never weighed. The
--                                       money stays in actual_line_total: a
--                                       line with a weight always has it, and
--                                       any other correction clears the weight.
--
-- Apply:    node scripts/db-migrate.mjs --dir drizzle (before deploying: the
--           new code selects the columns). Additive and idempotent.
-- Rollback: drizzle/0064_weighed_products_down.sql.

ALTER TABLE supplier_products ADD COLUMN IF NOT EXISTS expected_weight_kg numeric(8,3);
--> statement-breakpoint
ALTER TABLE products ADD COLUMN IF NOT EXISTS expected_weight_kg numeric(8,3);
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN IF NOT EXISTS weighed_kg numeric(10,3);
--> statement-breakpoint
ALTER TABLE supplier_products DROP CONSTRAINT IF EXISTS supplier_products_expected_weight_check;
--> statement-breakpoint
ALTER TABLE supplier_products ADD CONSTRAINT supplier_products_expected_weight_check CHECK (expected_weight_kg > 0 AND expected_weight_kg <= 1000);
--> statement-breakpoint
ALTER TABLE products DROP CONSTRAINT IF EXISTS products_expected_weight_check;
--> statement-breakpoint
ALTER TABLE products ADD CONSTRAINT products_expected_weight_check CHECK (expected_weight_kg > 0 AND expected_weight_kg <= 1000);
--> statement-breakpoint
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_weighed_kg_check;
--> statement-breakpoint
ALTER TABLE orders ADD CONSTRAINT orders_weighed_kg_check CHECK (weighed_kg IS NULL OR (weighed_kg >= 0 AND weighed_kg <> 'NaN' AND actual_line_total IS NOT NULL));
