import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { EXPORT_TABLE_NAMES, EXPORT_TABLES, EXCLUDED_TABLES, exportSpec, isSignInTable, type ColumnKind } from "@/lib/export/tables";
import { EXPORT_COPY } from "@/lib/i18n/data-export";
import { brand } from "@/lib/brand";
import { csvDialect } from "@/lib/export/csv";
import { describeDb, makeScope } from "./fixtures";

const session = vi.hoisted(() => ({ user: null as Record<string, unknown> | null }));
const background = vi.hoisted(() => [] as Promise<unknown>[]);
vi.mock("@/auth", () => ({ auth: async () => (session.user ? { user: session.user } : null) }));
vi.mock("next/server", async (original) => ({
  ...(await original<object>()),
  after: (work: () => Promise<unknown>) => background.push(work()),
}));

const KINDS: Record<string, ColumnKind> = {
  text: "text",
  jsonb: "json",
  integer: "integer",
  bigint: "integer",
  smallint: "integer",
  numeric: "decimal",
  boolean: "boolean",
  "timestamp with time zone": "timestamp",
};

// "Export all data" (app/api/admin/export) on a real database.
describeDb("data export", () => {
  const scope = makeScope("export");
  const { sql, prefix } = scope;
  const admin = { email: `${prefix}@example.invalid`, active: true, role: "admin", memberId: scope.memberId, fullName: "Int admin" };
  const { delimiter } = csvDialect(brand.locale);

  const post = async (origin = "https://app.example.org") => {
    const { POST } = await import("@/app/api/admin/export/route");
    const response = await POST(
      new Request("https://app.example.org/api/admin/export", { method: "POST", headers: { origin, host: "app.example.org" } }),
    );
    await Promise.all(background.splice(0));
    return response;
  };
  const parse = (bytes: Uint8Array): string[][] => {
    const text = strFromU8(bytes).replace(/^\ufeff/, "");
    const rows: string[][] = [[]];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c !== '"') cell += c;
        else if (text[i + 1] === '"') cell += text[++i];
        else quoted = false;
      } else if (c === '"') quoted = true;
      else if (c === delimiter || c === "\r") {
        rows.at(-1)!.push(cell);
        cell = "";
        if (c === "\r") {
          i++;
          rows.push([]);
        }
      } else cell += c;
    }
    return rows.slice(0, -1);
  };
  const forget = () => sql`DELETE FROM audit_log WHERE action = 'data_export' AND user_email = ${admin.email}`;

  beforeAll(async () => {
    await scope.createMember();
    await sql`INSERT INTO ledger_entries (entry_id, member_id, entry_date, type, amount, note, created_by, created_at)
      VALUES (${scope.id("a")}, ${scope.memberId}, now(), 'topup', 50.25, ${'=HYPERLINK("x");\nline'}, 'int-test', now()),
             (${scope.id("b")}, ${scope.memberId}, now(), 'order_charge', -12.40, '-5', 'int-test', now())`;
  });
  beforeEach(async () => {
    session.user = admin;
    await forget();
  });
  afterAll(async () => {
    await forget();
    await scope.cleanup();
  });

  it("lists every table and column of a migrated database, with the right kind", async () => {
    const found = (await sql`SELECT c.table_name, c.column_name, c.data_type FROM information_schema.columns c
      JOIN information_schema.tables t USING (table_schema, table_name)
      WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE' AND c.table_name NOT LIKE 'int\\_%'`) as Record<string, string>[];
    const problems = found.flatMap(({ table_name: table, column_name: column, data_type: type }) => {
      if (isSignInTable(table) || EXCLUDED_TABLES[table]) return [];
      if (!(table in EXPORT_TABLES)) return [`${table}: not listed in lib/export/tables.ts`];
      const { columns, omitted } = exportSpec(table as keyof typeof EXPORT_TABLES);
      if (omitted?.[column]) return [];
      return columns[column] === KINDS[type] ? [] : [`${table}.${column} (${type}): listed as ${columns[column] ?? "nothing"}`];
    });
    expect(problems).toEqual([]);
  });

  it("gives an admin a zip whose movements add up to every balance", async () => {
    const response = await post();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/zip");
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
    const { files: names } = EXPORT_COPY[brand.locale];
    for (const name of [names.readme, names.columns, ...EXPORT_TABLE_NAMES.map((n) => `${n}.csv`)]) expect(files).toHaveProperty([name]);

    const [header, ...rows] = parse(files["ledger_entries.csv"]);
    const at = (name: string) => header.indexOf(name);
    const cents = new Map<string, number>();
    for (const row of rows) {
      const id = row[at("member_id")];
      cents.set(id, (cents.get(id) ?? 0) + Math.round(Number(row[at("amount")].replace(",", ".")) * 100));
    }
    const balances = (await sql`SELECT member_id, (sum(amount) * 100)::bigint::int AS cents FROM ledger_entries GROUP BY member_id`) as { member_id: string; cents: number }[];
    expect(cents).toEqual(new Map(balances.map((b) => [b.member_id, b.cents])));
    expect(cents.get(scope.memberId)).toBe(3785);

    const note = (id: string) => rows.find((r) => r[at("entry_id")] === scope.id(id))![at("note")];
    expect(note("a")).toBe('\'=HYPERLINK("x");\nline');
    expect(note("b")).toBe("'-5");
  });

  it("refuses everyone who is not an active admin, and other sites", async () => {
    for (const user of [null, { ...admin, role: "utenti" }, { ...admin, role: "utenti", ordersReferent: true }, { ...admin, active: false }]) {
      session.user = user;
      expect((await post()).status).toBe(403);
    }
    session.user = admin;
    expect((await post("https://evil.example.org")).status).toBe(403);
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM audit_log WHERE action = 'data_export' AND user_email = ${admin.email}`;
    expect(n).toBe(0);
  });

  it("stops at three an hour, also with requests at the same time", async () => {
    const statuses = (await Promise.all([post(), post(), post(), post(), post()])).map((r) => r.status).sort();
    expect(statuses).toEqual([200, 200, 200, 429, 429]);
    await sql`UPDATE audit_log SET created_at = now() - interval '61 minutes' WHERE action = 'data_export' AND user_email = ${admin.email}`;
    expect((await post()).status).toBe(200);
  });
});
