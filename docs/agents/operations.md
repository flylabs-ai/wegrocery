# Operations: environments, CI, crons, releases

Part of [AGENTS.md](../../AGENTS.md). Read it before a release, a workflow or an environment variable. Databases, migrations and backups are in [database.md](database.md), packages in [dependencies.md](dependencies.md).

## Tests, configuration and workflows

**Integration tests** (`*.integration.test.ts`, `vitest.int.config.ts`): the real queries against Postgres, for what unit tests cannot show (guarded writes, concurrent events, migrations). They run only with `INT_TEST_DATABASE_URL` set, or with `INT_TEST_USE_DATABASE_URL=1` when the `DATABASE_URL` in the environment is already a test database (e.g. `INT_TEST_USE_DATABASE_URL=1 node --env-file=.env.demo.local node_modules/vitest/vitest.mjs run -c vitest.int.config.ts`); otherwise they are skipped. Never point them at production. Each test builds its rows with `makeScope()` (`test/int/fixtures.ts`): one fake member per run, ids prefixed `int_`, removed in `afterAll`. The setup drops `RESEND_API_KEY` and `STRIPE_SECRET_KEY` from the environment, so a test can neither send an email nor call Stripe. In CI the `integration` job creates a throwaway Neon branch, applies the pending migrations and runs the suite in three parts, split by the time each file takes (`test/int/sharding.ts`, times in `test/int/durations.json`); it needs the `NEON_API_KEY` secret and the `NEON_PROJECT_ID` variable and is skipped without them (forks). `NEON_PROJECT_ID` must be a project with fake data only (the demo), never production: the repository is public, so the job masks the branch's connection string before any step can print it. Once the project has a restricted role (`app_rw`) next to the owner, `neonctl connection-string` needs the owner named: the workflows pass `--role-name "${NEON_OWNER_ROLE:-neondb_owner}"` (set the `NEON_OWNER_ROLE` variable if the project's owner has another name).

**Draft PRs**: CI runs no tests on a draft (`ci.yml`). `ci-required` stays red there on purpose, so a draft never looks tested; marking the PR ready for review starts the full run.

**Configuration status**: `configStatus` (`lib/config-status.ts`, pure) lists what a deploy has set up, by variable name and state, never a value: the card in admin → Impostazioni and `npm run doctor` show it. A new migration goes in `lib/migrations.ts` too (a test compares it with `drizzle/`); a new environment variable gets an item there, a line in `.env.example` and a row in `docs/upgrading.md`. `MIGRATE_ON_BUILD=true` makes `npm run build` apply pending migrations first, on production builds (and builds outside Vercel) only. **New installations**: `docs/self-hosting.md` (Deploy to Vercel button, keep it in sync with the variables a deploy needs); `BOOTSTRAP_ADMIN_EMAIL` makes its address the first admin while no active admin exists (`lib/auth/admission.ts`). CI applies every migration to an empty database and runs `test/int/fresh-install.integration.test.ts` there: a migration must work from `0000` too.

**Runtime identity** (migration 0034, table `group_identity`, one row `id = 1`): name, short name, contacts, URLs, colours and logo can be changed by an admin (admin → Impostazioni, or the first-run wizard at `/admin/avvio`). Server code reads `await getBrand()` (`lib/brand/get-brand.ts`: `NEXT_PUBLIC_BRAND_JSON` merged with the DB overrides, rules in `lib/brand/identity.ts`), never the static `brand` import, for anything a group can change; locale, currency and time zone stay build-time (`brand` is fine for those, and in client components). The logo is stored base64 (PNG/JPEG/WebP checked by magic bytes, 512 KB max, no SVG) and served by `app/brand/[file]`; PWA icons and the manifest follow it. Installs that already had members got a completed row, so the wizard shows only on new installs.

