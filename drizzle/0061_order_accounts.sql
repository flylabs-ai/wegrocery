-- Apply: node scripts/db-migrate.mjs --dir drizzle before deploying.
-- Rollback: retain this schema on app rollback. 0061_order_accounts_down.sql only for an unused installation.
-- The ledger is immutable. These two optional fields describe NEW entries.
ALTER TABLE ledger_entries ADD COLUMN IF NOT EXISTS order_source text,
  ADD COLUMN IF NOT EXISTS routing_only boolean NOT NULL DEFAULT false;

-- Each interval starts at a handoff. Later transfers advance its destination,
-- never its start. Leaving a household is deliberately not a handoff.
CREATE TABLE IF NOT EXISTS balance_handoffs (
  source_id text NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
  moved_at timestamptz NOT NULL,
  account_id text NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
  PRIMARY KEY(source_id,moved_at)
);
CREATE INDEX IF NOT EXISTS handoff_account ON balance_handoffs(account_id);

CREATE TABLE IF NOT EXISTS cycle_positions (
  cycle_id text NOT NULL REFERENCES order_cycles(cycle_id) ON DELETE CASCADE,
  payer_id text NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
  account_id text NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
  net_cents bigint NOT NULL,
  PRIMARY KEY(cycle_id,payer_id)
);
CREATE INDEX IF NOT EXISTS cycle_positions_account ON cycle_positions(account_id,cycle_id);

CREATE OR REPLACE FUNCTION balance_after_transfer(person text, since_at timestamptz)
RETURNS text LANGUAGE sql STABLE AS $$
  SELECT COALESCE((SELECT h.account_id FROM balance_handoffs h
    WHERE h.source_id = person AND h.moved_at >= since_at ORDER BY h.moved_at LIMIT 1), person)
$$;

-- Backfill exactly once. An accepted invite or an outgoing reciprocal pair
-- survives a missing audit. Only use the known localized OUT direction.
DO $$
DECLARE ev record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='record_cycle_position') THEN
    FOR ev IN
      WITH history AS (
        SELECT payload_json::jsonb #>> '{absorbed,memberId}' AS src, entity_id AS dest, created_at AS at_time
        FROM audit_log WHERE entity_type='member' AND action IN ('join_family','merge_member')
        UNION
        SELECT member_id, account_id, responded_at FROM family_invites WHERE status='accepted'
        UNION
        SELECT l.member_id, r.member_id, l.created_at
        FROM ledger_entries l JOIN ledger_entries r ON r.entry_id=l.counterpart AND r.counterpart=l.entry_id
        WHERE l.type='member_merge' AND r.type='member_merge' AND r.amount=-l.amount
          AND l.note ~ '^[^:]+: (balance moved to |saldo passato a |saldo trasladado a |solde transféré à )'
      )
      SELECT DISTINCT src,dest,at_time FROM history
      JOIN members m ON m.member_id=src JOIN members n ON n.member_id=dest
      WHERE at_time IS NOT NULL ORDER BY at_time,src,dest
    LOOP
      UPDATE balance_handoffs SET account_id=ev.dest WHERE account_id=ev.src;
      INSERT INTO balance_handoffs VALUES(ev.src,ev.at_time,ev.dest);
    END LOOP;

    INSERT INTO cycle_positions(cycle_id,payer_id,account_id,net_cents)
    SELECT cycle_id, payer,
      balance_after_transfer((array_agg(member_id ORDER BY created_at,entry_id))[1],min(created_at)),
      sum(amount*100)::bigint
    FROM (
      SELECT l.cycle_id, l.member_id,l.entry_id, COALESCE(l.order_source, a.payload_json::jsonb->>'memberId',l.member_id) AS payer,
        l.created_at,l.amount
      FROM ledger_entries l LEFT JOIN audit_log a ON a.action='edit_closed_order'
        AND a.entity_id=l.cycle_id AND a.payload_json::jsonb->>'correctionEntryId'=l.entry_id
      WHERE l.cycle_id IS NOT NULL AND NOT l.routing_only
    ) initial GROUP BY cycle_id,payer;
    IF EXISTS (
      SELECT cycle_id FROM (
        SELECT cycle_id, (amount*100)::bigint AS cents FROM ledger_entries
        WHERE cycle_id IS NOT NULL AND NOT routing_only
        UNION ALL SELECT cycle_id,-net_cents FROM cycle_positions
      ) amounts GROUP BY cycle_id HAVING sum(cents) <> 0
    ) THEN RAISE EXCEPTION 'Cycle totals differ after position backfill'; END IF;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION record_balance_handoff() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE dest text := COALESCE(NEW.household_of,NEW.merged_into);
BEGIN
  IF dest IS NULL OR COALESCE(OLD.household_of,OLD.merged_into) IS NOT NULL THEN RETURN NEW; END IF;
  UPDATE balance_handoffs SET account_id=dest WHERE account_id=NEW.member_id;
  INSERT INTO balance_handoffs VALUES(NEW.member_id,
    CASE WHEN NEW.updated_at IS DISTINCT FROM OLD.updated_at THEN NEW.updated_at ELSE clock_timestamp() END,dest);
  UPDATE cycle_positions SET account_id=dest WHERE account_id=NEW.member_id;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS record_balance_handoff ON members;
CREATE TRIGGER record_balance_handoff AFTER UPDATE OF household_of,merged_into ON members
  FOR EACH ROW EXECUTE FUNCTION record_balance_handoff();

CREATE OR REPLACE FUNCTION record_cycle_position() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE row_data ledger_entries; payer text;
BEGIN
  IF TG_OP='DELETE' THEN row_data := OLD; ELSE row_data := NEW; END IF;
  IF row_data.cycle_id IS NULL OR row_data.routing_only THEN RETURN NULL; END IF;
  payer := COALESCE(row_data.order_source,row_data.member_id);
  IF TG_OP='DELETE' THEN
    -- Only authorized maintenance can delete ledger entries.
    UPDATE cycle_positions SET net_cents=net_cents-(row_data.amount*100)::bigint
      WHERE cycle_id=row_data.cycle_id AND payer_id=payer;
  ELSE
    INSERT INTO cycle_positions VALUES(row_data.cycle_id,payer,row_data.member_id,(row_data.amount*100)::bigint)
      ON CONFLICT(cycle_id,payer_id) DO UPDATE SET net_cents=cycle_positions.net_cents+excluded.net_cents;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS record_cycle_position ON ledger_entries;
CREATE TRIGGER record_cycle_position AFTER INSERT OR DELETE ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION record_cycle_position();
