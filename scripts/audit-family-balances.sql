-- Does not detect former members, offsetting errors with a zero net,
-- misrouted credits between active accounts, missing handoffs, wrong
-- cycle allocations, refund destinations or notification recipients.
-- Read only. Run only with explicit approval. Former members require
-- separate historical review. No names, ids or addresses are returned.
WITH balances AS (
  SELECT CASE WHEN m.household_of IS NOT NULL THEN 'family' ELSE 'merged' END AS kind,
         SUM(l.amount) AS balance
  FROM members m JOIN ledger_entries l ON l.member_id = m.member_id
  WHERE m.household_of IS NOT NULL OR m.merged_into IS NOT NULL
  GROUP BY m.member_id, m.household_of
  HAVING SUM(l.amount) <> 0
)
SELECT COALESCE(kind, 'total') AS kind, COUNT(*) AS affected_accounts,
       COALESCE(SUM(balance), 0) AS net, COALESCE(SUM(ABS(balance)), 0) AS absolute_total
FROM balances
GROUP BY GROUPING SETS ((kind), ())
ORDER BY kind;
