import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";

// Keep a transaction open independently of the two Neon HTTP batches.
export async function holdMemberLock(account, person, { allowKeyShare = false } = {}) {
  const connectionString = process.env.INT_TEST_DATABASE_URL?.trim() ||
    (process.env.INT_TEST_USE_DATABASE_URL === "1" && process.env.DATABASE_URL);
  if (!connectionString) throw new Error("Missing integration database");
  const client = new pg.Client({ connectionString, connectionTimeoutMillis: 5000 });
  try {
    await client.connect();
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout = '2s'");
    await client.query("SET LOCAL statement_timeout = '3s'");
    await client.query("SET LOCAL idle_in_transaction_session_timeout = '15s'");
    await client.query(
      `SELECT 1 FROM members WHERE member_id IN ($1, $2) ORDER BY member_id LIMIT 1
        FOR ${allowKeyShare ? "NO KEY UPDATE" : "UPDATE"}`,
      [account, person],
    );
    return {
      async waitForWaiters(count) {
        const deadline = Date.now() + 10000;
        while (Date.now() < deadline) {
          // A new connection can join after our first statistics snapshot.
          await client.query("SELECT pg_stat_clear_snapshot()");
          // The second waiter may queue behind the first rather than behind us.
          const { rows } = await client.query(`
            WITH RECURSIVE blocked(pid) AS (
              SELECT pg_backend_pid()
              UNION
              SELECT a.pid FROM pg_stat_activity a
              JOIN blocked b ON b.pid = ANY(pg_blocking_pids(a.pid))
              WHERE a.datname = current_database()
            )
            SELECT count(*)::int AS waiting FROM blocked WHERE pid <> pg_backend_pid()
          `);
          if (rows[0].waiting >= count) return;
          await delay(50);
        }
        throw new Error(`Expected ${count} waiting family operations`);
      },
      async release() {
        try { await client.query("ROLLBACK"); } finally { await client.end(); }
      },
    };
  } catch (error) {
    await client.end();
    throw error;
  }
}
