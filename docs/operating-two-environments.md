# Operating the environments: production, staging, demo

WeGrocery runs as **Vercel deployments from this single repository**. They
share 100% of the code and differ only in environment variables (and, for
staging, in the Git branch they build from).

| | Production | WeGrocery | Staging | Demo |
|---|---|---|---|---|
| URL | `gas.portamoneta.org` | `wegrocery.flylabs.ai` | `wegrocery-staging.flylabs.ai` | `wegrocery-demo.flylabs.ai` |
| Vercel project | `porta-moneta` (client: Porta Moneta) | `wegrocery` | `wegrocery`, Preview deployment | `wegrocery-demo` |
| Git branch | `main` | `main` | `staging` | `main` |
| Database | its own Neon project (real members) | Neon project `wegrocery`, branch `production` (invented data) | Neon project `wegrocery`, branch `staging` (invented data) | separate demo Neon (fake data) |
| `DEMO_MODE` | unset | unset | unset | `true` |
| Auth | Google OAuth + email link, member whitelist | email link, member whitelist | same as WeGrocery | one-click Socio/Admin demo login |
| Outbound email | Resend | Resend | redirected to `EMAIL_REDIRECT_TO` | disabled |
| Migrations | by hand at promotion | on build (`MIGRATE_ON_BUILD`) | by hand, before the merge to `staging` | by hand at promotion |
| Data | real, persistent | invented, persistent | invented | reseeded nightly |

"WeGrocery" is the product's own installation, separate from Porta Moneta
since 2026-12-30: no database, key or address is shared between the two.

**Changeover.** The previous staging (`gas-staging.portamoneta.org`, the
Preview deployment of `porta-moneta` on the Neon branch `staging` of
`wegrocery-porta-moneta`) still builds on every push to `staging` until the new
one has passed all its checks. While both run, a migration for staging goes to
**both** `staging` branches.

## Names

One rule since 2026-11-06: an installation has one name, used the same way in
Vercel, Neon and GitHub (`wegrocery-<installation>`; Porta Moneta's Vercel
project keeps its historical name `porta-moneta`). IDs never changed, so env
vars and secrets did not either.

| Installation | Vercel project | Neon organisation / project (id) | Neon branches | Repository |
|---|---|---|---|---|
| Porta Moneta | `porta-moneta` | WeGrocery / `wegrocery-porta-moneta` (`small-breeze-14972344`) | `production`, `staging`, `backup-YYYY-MM-DD-<reason>` | `wegrocery` (`main`, `staging`) |
| WeGrocery | `wegrocery` | FlyLabs.ai / `wegrocery` (`winter-union-96408543`) | `production`, `staging` | `wegrocery` (`main`, `staging`) |
| Demo | `wegrocery-demo` | FlyLabs.ai / `wegrocery-demo` (`flat-river-33694745`) | `production` | `wegrocery` (`main`) |
| Demo in Italian | `wegrocery-demo-it` | FlyLabs.ai / `wegrocery-demo-it` (`round-heart-59674933`) | `production` | `wegrocery` (`main`) |
| CI | none | FlyLabs.ai / `wegrocery-ci` (`fancy-violet-07607612`) | throwaway `ci-*` | `wegrocery` (`ci.yml`) |
| Example brand | `wegrocery-example-brand` | Vercel: WeGrocery / `wegrocery-example-brand` (`cold-sound-43697431`) | `main` (managed by Vercel) | `wegrocery-example-brand`, a copy updated from upstream |
| Restore test | none | WeGrocery / `wegrocery-restore-test` (`late-frost-62618439`) | throwaway `restore-*` | `wegrocery` (`restore-test.yml`) |

