import { neon } from "@neondatabase/serverless";
import { withoutStripeIds } from "./audit-payload";
import { EXPORT_TABLE_NAMES, exportSpec, type ColumnKind, type ExportTable } from "./tables";

// The export's database side, on the driver itself: Drizzle's batch does not
// pass the isolation level, and balances only add up if every table is read
// at the same instant.

export const EXPORTS_PER_HOUR = 3;
// The public demo is one shared admin with invented data: three visitors must
// not close the button for everyone else.
const EXPORTS_PER_HOUR_DEMO = 60;

/** Above this the rows would not fit in one answer of Neon's HTTP driver (64 MB as text). */
export const MAX_EXPORT_BYTES = 30 * 1024 * 1024;

export type ExportRows = Record<ExportTable, (string | null)[][]>;
export type ExportData = { rows: ExportRows; logo: { base64: string; type: string } | null };

const client = () => {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required");
  return neon(url, { arrayMode: true });
};

function expression(column: string, kind: ColumnKind): string {
  if (kind === "text") return column;
  if (kind === "timestamp") return `to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
  return `${column}::text`;
}

// Names come from lib/export/tables.ts only, never from a request.
export function selectTable(table: ExportTable): string {
  const { columns, orderBy } = exportSpec(table);
  const list = Object.entries(columns).map(([name, kind]) => expression(name, kind));
  return `SELECT ${list.join(", ")} FROM ${table} ORDER BY ${orderBy}`;
}

/** Size on disk of what would be exported, to refuse before reading it. */
export async function exportBytes(): Promise<number> {
  const [[bytes]] = await client().query(
    "SELECT coalesce(sum(pg_table_size(name::regclass)), 0)::text FROM unnest($1::text[]) AS name",
    [EXPORT_TABLE_NAMES],
  );
  return Number(bytes);
}

/**
 * Takes one of the exports of this hour and writes who did it, before any data
 * is read. False when they are used up. The lock makes two requests at the
 * same time count each other.
 */
export async function reserveExport(userEmail: string): Promise<boolean> {
  const sql = client();
  const limit = process.env.DEMO_MODE === "true" ? EXPORTS_PER_HOUR_DEMO : EXPORTS_PER_HOUR;
  const [, written] = await sql.transaction([
    sql`SELECT pg_advisory_xact_lock(hashtext('data_export'))`,
    sql`INSERT INTO audit_log (audit_id, user_email, action, entity_type, payload_json, created_at)
      SELECT ${crypto.randomUUID()}, ${userEmail}, 'data_export', 'database', ${JSON.stringify({ tables: EXPORT_TABLE_NAMES })}, now()
      WHERE (SELECT count(*) FROM audit_log WHERE action = 'data_export' AND created_at > now() - interval '1 hour') < ${limit}
      RETURNING audit_id`,
  ]);
  return written.length > 0;
}

/** Every exported table at one instant, read only. */
export async function readExportData(): Promise<ExportData> {
  const sql = client();
  const results = await sql.transaction(
    [
      ...EXPORT_TABLE_NAMES.map((table) => sql.query(selectTable(table))),
      sql`SELECT logo_base64, logo_type FROM group_identity WHERE id = 1 AND logo_base64 IS NOT NULL AND logo_type IS NOT NULL`,
    ],
    { isolationLevel: "RepeatableRead", readOnly: true },
  );
  const logoRow = results.pop()?.[0] as [string, string] | undefined;
  const rows = Object.fromEntries(EXPORT_TABLE_NAMES.map((table, i) => [table, results[i]])) as ExportRows;
  const payload = Object.keys(exportSpec("audit_log").columns).indexOf("payload_json");
  for (const row of rows.audit_log) {
    const json = row[payload];
    if (json) row[payload] = withoutStripeIds(json);
  }
  return { rows, logo: logoRow ? { base64: logoRow[0], type: logoRow[1] } : null };
}
