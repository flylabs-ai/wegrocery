import { readdirSync } from "node:fs";
import { is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import * as schema from "@/lib/db/schema";
import { afterAll, describe, expect, it } from "vitest";
import { admitEmail, memberForNewSession } from "@/lib/auth/admission";
import { rawClient, testSql as sql } from "./fixtures";

// A new installation on its first day: an empty database that has just
// applied every migration from 0000. CI runs this file alone on such a
// database with INT_TEST_FRESH=1; everywhere else it is skipped, since its
// assertions (no member yet) hold only there. With INT_TEST_FRESH_RESTRICTED=1
// the suite connects as the restricted role created before the first
// migration, as the console installs a group.
const describeFresh =
  process.env.INT_TEST_DB_READY === "1" && process.env.INT_TEST_FRESH === "1" ? describe : describe.skip;

describeFresh("a new installation", () => {
  const first = "first.admin@example.invalid";
  const saved = process.env.BOOTSTRAP_ADMIN_EMAIL;
  process.env.BOOTSTRAP_ADMIN_EMAIL = first;

  afterAll(() => {
    if (saved === undefined) delete process.env.BOOTSTRAP_ADMIN_EMAIL;
    else process.env.BOOTSTRAP_ADMIN_EMAIL = saved;
  });

  it("has applied every migration and has no member", async () => {
    const files = readdirSync("drizzle").filter((f) => f.endsWith(".sql") && !f.endsWith("_down.sql")).sort();
    const applied = await sql`SELECT name FROM _migrations ORDER BY name`;
    expect(applied.map((r) => r.name)).toEqual(files);
    expect(await sql`SELECT 1 FROM members`).toHaveLength(0);
  });

  it("has every table and column the code's schema declares", async () => {
    const missing: string[] = [];
    for (const value of Object.values(schema)) {
      if (!is(value, PgTable)) continue;
      const { name, columns } = getTableConfig(value);
      const rows = await sql`SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = ${name}`;
      const have = new Set(rows.map((r) => String(r.column_name)));
      for (const c of columns) if (!have.has(c.name)) missing.push(`${name}.${c.name}`);
    }
    expect(missing).toEqual([]);
  });

  it.runIf(process.env.INT_TEST_FRESH_RESTRICTED === "1")(
    "connects with a role that cannot change the schema or write the migration ledger",
    async () => {
      const [{ can_create }] = await sql`SELECT has_schema_privilege(current_user, 'public', 'CREATE') AS can_create`;
      expect(can_create).toBe(false);
      const asApp = rawClient();
      await expect(asApp.query("CREATE TABLE fresh_probe (id int)")).rejects.toThrow();
      await expect(asApp.query("DROP TRIGGER ledger_entries_append_only ON ledger_entries")).rejects.toThrow();
      await expect(asApp.query("INSERT INTO _migrations (name) VALUES ('fresh_probe')")).rejects.toThrow();
    },
  );

  it.runIf(process.env.INT_TEST_FRESH_RESTRICTED === "1")(
    "grants the restricted app role data access to every push table",
    async () => {
      const grants = await sql`SELECT table_name, privilege,
        has_table_privilege(current_user, 'public.' || table_name, privilege) AS granted
        FROM unnest(ARRAY['push_subscriptions', 'push_consents', 'push_deliveries']) AS t(table_name)
        CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE']) AS p(privilege)`;
      expect(grants).toHaveLength(12);
      expect(grants.filter((row) => !row.granted)).toEqual([]);
    },
  );

  it.runIf(process.env.INT_TEST_FRESH_RESTRICTED === "1")(
    "can maintain both routing tables through invoker triggers but cannot own or truncate them",
    async () => {
      const grants = await sql`SELECT relname, relowner = current_user::regrole AS owner,
        has_table_privilege(current_user, oid, 'SELECT') AND has_table_privilege(current_user, oid, 'INSERT')
        AND has_table_privilege(current_user, oid, 'UPDATE') AS usable,
        has_table_privilege(current_user, oid, 'TRUNCATE') AS can_truncate
        FROM pg_class WHERE oid IN ('public.balance_handoffs'::regclass, 'public.cycle_positions'::regclass)`;
      expect(grants).toHaveLength(2);
      for (const grant of grants) expect(grant).toMatchObject({ owner: false, usable: true, can_truncate: false });
    },
  );

  it("has the guards of the order preparation fee (0026)", async () => {
    const [idx] = await sql`SELECT indexdef FROM pg_indexes
      WHERE indexname = 'ledger_entries_cycle_member_system_charge_live_uniq'`;
    expect(idx?.indexdef).toMatch(/handling_charge/);
    expect(await sql`SELECT 1 FROM pg_indexes WHERE indexname = 'ledger_entries_cycle_member_charge_live_uniq'`).toHaveLength(0);
    expect(await sql`SELECT 1 FROM pg_trigger WHERE tgname = 'order_cycles_fee_frozen'`).toHaveLength(1);
  });

  it("refuses a stranger", async () => {
    expect(await admitEmail("stranger@example.invalid", { emailVerified: true })).toEqual({
      kind: "deny",
      error: "NotMember",
    });
  });

  it("makes the BOOTSTRAP_ADMIN_EMAIL address the first admin at its first sign-in", async () => {
    expect(await admitEmail(first, { emailVerified: true })).toEqual({ kind: "bootstrapAdmin" });
    const memberId = await memberForNewSession(first, null);
    expect(memberId).toBeTruthy();
    const [m] = await sql`SELECT email, role, active FROM members WHERE member_id = ${memberId}`;
    expect(m).toEqual({ email: first, role: "admin", active: true });
    const audit = await sql`SELECT action FROM audit_log WHERE entity_id = ${memberId}`;
    expect(audit.map((r) => r.action)).toEqual(["bootstrap_admin"]);
    expect(await admitEmail(first, { emailVerified: true })).toEqual({ kind: "member", memberId });
  });

  it("ignores the variable once an admin exists", async () => {
    process.env.BOOTSTRAP_ADMIN_EMAIL = "second@example.invalid";
    expect(await admitEmail("second@example.invalid", { emailVerified: true })).toEqual({
      kind: "deny",
      error: "NotMember",
    });
    expect(await memberForNewSession("second@example.invalid", null)).toBeNull();
    expect(await sql`SELECT 1 FROM members`).toHaveLength(1);
  });
});
