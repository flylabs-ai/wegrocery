# Database: environments, migrations, backups

Part of [AGENTS.md](../../AGENTS.md). Read it before a migration, a script on a shared database, a backup or a restore.

## Database environments & access (since 2026-07-10)

- **Local dev runs on a Neon branch `staging`**, never on production:
  `.env.local`'s `DATABASE_URL` points there. Staging's own database is the
  branch `staging` of project `wegrocery` (`winter-union-96408543`, org FlyLabs.ai),
  invented data only. The prod connection string lives ONLY in `.env.prod.local`, reserved
  for migrations the user explicitly confirmed. Never point local dev at prod.
- **Agent access**: Neon MCP (registered in `.mcp.json`, OAuth on first use)
  or `neonctl` (machine-wide OAuth token). Agents operate autonomously on
  non-prod branches; anything touching `production` needs Federico's explicit
  per-operation confirmation.
- **Two installations, two Neon projects** (since 2026-12-30): `wegrocery`
  (branches `production` and `staging`, both invented data) and Porta Moneta's
  `wegrocery-porta-moneta` (`small-breeze-14972344`, real members). Never copy
  data from the second to the first.
- **Staging does not migrate on build**: apply a migration to the `staging`
  branch of `wegrocery` before merging to `staging`. Until the previous staging is
  closed, apply it to the `staging` branch of `wegrocery-porta-moneta` too
  (`br-blue-morning-alztuzoj`), which `gas-staging.portamoneta.org` still uses.
  `wegrocery.flylabs.ai` migrates itself on build (`MIGRATE_ON_BUILD`, with
  `DATABASE_MIGRATION_URL` for the owner role).
- **Migrations** (since 2026-07-11, issue #85; FlyLabs Kit module
  `migrazioni` 1.0 since 2026-11-16): `scripts/db-migrate.mjs` and
  `scripts/db-migrate-lib.mjs` are the kit's runner, copied unchanged (do not
  edit them here; the app's own helpers are in `scripts/db-role-lib.mjs`). It
  tracks applied files and their SHA-256 checksum in `_migrations`: an applied
  file is immutable, a fix goes in a new file. Flow for a schema change: write
  the next `drizzle/NNNN_*.sql` (additive, idempotent), then run
  `npm run db:migrate` per environment (defaults to `.env.local` = the
  `staging` Neon branch; target another DB with
  `DATABASE_URL=… node scripts/db-migrate.mjs --dir drizzle`). `--status` and
  `--dry-run` write nothing. There is no `--baseline` any more: every
  installation already has its ledger. This replaces the one-off-script
  convention; `db:push` remains for local schema iteration only.
- **No real data in the repo, and DB-writing scripts refuse prod by default.**
  The repository is public: never commit one-off scripts, fixtures or seeds
  that contain real members' names, emails or balances (the 2026 one-off
  `scripts/reconcile-balances.mjs` was removed for this reason; its history
  is not rewritten). Keep such scripts outside the repo or read the data from
  a local, git-ignored file. Any new script that writes to the database must
  compare `new URL(process.env.DATABASE_URL).host` with the production host
  and exit unless an explicit flag (e.g. `--allow-prod`) is passed, so a
  mis-pointed `.env` cannot mutate production silently. Existing scripts:
  `seed-demo.ts` refuses to run without `DEMO_MODE=true` (prod never sets
  it); `db-migrate.mjs` targets production on purpose at promotion time:
  with `PRODUCTION_DB_HOST` set to the production host (in the local env
  files of whoever migrates) it refuses that host unless `--allow-prod` is
  passed; `MIGRATE_ON_BUILD` passes it itself. Each migration file runs in one
  transaction (a Neon WebSocket client, only in the migration process) with
  `SET LOCAL lock_timeout = '5s'`, an advisory lock and its `_migrations`
  record, so a file that fails or waits too long for a lock leaves nothing
  behind and stays pending. Nothing
  that Postgres refuses in a transaction (any `CONCURRENTLY`, `VACUUM`,
  database-level commands): the runner refuses such a file before applying
  anything. A new migration has `Apply:` and `Rollback:` lines in its header,
  a `NNNN_name_down.sql` the runner never applies, and a test; from 0036 on
  `scripts/db-role-lib.test.ts` checks the rollback file and the header
  (Playbook 5.3, 6.1, 6.2; `docs/operating-two-environments.md`).