Git keeps two long-lived branches, `main` (production) and `staging`; every
other branch is deleted when its PR closes ("Automatically delete head
branches" is on). Name a manual backup branch of production
`backup-YYYY-MM-DD-<reason>` and delete it once a newer backup exists.
`wegrocery-example-brand` is a separate repository on purpose: it is installed
the way another group would install WeGrocery (the Deploy button, the Neon
integration, `MIGRATE_ON_BUILD`, updates merged from upstream), so it tests
that path before a real group meets it.

## One codebase, env-driven differences

Demo behaviour is **not** a branch or a fork. It lives behind the `DEMO_MODE`
flag:

- `auth.ts` registers the `demo-login` Credentials provider only when `DEMO_MODE=true`.
- `components/demo/demo-banner.tsx` renders the banner only when the flag is on.
- `lib/email/resend.ts` short-circuits `sendMail` in demo so no mail is sent.

With the flag unset (production) none of that code path is reachable.

All these Vercel projects are connected to this repo with **Production Branch `main`**
and **Root Directory at repo root** (empty / not set). A merge to `main` rebuilds
every one of them automatically, each with its own env. Features stay in sync by
construction: it is the same commit.

**When adding a feature, ask how it behaves under `DEMO_MODE` and outside
production.** If it introduces an external side-effect (email, payments,
third-party calls), add a demo guard like the one in `sendMail`, and make sure
staging cannot reach real people or real money.

## Staging

Staging is where a change is tested end to end, on invented data, before
it reaches `main` (and therefore production and the demo).

### Git flow

- Development PRs target **`staging`**, not `main`.
- `staging` → `main` only after the change has been tested on staging, through
  a PR and the promotion checklist below. Merge it with **"Create a merge
  commit"**, not squash, so the two branches do not diverge.
- Dependabot opens its PRs against the default branch (`main`). Routine
  bumps can keep going there; anything risky goes through `staging` first.

### Vercel: Preview deployment of the `staging` branch

Staging is **not** a separate Vercel project: it is the Preview deployment that
`wegrocery` builds for every push to `staging`. The project's Domains settings
attach `wegrocery-staging.flylabs.ai` to the `staging` branch; the same project
serves `wegrocery.flylabs.ai` from `main`. The two custom domains are open;
every other deployment address sits behind Vercel's Deployment Protection: log
in to Vercel first, or send a Protection Bypass for Automation key.

Environment variables on `wegrocery` → Settings → Environment Variables,
environment **Preview** (only the `staging` branch builds previews):

| Variable | Staging value |
|---|---|
| `DATABASE_URL` | `app_rw` connection string of the Neon branch `staging` |
| `AUTH_SECRET` | its own random value, different from production |
| `RESEND_API_KEY`, `MAIL_FROM` | a send-only key and a sender on `flylabs.ai` |
| `EMAIL_REDIRECT_TO` | the tester's inbox (every email goes there, cc dropped, subject tagged `[STAGING -> <recipient>]`; broadcasts to all members are capped to 3 samples) |
| `APP_BASE_URL` | `https://wegrocery-staging.flylabs.ai`, so email links do not point at production |
| `PREVIEW_LOGIN_SECRET`, `PREVIEW_LOGIN_EMAILS` | the automated staging check's sign-in (next section). Preview only, never Production |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Stripe **sandbox** keys only (the app refuses live keys outside production). The webhook endpoint is `https://wegrocery-staging.flylabs.ai/api/stripe/webhook` |

`EMAIL_REDIRECT_TO` must **never** be set on Production. Outside
`VERCEL_ENV=production` (staging, local dev) the app refuses to send any email
unless it is set.

### Automated staging check

An agent checks staging on its own after a merge: `scripts/staging-check.mjs`
waits for `/api/health` to show the new version, signs in through
`POST /api/auth/preview/sign-in` (header `x-preview-login-secret`) as the two
test members of `PREVIEW_LOGIN_EMAILS`, and opens the main pages on an iPhone,
an Android phone, an iPad and a desktop with screenshots and axe. It only
reads. The route exists only when `VERCEL_ENV=preview` and both variables are
set (`lib/auth/preview-login.ts`), accepts only `@example.com` addresses of
members that already exist and are active, and gives a two-hour session.

The two test members live in the Neon branch `staging`. If they are missing,
add them again with the SQL below (Neon console or MCP):

```sql
INSERT INTO members (member_id, full_name, email, role, active, created_at, updated_at) VALUES
  ('mem_preview_user', 'Prova Claude (socio)', '<member address>', 'utenti', true, now(), now()),
  ('mem_preview_admin', 'Prova Claude (admin)', '<admin address>', 'admin', true, now(), now())
ON CONFLICT (member_id) DO NOTHING;
```

The agent needs `PREVIEW_LOGIN_SECRET` in its environment and
`wegrocery-staging.flylabs.ai` among its allowed domains. The custom domain
needs no Deployment Protection key; `VERCEL_STAGING_BYPASS` is only for a
`vercel.app` address.

### Google OAuth

Google sign-in is off on `wegrocery`, staging included. To test it, create an
OAuth client for this project (never Porta Moneta's) with this *Authorized
redirect URI*:

```
https://wegrocery-staging.flylabs.ai/api/auth/callback/google
```

Only a stable URL works (the custom domain or the branch URL): per-commit URLs
change on every push and cannot be whitelisted.

### Database: the Neon branch `staging`

Staging runs on the Neon branch `staging` (`br-small-mode-bh5u5uxa`) of project
`wegrocery` (`winter-union-96408543`). Its data is invented and was seeded for
it: nothing comes from a real group, and nothing real may be copied into it.

To start again from clean data, reset the branch from its parent, the
`production` branch of the same project, also invented. This **destroys**
everything written on staging, so it needs the maintainer's ok; afterwards add
the two test members again and re-apply the migrations not yet on `production`.

### Test cycles kept ready on staging

Every night (job `staging-fixtures` of `.github/workflows/demo-reset.yml`,
02:00 UTC, also runnable by hand) `scripts/staging-fixtures.ts` makes sure
staging has five test cycles, ids `cyc_test_<kind>_<timestamp>`:

| Kind | Payment | What it is for |
|---|---|---|
| `wallet_open` | wallet | open, closes in about a week |
| `card_long` | card, 2% fee | open, closes more than 5 business days ahead: SEPA Direct Debit offered |
| `card_short` | card, 2% fee | open, closes in 1-4 business days: SEPA left out |
| `wallet_planned`, `card_planned` | wallet, card | planned, opens in about a week (the app's cron opens it) |

A cycle that no longer fits its kind gets a replacement. The old one is
deleted at once when nobody touched it, after its close when it holds orders
or drafts but no money, and never when it holds a payment, a refund or a
ledger row (the job warns about it: close it by hand). Products come from
the suppliers' catalogue. The script writes straight to the database (no
notices) and refuses a database without the preview admin account or with
more than a few non-`@example.com` members, so it cannot run on production
or the demo. It needs the repository secret `STAGING_DATABASE_URL` (the
`app_rw` connection string of the Neon branch `staging`); without it the job
is skipped.

## Database migrations

Migrations are hand-written `drizzle/NNNN_*.sql` files (additive, idempotent,
pre-flight query in the header) applied with `scripts/db-migrate.mjs`, which
records applied files in `_migrations`. Order: **staging first, then
production**, then demo.

```bash
# 1. staging = the Neon branch "staging" of project `wegrocery`, with the
#    owner's connection string (`app_rw` cannot change the schema)
DATABASE_URL="…staging…" node scripts/db-migrate.mjs --dir drizzle --status
DATABASE_URL="…staging…" node scripts/db-migrate.mjs --dir drizzle

# 2. production — only at promotion time, with explicit confirmation,
#    after running the pre-flight query from the file header
#    (with PRODUCTION_DB_HOST set to the production host, the script refuses
#    it unless --allow-prod is passed: set it in your local env files)
DATABASE_URL="…production…" node scripts/db-migrate.mjs --dir drizzle --allow-prod

# 3. demo (reads .env.demo.local)
node --env-file=.env.demo.local scripts/db-migrate.mjs --dir drizzle
```

Each file runs in one transaction with a 5 s lock timeout, together with its
`_migrations` record: a failure leaves the database as it was. A statement
that cannot run in a transaction (`CREATE INDEX CONCURRENTLY`, `VACUUM`) is
refused before anything is applied: use a plain `CREATE INDEX`. A new migration
starts with a header saying what it does, the exact command (`Apply:`) and how
to undo it (`Rollback:`), and comes with `NNNN_name_down.sql`, the rollback as
SQL. The runner never applies a `_down.sql`; run it by hand, on `staging` first,
and delete the `_migrations` row of the file it undoes. A new migration also
gets a test (`test/int/migration-NNNN.integration.test.ts`) or a case in an existing one.

If you add a table or a non-null column, update `scripts/seed-demo.ts`
too, otherwise the nightly reset (`.github/workflows/demo-reset.yml`) will fail.

## Promotion checklist: staging → main

1. **Staging is green**: CI passes on the `staging` head, and the change was
   tested by hand on the staging URL (flows touched by the change, plus a
   login and the home balance).
2. **Manual backup**: Actions → "Daily Neon Backup" → *Run workflow*, and check
   the new `gas-backup-YYYY-MM-DD.sql.gz.age` on Drive. For a risky migration also
   create a Neon branch from `production` (e.g. `pre-release-YYYYMMDD`) as an
   instant restore point.
3. **Migrations on production**: `--status` shows the expected pending files;
   run each file's pre-flight query (must return 0 rows), then apply. Then demo.
4. **Changelog**: release cut in both `CHANGELOG.md` and `CHANGELOG.it.md`.
5. **Merge** the `staging` → `main` PR (merge commit). Vercel redeploys
   production, WeGrocery (which migrates its own database on build) and the demo.
6. **Smoke test production**: login, home balance, order page, admin panel,
   and the feature just shipped; check the Vercel runtime logs for errors. If
   something is wrong, use Vercel's Instant Rollback to the previous production
   deployment (additive migrations stay compatible with the previous code).

## Changelogs: shared product, separate demo

- **Product changelog** — `CHANGELOG.md` + `CHANGELOG.it.md`. Real app
  features (orders, ledger, analytics). Applies to both environments. This is
  what members and repo visitors read.
- **Demo-only changes** — `DEMO_MODE`, seed, nightly reset, demo login, banner —
  go in the "Demo environment changelog" section below, **not** in the product
  changelog.

Rule of thumb: if a line describes an **app capability**, it belongs in the
product changelog. If it describes the **showcase infrastructure**, it belongs
in the demo changelog.

### Demo environment changelog

- **2026-06-10** — Initial demo mode: `DEMO_MODE` flag, one-click Socio/Admin
  login, persistent banner, outbound email disabled, idempotent seed
  (`npm run db:seed:demo`), nightly reset workflow, separate Neon database and
  Vercel project.

## Public vs private links

- **`gas.portamoneta.org` is private.** Login is whitelisted and the data is
  real. Share it only with cooperative members. Never use it for screenshots,
  demos, or public links.
- **`wegrocery.flylabs.ai` and `wegrocery-staging.flylabs.ai` hold invented
  data**, but they are working environments: do not publish their links.
- **`wegrocery-demo.flylabs.ai` is the public showcase.** Use it in the
  README, in any demo, and for all screenshots/GIFs (the `docs/demo.gif`
  walkthrough was recorded here).
