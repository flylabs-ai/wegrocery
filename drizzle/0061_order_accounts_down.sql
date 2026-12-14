-- Apply: manual schema removal only after exporting all routing metadata.
-- Rollback: reapply 0061_order_accounts.sql. Normal app rollback keeps the schema.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM ledger_entries WHERE order_source IS NOT NULL OR routing_only) THEN
    RAISE EXCEPTION 'Keep 0061 after routed writes. Roll back application code only';
  END IF;
END $$;
DROP TRIGGER IF EXISTS record_cycle_position ON ledger_entries;
DROP TRIGGER IF EXISTS record_balance_handoff ON members;
DROP FUNCTION IF EXISTS record_cycle_position();
DROP FUNCTION IF EXISTS record_balance_handoff();
DROP FUNCTION IF EXISTS balance_after_transfer(text,timestamptz);
DROP TABLE IF EXISTS cycle_positions, balance_handoffs;
ALTER TABLE ledger_entries DROP COLUMN IF EXISTS order_source, DROP COLUMN IF EXISTS routing_only;