**Instance stats** (`/api/instance-stats`, `lib/instance-stats/`, FlyLabs Kit module `console`): with `INSTANCE_STATS_SECRET` (32+ chars) set, a GET signed with HMAC-SHA256 of `<ts>.GET./api/instance-stats` (5-minute window) returns anonymous counts (members, cycles, orders in 30 days, DB size, config states, pending migrations, version); anything else is a 404. Signed with `x-flylabs-timestamp` / `x-flylabs-signature` it answers the kit's envelope (`app: "wegrocery"`, `counts` by name, among them today's and 7-day totals of the installed-app launches and push events (`pwaLaunchStandalone7d`, `pushDeviceOn7d` ...) and the 30-day totals of the invites (`inviteInstallShown30d` ...), plus `lastClosedAt`, `paymentMode`, `setupCompleted`; `lib/instance-stats/envelope.ts`); signed with the older `x-wegrocery-*` pair, the shape consoles read before the kit. No amounts and no personal data, ever. The FlyLabs Console (separate repository) is the caller: it reads both shapes, and the pair it signs with is chosen per instance.

**Nightly UI check**: `.github/workflows/ui-check.yml` runs `scripts/ui-check.mjs` after the demo reset: the main member and admin pages at 390, 820 and 1280 px against the demo (`vars.UI_CHECK_URL`, else the public demo on the upstream repository; a `DEMO_MODE` deploy only, it signs in through the demo buttons). It fails on axe problems of serious or critical impact (axe runs on the whole page height, so the sticky bottom bar does not count the row behind it as an obscured target), horizontal scrolling, touch targets under 44 px (phone and tablet) and four keyboard paths (order stepper, focus back after a sheet, visible focus outline, Esc on the cycle-close review), and the `notify` job opens (or comments on) one issue. Labels are matched in English and Italian. Locally: install `playwright` and `@axe-core/playwright` next to a copy of the script and run it with `UI_CHECK_URL=http://localhost:3000` (`CHROMIUM_PATH` for a preinstalled browser).

