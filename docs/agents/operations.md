# Operations: environments, database, CI, releases, backups

Part of [AGENTS.md](../../AGENTS.md). Read it before a migration, a release, a workflow, a script on a shared database or a dependency upgrade.

## Tests, configuration and workflows

**Integration tests** (`*.integration.test.ts`, `vitest.int.config.ts`): the real queries against Postgres, for what unit tests cannot show (guarded writes, concurrent events, migrations). They run only with `INT_TEST_DATABASE_URL` set, or with `INT_TEST_USE_DATABASE_URL=1` when the `DATABASE_URL` in the environment is already a test database (e.g. `INT_TEST_USE_DATABASE_URL=1 node --env-file=.env.demo.local node_modules/vitest/vitest.mjs run -c vitest.int.config.ts`); otherwise they are skipped. Never point them at production. Each test builds its rows with `makeScope()` (`test/int/fixtures.ts`): one fake member per run, ids prefixed `int_`, removed in `afterAll`. The setup drops `RESEND_API_KEY` and `STRIPE_SECRET_KEY` from the environment, so a test can neither send an email nor call Stripe. In CI the `integration` job creates a throwaway Neon branch, applies the pending migrations and runs the suite; it needs the `NEON_API_KEY` secret and the `NEON_PROJECT_ID` variable and is skipped without them (forks). `NEON_PROJECT_ID` must be a project with fake data only (the demo), never production: the repository is public, so the job masks the branch's connection string before any step can print it. Once the project has a restricted role (`app_rw`) next to the owner, `neonctl connection-string` needs the owner named: the workflows pass `--role-name "${NEON_OWNER_ROLE:-neondb_owner}"` (set the `NEON_OWNER_ROLE` variable if the project's owner has another name).

**Configuration status**: `configStatus` (`lib/config-status.ts`, pure) lists what a deploy has set up, by variable name and state, never a value: the card in admin → Impostazioni and `npm run doctor` show it. A new migration goes in `lib/migrations.ts` too (a test compares it with `drizzle/`); a new environment variable gets an item there, a line in `.env.example` and a row in `docs/upgrading.md`. `MIGRATE_ON_BUILD=true` makes `npm run build` apply pending migrations first, on production builds (and builds outside Vercel) only. **New installations**: `docs/self-hosting.md` (Deploy to Vercel button, keep it in sync with the variables a deploy needs); `BOOTSTRAP_ADMIN_EMAIL` makes its address the first admin while no active admin exists (`lib/auth/admission.ts`). CI applies every migration to an empty database and runs `test/int/fresh-install.integration.test.ts` there: a migration must work from `0000` too.

**Runtime identity** (migration 0034, table `group_identity`, one row `id = 1`): name, short name, contacts, URLs, colours and logo can be changed by an admin (admin → Impostazioni, or the first-run wizard at `/admin/avvio`). Server code reads `await getBrand()` (`lib/brand/get-brand.ts`: `NEXT_PUBLIC_BRAND_JSON` merged with the DB overrides, rules in `lib/brand/identity.ts`), never the static `brand` import, for anything a group can change; locale, currency and time zone stay build-time (`brand` is fine for those, and in client components). The logo is stored base64 (PNG/JPEG/WebP checked by magic bytes, 512 KB max, no SVG) and served by `app/brand/[file]`; PWA icons and the manifest follow it. Installs that already had members got a completed row, so the wizard shows only on new installs.

**Instance stats** (`/api/instance-stats`, `lib/instance-stats/`, FlyLabs Kit module `console`): with `INSTANCE_STATS_SECRET` (32+ chars) set, a GET signed with HMAC-SHA256 of `<ts>.GET./api/instance-stats` (5-minute window) returns anonymous counts (members, cycles, orders in 30 days, DB size, config states, pending migrations, version); anything else is a 404. Signed with `x-flylabs-timestamp` / `x-flylabs-signature` it answers the kit's envelope (`app: "wegrocery"`, `counts` by name, among them today's and 7-day totals of the installed-app launches and push events (`pwaLaunchStandalone7d`, `pushDeviceOn7d` ...) and the 30-day totals of the invites (`inviteInstallShown30d` ...), plus `lastClosedAt`, `paymentMode`, `setupCompleted`; `lib/instance-stats/envelope.ts`); signed with the older `x-wegrocery-*` pair, the shape consoles read before the kit. No amounts and no personal data, ever. The FlyLabs Console (separate repository) is the caller: it reads both shapes, and the pair it signs with is chosen per instance.

