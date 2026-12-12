-- Apply: node scripts/db-migrate.mjs --dir drizzle before deploying. Delivery state is independent of charges and settlement.
-- Rollback: drizzle/0060_cycle_completion_down.sql.
ALTER TABLE order_cycles
  ADD COLUMN IF NOT EXISTS supplier_external_at timestamptz,
  ADD COLUMN IF NOT EXISTS delivery_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS completed_at timestamptz;

-- Freeze the old queue boundary once. Do not infer completion from age.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM information_schema.columns WHERE table_schema = current_schema()
                 AND table_name = 'order_cycles' AND column_name = 'delivery_legacy') THEN
    ALTER TABLE order_cycles ADD COLUMN delivery_legacy boolean NOT NULL DEFAULT false;
    UPDATE order_cycles SET delivery_legacy = true
    WHERE status = 'closed' AND (closed_at IS NULL OR closed_at < now() - interval '14 days')
      AND (pickup_date IS NULL OR pickup_date < now());
  END IF;
END $$;
