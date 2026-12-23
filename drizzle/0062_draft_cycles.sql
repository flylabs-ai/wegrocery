-- Draft cycles: a new cycle can be prepared before any member sees it. An
-- admin or a "Referente ordini" adds its products, then opens the orders
-- (lib/cycles/open-planned.ts) or puts it in the calendar as planned.
--
-- order_cycles.status           'draft' joins 'planned' | 'open' | 'closed' |
--                               'cancelled' (no CHECK on the column: nothing
--                               to change).
-- order_cycles_fee_frozen()     the fee of a draft can change too (0048 allowed
--                               'open' and 'planned').
--
-- Apply:    node scripts/db-migrate.mjs (APPLY BEFORE DEPLOYING the code that
--           ships with it, or a draft's fee could not be edited). No row
--           changes; safe for the code already running, which never writes
--           'draft'. Idempotent.
-- Rollback: drizzle/0062_draft_cycles_down.sql.

CREATE OR REPLACE FUNCTION order_cycles_fee_frozen() RETURNS trigger
LANGUAGE plpgsql AS $fn$
BEGIN
  IF current_setting('wegrocery.ledger_maintenance', true) = 'on' THEN
    RETURN NEW;
  END IF;
  IF OLD.status NOT IN ('open', 'planned', 'draft')
     AND (NEW.handling_fee_type IS DISTINCT FROM OLD.handling_fee_type
          OR NEW.handling_fee_value IS DISTINCT FROM OLD.handling_fee_value) THEN
    RAISE EXCEPTION 'order cycle %: the handling fee cannot change once the cycle is closed', OLD.cycle_id
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$fn$;
