-- Restore the previous app first. Export delivery state before dropping it.
-- Audit history and ledger entries are retained. Remove 0060 from _migrations before reapplying.
ALTER TABLE order_cycles
  DROP COLUMN IF EXISTS supplier_external_at,
  DROP COLUMN IF EXISTS delivery_verified_at,
  DROP COLUMN IF EXISTS completed_at,
  DROP COLUMN IF EXISTS delivery_legacy;