- **Integration tests against a real DB by hand** (CI does it on its own project, see [operations.md](operations.md)): create
  a throwaway Neon branch, point the test run at it, delete it after —
  `npx -y neonctl branches create --name test-x --project-id fancy-violet-07607612 --org-id org-little-scene-27994536` (project `wegrocery-ci`, fake data only)
  then `npx -y neonctl branches delete test-x …`. Cheap (copy-on-write) and
  safe; the vitest suite itself stays pure by design.

## Production database access

- **`vercel env pull` returns an empty string for `DATABASE_URL`, `AUTH_SECRET`,
  `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`.** These are marked *Sensitive* in the
  Vercel project (not just *Encrypted*), and Sensitive values are unreadable
  via CLI/API/dashboard after creation, by Vercel's own design — this is not a
  permission problem to work around. Get the prod connection string from
  **console.neon.tech** → the right project → *Connection Details* instead.
- Both `porta-moneta` (prod) and `wegrocery-demo` live under the same Vercel
  team/scope already used by the local CLI login (`vercel project ls` lists
  both). `vercel link --project porta-moneta --yes` from a throwaway directory
  (not this repo checkout, to avoid leaving the working copy linked to prod)
  is enough if you need `vercel env ls` / non-Sensitive vars.
- For a **surgical prod schema change** (e.g. adding a constraint), prefer a
  small one-off script against `@neondatabase/serverless` with an explicit
  pre-flight check over `npm run db:push` — `db:push` diffs the *entire*
  schema against `schema.ts` and can pick up unintended drift on a DB you
  haven't touched in a while. Real example (2026-07-07,
  `drizzle/0008_unique_constraints.sql`): the pre-flight query in the
  migration's header found a genuine duplicate (two "Kiwi" products in one
  closed cycle, with real order lines attached) — resolved by merging the
  order lines onto the surviving product row and deleting the duplicate
  *before* creating the unique index. Never delete conflicting rows blindly;
  a pre-flight hit is an app-level bug worth understanding first.

## Backup & Restore

Neon keeps a short point-in-time history (it depends on the plan; see neon.com/pricing), so we ship a daily off-site backup to Google Drive.

**Workflow**: [`.github/workflows/backup.yml`](../../.github/workflows/backup.yml) runs every day at 03:00 UTC (also via `workflow_dispatch`). It `pg_dump`s the Neon production DB, gzips the result, **encrypts it with [age](https://age-encryption.org)** and `rclone copy`s it to `gdrive:PortaMoneta/GAS-Backups/` as `gas-backup-YYYY-MM-DD.sql.gz.age`. Nothing readable is written to disk or reaches Drive; without `BACKUP_AGE_RECIPIENT` the job fails instead of uploading a readable dump. After a successful upload it prunes that folder's own `gas-backup-*.sql.gz.age` files (and the unencrypted `gas-backup-*.sql.gz` of before 2026-11) older than **90 days** (`rclone delete --min-age 90d`, top level only, other files untouched; Drive keeps them in the trash).

**Required GitHub Secrets** (Settings → Secrets and variables → Actions):

| Secret | Value |
|---|---|
| `DATABASE_URL` | Neon production connection string (same as Vercel) |
| `RCLONE_CONFIG` | Full contents of local `~/.config/rclone/rclone.conf` after running `rclone config` (remote named `gdrive`) |
| `GDRIVE_BACKUP_PATH` | `gdrive:PortaMoneta/GAS-Backups` |
| `BACKUP_AGE_RECIPIENT` | age public key (`age1...`) of the group's backup key. The private key stays with whoever runs the group (password manager), never in GitHub: it opens a backup for a real restore |
| `BACKUP_AGE_RECIPIENT_RESTORE` | Public key of a second key made only for the weekly restore test |
| `AGE_RESTORE_IDENTITY` | Private key (`AGE-SECRET-KEY-1...`) of that second key, read only by `restore-test.yml` |

Two keys, so GitHub never holds the group's own: `age-keygen -o backup-age-key.txt` (keep it safe: without it the backups cannot be opened) and `age-keygen -o restore-ci-key.txt`; `age-keygen -y <file>` prints a key's public half.

**The role for a backup.** `backup.yml` above connects with the owner's address. A new backup of another installation uses a read-only role instead, created or rotated by the database owner on the direct address (a dump does not work through Neon's pooler):

