-- Rollback of 0062_draft_cycles.sql. Never applied by scripts/db-migrate.mjs:
-- run it by hand (docs/upgrading.md) after deploying code that no longer knows
-- drafts, and delete the row from _migrations to apply it again.
-- Better to open or delete the drafts in the app first: here the ones left
-- become cancelled (they have no orders), never open or planned, so no member
-- is shown a cycle nobody finished. The fee freezes as in 0048 again.
UPDATE order_cycles SET status = 'cancelled' WHERE status = 'draft';
--> statement-breakpoint
CREATE OR REPLACE FUNCTION order_cycles_fee_frozen() RETURNS trigger
LANGUAGE plpgsql AS $fn$
BEGIN
  IF current_setting('wegrocery.ledger_maintenance', true) = 'on' THEN
    RETURN NEW;
  END IF;
  IF OLD.status NOT IN ('open', 'planned')
     AND (NEW.handling_fee_type IS DISTINCT FROM OLD.handling_fee_type
          OR NEW.handling_fee_value IS DISTINCT FROM OLD.handling_fee_value) THEN
    RAISE EXCEPTION 'order cycle %: the handling fee cannot change once the cycle is closed', OLD.cycle_id
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$fn$;
