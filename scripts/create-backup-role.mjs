// Creates (or rotates) the read-only role a nightly backup connects with: it
// reads everything except the sign-in tables (auth_*) and writes nothing. Run
// it as the database owner, with the direct address (not the -pooler one):
//
//   DATABASE_URL="<owner address>" node scripts/create-backup-role.mjs \
//     --save-url <file> --save-as <NAME> [--role backup_ro] [--allow-prod]
//
// It generates the password, appends NAME="<the role's address>" to <file>
// (mode 600) and checks, connected as the role, what it can and cannot do.
// Running it again changes the password: the old address stops working.
// Nothing secret is printed. Rollback: docs/agents/database.md.
import { randomBytes } from "node:crypto";
import { appendFileSync, chmodSync } from "node:fs";
import { neon } from "@neondatabase/serverless";
import { refusesProduction } from "./db-migrate-lib.mjs";
import { backupRoleStatements, isPooledHost, roleUrl } from "./db-role-lib.mjs";

const flag = (name) => {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : undefined;
};
const fail = (message) => {
  console.error(message);
  process.exit(1);
};

const url = process.env.DATABASE_MIGRATION_URL || process.env.DATABASE_URL;
const role = flag("--role") ?? "backup_ro";
const saveTo = flag("--save-url");
const saveAs = flag("--save-as");
if (!url) fail("DATABASE_URL (the owner's address) is required");
if (!saveTo || !/^[A-Z][A-Z0-9_]*$/.test(saveAs ?? "")) {
  fail("--save-url <file> and --save-as <NAME> are required (NAME: upper case letters, digits and underscores)");
}
if (isPooledHost(url)) fail("this is the pooled address: use the direct one, whose host has no -pooler");
if (refusesProduction(url, process.env, process.argv)) {
  fail(`${new URL(url).host} is the production database (PRODUCTION_DB_HOST): pass --allow-prod to run against it`);
}

const sql = neon(url);
const [{ db }] = await sql`SELECT current_database() AS db`;
console.log(`== ${new URL(url).host} · role: ${role} ==`);
const password = randomBytes(24).toString("base64url");
// One transaction: a failure halfway leaves the previous password working.
await sql.transaction(backupRoleStatements(role, password, db).map((statement) => sql.query(statement)));

const address = roleUrl(url, role, password);
const [check] = await neon(address)`
  SELECT has_schema_privilege(current_user, 'public', 'CREATE') AS can_create,
    coalesce(bool_or(has_table_privilege(c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE')), false) AS can_write,
    coalesce(bool_or(has_table_privilege(c.oid, 'SELECT')) FILTER (WHERE starts_with(c.relname, 'auth_')), false) AS reads_sign_in,
    coalesce(bool_and(has_table_privilege(c.oid, 'SELECT')) FILTER (WHERE NOT starts_with(c.relname, 'auth_')), false) AS reads_data
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')`;
if (check.can_create || check.can_write || check.reads_sign_in || !check.reads_data) {
  fail(`${role} does not have the expected permissions, its address was not saved: ${JSON.stringify(check)}`);
}
appendFileSync(saveTo, `${saveAs}="${address}"\n`, { mode: 0o600 });
chmodSync(saveTo, 0o600);
console.log(`address saved as ${saveAs} in ${saveTo}`);
console.log(`✅ role ${role} ready: reads public except auth_*, writes nothing`);
