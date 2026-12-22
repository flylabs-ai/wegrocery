#!/usr/bin/env bash
# Run from the repository root with PostgreSQL tools on PATH. Local, disposable,
# socket-only cluster. Never connect to a configured application database.
set -euo pipefail
export LC_ALL=C LANG=C
tmp=$(mktemp -d /tmp/wg61.XXXXXXXX)
trap 'pg_ctl -D "$tmp/data" -m fast -w stop >/dev/null && rm -rf "$tmp"' EXIT
initdb -D "$tmp/data" -A trust -U postgres --locale=C -E UTF8 >/dev/null
pg_ctl -D "$tmp/data" -o "-h '' -k $tmp" -l "$tmp/log" -w start >/dev/null
db=(psql -X -h "$tmp" -U postgres -d postgres)
up=drizzle/0061_order_accounts.sql
down=drizzle/0061_order_accounts_down.sql
"${db[@]}" -v ON_ERROR_STOP=1 <<'SQL'
CREATE TABLE members(member_id text PRIMARY KEY, household_of text, merged_into text, updated_at timestamptz);
CREATE TABLE order_cycles(cycle_id text PRIMARY KEY);
CREATE TABLE ledger_entries(entry_id text PRIMARY KEY, member_id text, cycle_id text, amount numeric,
  type text, note text, counterpart text, created_at timestamptz);
CREATE TABLE family_invites(member_id text, account_id text, status text, responded_at timestamptz);
CREATE TABLE audit_log(payload_json text, entity_id text, created_at timestamptz, entity_type text, action text);
CREATE TABLE _migrations(name text PRIMARY KEY);
INSERT INTO _migrations VALUES ('0060_cycle_completion.sql'),('0061_order_accounts.sql');
INSERT INTO members(member_id) VALUES ('p'),('a'),('b'),('q'),('partial');
INSERT INTO order_cycles VALUES ('c');
INSERT INTO ledger_entries VALUES
 -- An unpaired movement, an unconfirmed invite and an audit without
 -- a source are not sufficient evidence to reassign this historical debt.
 ('partial-charge','partial','c',-3,'order_charge',NULL,NULL,'2026-01-01'),
 ('partial-out','partial',NULL,3,'member_merge','Family: balance moved to A','absent','2026-01-02'),
 ('charge','p','c',-10,'order_charge',NULL,NULL,'2026-01-01'),
 ('out','p',NULL,10,'member_merge','Family: balance moved to A','in','2026-01-02'),
 ('in','a',NULL,-10,'member_merge','Family: received','out','2026-01-02'),
 ('paid','q','c',5,'order_payment',NULL,NULL,'2026-01-01'),
 ('cost','q','c',-5,'order_charge',NULL,NULL,'2026-01-01');
INSERT INTO family_invites VALUES ('partial','a','pending',NULL);
INSERT INTO audit_log VALUES ('{"absorbed":{}}','a','2026-01-02','member','join_family');
INSERT INTO family_invites VALUES ('q','a','accepted','2026-01-02');
INSERT INTO audit_log VALUES ('{"absorbed":{"memberId":"a"}}','b','2026-01-03','member','merge_member');
SQL
"${db[@]}" -v ON_ERROR_STOP=1 -f "$up" >/dev/null
"${db[@]}" -v ON_ERROR_STOP=1 <<'SQL'
DO $$
BEGIN
  IF (SELECT count(*) FROM cycle_positions WHERE account_id='b' AND
    ((payer_id='p' AND net_cents=-1000) OR (payer_id='q' AND net_cents=0))) <> 2
    THEN RAISE EXCEPTION 'incorrect backfill'; END IF;
  IF NOT EXISTS (SELECT 1 FROM cycle_positions WHERE cycle_id='c' AND payer_id='partial'
    AND account_id='partial' AND net_cents=-300) OR EXISTS (
      SELECT 1 FROM balance_handoffs WHERE source_id='partial'
    ) THEN RAISE EXCEPTION 'incomplete evidence changed the historical account'; END IF;
END $$;
INSERT INTO ledger_entries(entry_id,member_id,cycle_id,amount,type,created_at,order_source)
 VALUES ('routed','b','c',2,'correction',now(),'p');
SQL
snapshot() {
  pg_dump -h "$tmp" -U postgres -d postgres --no-owner | sed '/^\\restrict /d;/^\\unrestrict /d'
}
snapshot >"$tmp/before"
# Intentionally omit ON_ERROR_STOP. The guard must abort the entire script.
"${db[@]}" -f "$down" >"$tmp/result" 2>&1
grep -q 'Keep 0061' "$tmp/result"
snapshot >"$tmp/after"
cmp "$tmp/before" "$tmp/after"
# Only this minimal fixture allows DELETE. Never remove real ledger entries.
"${db[@]}" -v ON_ERROR_STOP=1 -c "DELETE FROM ledger_entries WHERE entry_id='routed'" >/dev/null
"${db[@]}" -v ON_ERROR_STOP=1 -f "$down" >/dev/null
test "$("${db[@]}" -Atc "SELECT name FROM _migrations")" = 0060_cycle_completion.sql
test "$("${db[@]}" -Atc "SELECT to_regclass('cycle_positions') IS NULL AND to_regclass('balance_handoffs') IS NULL")" = t
echo "0061 backfill, protected down and clean removal passed"