**Releases**: open the `staging` → `main` PR with `?template=release.md` (`.github/PULL_REQUEST_TEMPLATE/release.md`): upgrade notes, migration before the merge, smoke test on `/api/health`, rollback. The merge to `main` tags `vX.Y.Z` and publishes the GitHub release by itself (`.github/workflows/release.yml`, notes from that version's `CHANGELOG.md` entry, upstream repository only). An installation whose Git deploys Vercel blocks sets the `VERCEL_DEPLOY_HOOK` repository secret: `.github/workflows/deploy-hook.yml` then calls the hook on every push to `main`. To redeploy production without a code change (a new variable, a rotated key), run `.github/workflows/deploy-production.yml` from the Actions tab: it calls the `VERCEL_PRODUCTION_DEPLOY_HOOK` hook once, never on push, and fails when the secret is missing.

**Groups installed from the FlyLabs Console**: they do not follow `main`. Their Vercel project builds only the commit in its `DEPLOY_COMMIT` variable (an Ignored Build Step), which the Console sets to the commit of a published release. After a release:

1. The demos and the maintainer's own production installation follow `main` and take the new version at the merge. Production is the first real group to run it: check their `/api/health`, and the first nightly invariants on production when the release touches money.
2. In the Console, "Aggiorna flotta" installs the release on the chosen groups, one at a time, with a Neon backup branch when it carries migrations. It stops at the first error.
3. Groups are updated once a month, on a Tuesday or Wednesday, never on a day when one of their cycles closes or is delivered. A security or money fix goes out at once, still one group at a time.
4. If something is wrong, "Torna indietro" on the group's page puts the previous version back online in seconds. The database stays migrated, so migrations must keep working with the previous version (additive only).

**Reminder to the maintainer**: whoever makes the release (person or agent) ends it with a short message to the maintainer that lists the groups still to update. For each one: the version it runs (`/api/health`) and the one it goes to, whether the update carries a migration, whether it is `urgent`, and whether it crosses a `manual` version. Then the steps: open the Console, "Aggiorna flotta", choose the groups, check that none has a cycle closing or being delivered that day, start, and look at the result. The groups are the Vercel projects of the team with a `DEPLOY_COMMIT` variable, or the list on the Console home page. With no group to update, say so in one line. Never write group names in this repository: it is public.

`docs/fleet-releases.json`, read by the Console from `main`, lists the versions it must never install or cross by itself (`manual`) and the fixes a group must not miss (`urgent`). In the release PR, add the version to `manual` when `docs/upgrading.md` asks for steps by hand, or to `urgent` for a security or money fix. Without a valid file the Console updates nobody.

**Planned cycles opening by themselves**: a planned opening is a day (the form asks for a date; `readPlannedOpening` stores 00:00 in the group's time zone). `vercel.json` runs a Vercel Cron once a day at 05:00 UTC on `/api/cron/open-cycles` (closed, 404, without a `CRON_SECRET` of 32+ characters; `lib/cycles/cron-auth.ts`). It opens planned cycles with firm dates whose day has come (`openDuePlannedCycles` in `lib/cycles/open-planned.ts`, the same guarded write and notices as "Apri gli ordini"; audit `auto_open_planned_cycle` by `system:auto-open`). Cycles with "Date indicative" never open by themselves. With `CRON_SECRET` set, Da fare ora asks to open a firm planned cycle only once its day has passed.

**Card cycles completing by themselves**: the same daily run then calls `completeReadyCycles` (`lib/cycles/auto-complete.ts`, audit `cycle_auto_completed` by `system:auto-complete`). Conditions, all of them: closed card cycle, settlement status `settled`, no refund `requested` or `pending`, a pickup marked for every member with an order, 7 days since the last pickup (planned or marked), never reopened for corrections. Completion writes no ledger row and sends no notice. It must rest on recorded pickups, never on age alone; wallet cycles are only suggested, because weighings stay open until the completion.

**Schedules**: `crons` in `vercel.json` stays daily (`lib/push/schedule.test.ts`), because the Hobby plan refuses the whole deploy otherwise and a new group often starts there. Anything more frequent goes in `schedules`, with `"requestMethod": "GET"` (the default is POST) and the same `CRON_SECRET` header. Never list the same time in both: it would run twice.

**Deploy health**: `.github/workflows/deploy-health.yml` runs on every successful Vercel deployment status (staging, production, demo): it calls `/api/health` with the `x-vercel-protection-bypass` header (secret `VERCEL_AUTOMATION_BYPASS_SECRET`, a "Protection Bypass for Automation" of the porta-moneta project; `VERCEL_AUTOMATION_BYPASS_SECRET_DEMO`, the same for wegrocery-demo, whose deployment URLs answer 302 to the Vercel login without it; `VERCEL_AUTOMATION_BYPASS_SECRET_WEGROCERY`, the same for the `wegrocery` project; the Console is not checked) and fails unless it answers ok, with the database, at the `package.json` version of the deployed commit. Agents read its run to know a deploy is healthy, also behind Deployment Protection.

**Security headers**: `lib/security/headers.ts` lists the headers `next.config.ts` sends on every path (HSTS, nosniff, Referrer-Policy, X-Frame-Options, Permissions-Policy); `lib/security/headers.test.ts` checks them. A feature that needs the camera, the location or an iframe changes that list in the same PR. The Content Security Policy is in `lib/security/csp.ts`: `proxy.ts` sends it on every page with a new nonce (Next.js puts the nonce on its own scripts) as an enforced `Content-Security-Policy` (since 1.52, after the Report-Only week; on preview deploys `frame-src` also allows `https://vercel.live` for the Vercel Toolbar), and browsers report what it blocks to `/api/csp-report`, which logs one line per distinct violation (`csp-report {directive, blocked origin, page path}`) in the runtime logs. Never add an inline `<script>` without the nonce; a new external origin (scripts, fetch, forms, frames) goes into the policy in the same PR.

**Health and errors**: `/api/health` (public, `lib/health.ts` from the FlyLabs Kit module `console`) returns `{ ok, version, db }`, 503 when the database does not answer within 3 seconds. Unexpected errors go through `reportError` (`lib/observability.ts`): always the server log, Sentry too when `SENTRY_DSN` is set, or `NEXT_PUBLIC_SENTRY_DSN` as Vercel's Sentry integration sets it (server only, errors only; data collection is off, console breadcrumbs are dropped and `beforeSend` cuts the query parameters a driver error quotes; initialized in `instrumentation.ts`, which hands the client to `reportError` through `globalThis`, since each route is a separate server bundle with its own copy of the module). Use it instead of a bare `console.error` for errors someone should look at.

**Deploy**: push to `main` → Vercel auto-deploys production and the demos (not the groups installed from the Console, see Releases). Development PRs target `staging` and are tested on its Preview deployment before `staging` → `main`; other branches are not deployed (`git.deploymentEnabled` in `vercel.json`: only `main` and `staging`, since every kept deployment counts toward the plan's Function Storage; PRs are checked in CI and locally).

**Vercel Root Directory**: repo root (empty / not set)

## Environments: production, staging, demo

This repo deploys to several Vercel projects, differing only by environment
variables, plus a staging deployment of the `staging` branch:

- **Production** — `gas.portamoneta.org` (project `porta-moneta`), real
  members, no `DEMO_MODE`, built from `main`.
- **WeGrocery** — `wegrocery.flylabs.ai` (project `wegrocery`), the product's
  own installation with invented data, built from `main`; it applies its
  migrations on build.
- **Staging** — `wegrocery-staging.flylabs.ai`, the Preview deployment of the
  `staging` branch on the `wegrocery` project, with its own Neon branch
  (`staging` of project `wegrocery`), sandbox Stripe keys only and
  `EMAIL_REDIRECT_TO`. The previous one, `gas-staging.portamoneta.org` on
  `porta-moneta`, stays on until the new one has passed its checks: until then
  a staging migration goes to both databases.
- **Public demo** — `wegrocery-demo.flylabs.ai`, fake data, `DEMO_MODE=true`,
  reseeded nightly, built from `main`. Italian twin: `wegrocery-demo-it.flylabs.ai`.
  Their old `vercel.app` addresses still work because `APP_BASE_URL` keeps them:
  sign-in accepts `APP_BASE_URL` and the project's production domain only.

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
rebuilds all of them. Schema changes must be applied to **every**
database (staging, production, demo), and demo-only changes go in a separate
changelog section.

The demo speaks one language per deployment (the `locale` of its brand JSON,
read at build time). Its data follows `DEMO_LOCALE` (`en` or `it`, repository
variable for the nightly reset); a second demo in Italian is another Vercel
project with its own Neon database, reset through the secret
`DEMO_IT_DATABASE_URL`, and the language switch in
the banner (`lib/demo/language.ts`) goes from one to the other through
`DEMO_OTHER_LANGUAGE_URL`, so visitors see one demo in two languages. The data is in `lib/demo/data.ts`; the guided
tour (`lib/demo/tour.ts`) links two cycles by their fixed ids. Visitors share the
database, so each step first asks `lib/demo/restore.ts` for its page: when someone
has closed the open cycle it writes another one, numbered (`cyc_demo_open_2`), and
never reopens or uncharges the closed one. A link to the demo previews with
`public/demo/share-*.png` (`lib/demo/share.ts`). "See it with
your name" is a cookie of the visitor, read only under `DEMO_MODE`.

```bash
npm run db:seed:demo   # reseed the demo DB (reads .env.demo.local)
```

See [`docs/operating-two-environments.md`](../operating-two-environments.md)
for the full model: env matrix, staging setup, migration steps, promotion
checklist, changelog split, and link privacy (gas.portamoneta.org is
private; only the demo URL is for public use).