**Nightly UI check**: `.github/workflows/ui-check.yml` runs `scripts/ui-check.mjs` after the demo reset: the main member and admin pages at 390, 820 and 1280 px against the demo (`vars.UI_CHECK_URL`, else the public demo on the upstream repository; a `DEMO_MODE` deploy only, it signs in through the demo buttons). It fails on axe problems of serious or critical impact (axe runs on the whole page height, so the sticky bottom bar does not count the row behind it as an obscured target), horizontal scrolling and four keyboard paths (order stepper, focus back after a sheet, visible focus outline, Esc on the cycle-close review), and the `notify` job opens (or comments on) one issue. Labels are matched in English and Italian. Locally: install `playwright` and `@axe-core/playwright` next to a copy of the script and run it with `UI_CHECK_URL=http://localhost:3000` (`CHROMIUM_PATH` for a preinstalled browser).

**Releases**: open the `staging` → `main` PR with `?template=release.md` (`.github/PULL_REQUEST_TEMPLATE/release.md`): upgrade notes, migration before the merge, smoke test on `/api/health`, rollback. The merge to `main` tags `vX.Y.Z` and publishes the GitHub release by itself (`.github/workflows/release.yml`, notes from that version's `CHANGELOG.md` entry, upstream repository only). An installation whose Git deploys Vercel blocks sets the `VERCEL_DEPLOY_HOOK` repository secret: `.github/workflows/deploy-hook.yml` then calls the hook on every push to `main`. To redeploy production without a code change (a new variable, a rotated key), run `.github/workflows/deploy-production.yml` from the Actions tab: it calls the `VERCEL_PRODUCTION_DEPLOY_HOOK` hook once, never on push, and fails when the secret is missing.

**Planned cycles opening by themselves**: a planned opening is a day (the form asks for a date; `readPlannedOpening` stores 00:00 in the group's time zone). `vercel.json` runs a Vercel Cron once a day at 05:00 UTC on `/api/cron/open-cycles` (closed, 404, without a `CRON_SECRET` of 32+ characters; `lib/cycles/cron-auth.ts`). It opens planned cycles with firm dates whose day has come (`openDuePlannedCycles` in `lib/cycles/open-planned.ts`, the same guarded write and notices as "Apri gli ordini"; audit `auto_open_planned_cycle` by `system:auto-open`). Cycles with "Date indicative" never open by themselves. With `CRON_SECRET` set, Da fare ora asks to open a firm planned cycle only once its day has passed.

**Schedules**: `crons` in `vercel.json` stays daily (`lib/push/schedule.test.ts`), because the Hobby plan refuses the whole deploy otherwise and a new group often starts there. Anything more frequent goes in `schedules`, with `"requestMethod": "GET"` (the default is POST) and the same `CRON_SECRET` header. Never list the same time in both: it would run twice.

**Deploy health**: `.github/workflows/deploy-health.yml` runs on every successful Vercel deployment status (staging, production, demo): it calls `/api/health` with the `x-vercel-protection-bypass` header (secret `VERCEL_AUTOMATION_BYPASS_SECRET`, a "Protection Bypass for Automation" of the porta-moneta project; `VERCEL_AUTOMATION_BYPASS_SECRET_DEMO`, the same for wegrocery-demo, whose deployment URLs answer 302 to the Vercel login without it; the Console is not checked) and fails unless it answers ok, with the database, at the `package.json` version of the deployed commit. Agents read its run to know a deploy is healthy, also behind Deployment Protection.

**Security headers**: `lib/security/headers.ts` lists the headers `next.config.ts` sends on every path (HSTS, nosniff, Referrer-Policy, X-Frame-Options, Permissions-Policy); `lib/security/headers.test.ts` checks them. A feature that needs the camera, the location or an iframe changes that list in the same PR. The Content Security Policy is in `lib/security/csp.ts`: `proxy.ts` sends it on every page with a new nonce (Next.js puts the nonce on its own scripts) as an enforced `Content-Security-Policy` (since 1.52, after the Report-Only week; on preview deploys `frame-src` also allows `https://vercel.live` for the Vercel Toolbar), and browsers report what it blocks to `/api/csp-report`, which logs one line per distinct violation (`csp-report {directive, blocked origin, page path}`) in the runtime logs. Never add an inline `<script>` without the nonce; a new external origin (scripts, fetch, forms, frames) goes into the policy in the same PR.

**Health and errors**: `/api/health` (public, `lib/health.ts` from the FlyLabs Kit module `console`) returns `{ ok, version, db }`, 503 when the database does not answer within 3 seconds. Unexpected errors go through `reportError` (`lib/observability.ts`): always the server log, Sentry too when `SENTRY_DSN` is set, or `NEXT_PUBLIC_SENTRY_DSN` as Vercel's Sentry integration sets it (server only, errors only; data collection is off, console breadcrumbs are dropped and `beforeSend` cuts the query parameters a driver error quotes; initialized in `instrumentation.ts`, which hands the client to `reportError` through `globalThis`, since each route is a separate server bundle with its own copy of the module). Use it instead of a bare `console.error` for errors someone should look at.

**Deploy**: push to `main` → Vercel auto-deploys production. Development PRs target `staging` and are tested on its Preview deployment before `staging` → `main`; other branches are not deployed (`git.deploymentEnabled` in `vercel.json`: only `main` and `staging`, since every kept deployment counts toward the plan's Function Storage; PRs are checked in CI and locally).

**Vercel Root Directory**: repo root (empty / not set)

## Dev toolchain

- **TypeScript 7 runs `tsc`; TypeScript 6 serves the compiler API.** TS 7 ships
  without a JavaScript API, and typescript-eslint (peer `typescript <6.1`)
  needs one. `package.json` therefore has `"typescript": "npm:@typescript/typescript6"`
  (what `require("typescript")` resolves to: ESLint) next to
  `"@typescript/native": "npm:typescript@^7"` (provides the `tsc` binary: CI,
  `npx tsc --noEmit`, and `next build`, which uses the project-local `tsc` CLI).
  This is the side-by-side setup of the TS 7 announcement. Collapse it into a
  plain `typescript@^7` once typescript-eslint supports TS 7 (planned with the 7.1 API).
- **ESLint stays on 9** (`eslint-config-next` 16.3 and its canary bundle
  `eslint-plugin-react` / `-import` / `-jsx-a11y`, none of which support ESLint 10;
  `react/display-name` crashes). Tracked in #111.
- **`@types/node` 24** matches the Node major in CI, `SETUP.md` and Vercel's default.

## Dependencies and security advisories

Dependabot security updates are on, and `.github/dependabot.yml` schedules a
weekly grouped run. Advisories therefore arrive as pull requests with CI
attached, so nobody has to act on an email. A scheduled agent reviews them on
Friday mornings: it may squash-merge a green routine bump into `staging`, and
never merges or pushes to `main`, because that deploys straight to production.

When handling an advisory:

- **Judge reachability before severity.** Most advisories list preconditions in
  their "Am I affected?" section. Check them against the source. In July 2026
  four *critical* Auth.js advisories were all inert here: no magic-link
  provider, `getToken()` never called, one OAuth provider with no account
  linking, and every access check reads `session.user.email` rather than the
  truthiness of the auth object — so the fail-open bug denies instead. Say so
  in the changelog; "critical but not reachable" is the useful information.
- **Verify an override before adding one.** Forcing a transitive major can
  break its consumer: `brace-expansion` 5.x exports an object from its
  CommonJS entry while `minimatch` does `const expand = require(...)` and calls
  it as a function. `sharp` was a safe override while Next.js declared
  `^0.34.x`; Next.js 16.3 declares `^0.35.4` itself, so the override is gone
  (re-add it if a future release lags behind a `libvips` fix).
- **Confirm the fix landed** by comparing each alert's `first_patched_version`
  against the resolved tree, not by trusting the bump.
- **`better-auth` is pinned to an exact version on purpose** and sits in Dependabot's `ignore` list: sign-in upgrades are a deliberate decision, tested with `lib/auth/config.integration.test.ts`.
- If an alert is genuinely unreachable and has no safe fix, dismiss it with
  `not_used` and open a tracking issue naming the condition to revisit it.

## Environments: production, staging, demo

This repo deploys to **two** Vercel projects, differing only by environment
variables, plus a staging deployment of the `staging` branch:

- **Production** — `gas.portamoneta.org`, real members, no `DEMO_MODE`,
  built from `main`.
- **Staging** — Preview deployment of the `staging` branch on the
  `porta-moneta` project, reached through its stable branch URL
  (`porta-moneta-git-staging-<scope>.vercel.app`). Env vars scoped to
  Preview + Git branch `staging`: `DATABASE_URL` → the Neon branch `staging`, like
  every Preview (a copy of production; called `dev` until 2026-11-06, same id
  `br-blue-morning-alztuzoj`; migrations for staging go there),
  `EMAIL_REDIRECT_TO` (set only on the `staging` branch: other previews share
  the `staging` Neon branch but have none, so they refuse to send email),
  `APP_BASE_URL`, `WALLYFOR_*`, `STRIPE_SECRET_KEY` + `STRIPE_WEBHOOK_SECRET`
  (sandbox keys only). The Google OAuth client needs the staging
  branch URL's `/api/auth/callback/google` as an extra redirect URI.
- **Public demo** — `wegrocery-demo.vercel.app`, fake data, `DEMO_MODE=true`,
  reseeded nightly, built from `main`.

**Git flow**: development PRs target `staging`; `staging` → `main` only after
the change was tested on staging, following the promotion checklist (manual
backup, production migrations, merge commit, smoke test) in the doc below.
Migrations are applied to staging first, then production, then demo.

**Email outside production**: `lib/email/resend.ts` never mails real
addresses unless `VERCEL_ENV=production`. Elsewhere (staging, previews, local
dev) every message is redirected to `EMAIL_REDIRECT_TO` (cc dropped, subject
tagged `[STAGING -> <recipient>]`) or refused when that variable is unset;
batch sends (broadcasts) are also capped to a few samples there. Never set
`EMAIL_REDIRECT_TO` on Production.

Demo behaviour lives behind the `DEMO_MODE` flag (the `demo-login` provider in
`auth.ts`, the banner in `components/demo/demo-banner.tsx`, the email short-circuit in
`lib/email/resend.ts`) — it is **not** a separate branch. A merge to `main`
rebuilds both deployments. Schema changes must be applied to **every**
database (staging, production, demo), and demo-only changes go in a separate
changelog section.

The demo speaks one language per deployment (the `locale` of its brand JSON,
read at build time). Its data follows `DEMO_LOCALE` (`en` or `it`, repository
variable for the nightly reset); a second demo in Italian is another Vercel
project with its own Neon database, reset through the secret
`DEMO_IT_DATABASE_URL`, and the language switch in
the banner (`lib/demo/language.ts`) goes from one to the other through
`DEMO_OTHER_LANGUAGE_URL`, so visitors see one demo in two languages. The data is in `scripts/demo-data.ts`; the guided
tour (`lib/demo/tour.ts`) links two cycles by their fixed ids. "See it with
your name" is a cookie of the visitor, read only under `DEMO_MODE`.

```bash
npm run db:seed:demo   # reseed the demo DB (reads .env.demo.local)
```

See [`docs/operating-two-environments.md`](../operating-two-environments.md)
for the full model: env matrix, staging setup, migration steps, promotion
checklist, changelog split, and link privacy (gas.portamoneta.org and the
staging URL are private; only the demo URL is for public use).

## Database environments & access (since 2026-07-10)

- **Local dev runs on the Neon branch `staging`** (project `wegrocery-porta-moneta`,
  a copy-on-write child of `production`): `.env.local`'s `DATABASE_URL` points
  there. The prod connection string lives ONLY in `.env.prod.local`, reserved
  for migrations the user explicitly confirmed. Never point local dev at prod.
- **Agent access**: Neon MCP (registered in `.mcp.json`, OAuth on first use)
  or `neonctl` (machine-wide OAuth token). Agents operate autonomously on
  non-prod branches; anything touching `production` needs Federico's explicit
  per-operation confirmation.
- **Refresh staging data on demand** (resets the branch to current prod, destroys
  any test data on `staging`):
  `npx -y neonctl branches reset staging --parent --project-id small-breeze-14972344 --org-id org-gentle-violet-55538692`
- **Vercel Preview deployments use the `staging` Neon branch** (since 2026-07-11:
  `DATABASE_URL` has two entries on the porta-moneta project: Preview → staging
  branch, Production → prod). PR previews share that branch with local dev;
  both are throwaway (reset on demand). The `staging` Git branch deployment uses
  it too (the B2.1 Stripe check on staging wrote to it), so apply a
  migration to the `staging` Neon branch before merging to `staging`. A per-PR Neon branch
  integration would be a further upgrade, not required.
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
- **Integration tests against a real DB by hand** (CI does it on its own project, see above): create
  a throwaway Neon branch, point the test run at it, delete it after —
  `npx -y neonctl branches create --name test-x --parent production --project-id small-breeze-14972344 --org-id org-gentle-violet-55538692`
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