```bash
DATABASE_URL="<owner address, no -pooler>" node scripts/create-backup-role.mjs \
  --save-url <file outside the repository> --save-as BACKUP_DB_URL_<NAME>   # --allow-prod when asked
```

`backup_ro` reads every table except `auth_*` and writes nothing: sign-in codes are 6 digits with a plain hash, so whoever reads those tables can work them out. The protection is the permissions, not `default_transaction_read_only`, which a client can switch off. The dump therefore needs `--exclude-table='public.auth_*'` (`--exclude-table-data` still locks the table and fails), and a restore starts with empty sign-in tables: members sign in again. Running the script again changes the password, so the saved address must be replaced; it is also the answer to a leaked address. A new sign-in table must keep the `auth_` prefix, and the script must run again after its migration, because default privileges make every new table readable. Way back: `appRoleRevokeStatements("backup_ro", database)`. Tested in `test/int/backup-role.integration.test.ts`.

**Weekly proof.** `restore-test.yml` (Sundays 04:30 UTC) does steps 2 to 4 below on its own and opens an issue if the restore, the counts or the invariants fail.

**Restore procedure.** **Never restore directly into production** — always do it on a throwaway Neon branch first, verify, then promote or selectively copy rows back.

```bash
# 1. Download gas-backup-YYYY-MM-DD.sql.gz.age from
#    Google Drive → IT & Processi → Porta Moneta App GAS → Backup_DB
#    and decrypt it with the group's backup key:
age -d -i backup-age-key.txt gas-backup-YYYY-MM-DD.sql.gz.age | gunzip > gas-backup-YYYY-MM-DD.sql
#    (a dump of before 2026-11 is a plain .sql.gz: gunzip it)

# 2. In the Neon console (console.neon.tech):
#    Branches → "Create branch" → from production → name e.g. "restore-test"
#    → copy the new branch's "Connection string" (pooled is fine).
export RESTORE_URL='postgresql://…neon.tech/neondb?sslmode=require'

# 3. Wipe the branch's schema (it inherits prod data — we need a clean slate)
#    and load the dump:
psql "$RESTORE_URL" -c "DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;"
psql "$RESTORE_URL" -f gas-backup-YYYY-MM-DD.sql

# 4. Sanity check the restore:
psql "$RESTORE_URL" -c "
  SELECT 'members' AS t, count(*) FROM members
  UNION ALL SELECT 'order_cycles', count(*) FROM order_cycles
  UNION ALL SELECT 'orders', count(*) FROM orders
  UNION ALL SELECT 'ledger_entries', count(*) FROM ledger_entries;
"
```

Then choose your path:

- **Inspect only / look up a value** — query the branch, then delete it from the Neon console when done. Production is untouched.
- **Recover a few specific rows** — `pg_dump --data-only --table=public.<table> "$RESTORE_URL"` filtered by `--where`, then `psql "$PROD_URL"` to apply. Keeps production live.
- **Full production restore (catastrophic loss)**: in the Neon console, **Reset production from this branch** (or: rename production → production-broken, promote restore-test → production). Then update `DATABASE_URL` in Vercel only if the connection string changed. Stop Vercel traffic during the swap with a maintenance flag in `vercel.json` or by pausing the project.

`pg_dump` runs with `--no-owner --no-privileges --format=plain` so the dump is portable across Neon branches without role-name conflicts. The `\restrict` / `\unrestrict` directives at the top and bottom are PG 17 metadata — `psql` handles them transparently.
