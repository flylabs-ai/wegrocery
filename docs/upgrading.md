# Upgrading an installation

| Optional setting | Default | Effect |
| --- | --- | --- |
| `MAIL_DAILY_CAP` | 100 | Daily budget per database, reset at midnight UTC. Reservations include failed attempts. |
| `MAIL_LOGIN_RESERVE` | 10 | Subtract from the budget for ordinary messages. Sign-in links count but bypass the limit. |

Skipped messages are not queued. Allow for other senders sharing the provider account.

What to do when you move your WeGrocery deploy to a newer version. The app
itself tells you what is missing: admin → Impostazioni → *Configuration
status*, or `npm run doctor` from a checkout with your environment.

## Before deploying 1.64.0

Back up each database. To roll back, pause settlement, corrections and cycle completion. Redeploy 1.63.1 and retain both 0060 and 0061, including the triggers. The old code reads the ledger but lacks routing guards and separate payer accounting. Reconcile before resuming. Never drop routing metadata during a code rollback. Existing balances are unchanged. With approval, use `scripts/audit-family-balances.sql` to count nonzero balances on linked or merged rows. Review former members separately using transfer audits. Record any verified repair as two opposite entries. Never rewrite historical charges.

Corrections to closed orders follow the first transfer even after unlinking or a zero-balance join. New orders after leaving are personal. Refunds go to each original paying card. Do not reimburse a card refund again from Treasury.

0061 builds positions from the ledger and reconstructs transfers from accepted invitations, audits and matching transfer pairs. It does not repair hidden balances or infer links for historical payments without a cycle. Investigate missing or conflicting history before proceeding.

### Required release window for 1.64.0

Schedule a quiet window outside order deadlines, pickups, bank processing and scheduled jobs (see vercel.json). Confirm with administrators that they will pause order and delivery corrections, shipping changes, Treasury operations and settlement from preflight through verification. The previous version can still post a correction to a hidden family member. Members can continue placing ordinary orders. Database locks may briefly delay saves. No global maintenance window is required.

Verify a restorable backup and check `--status` for each installation. Apply pending `0060_cycle_completion.sql` and `0061_order_accounts.sql` manually in that order, including on staging, demo and example brands. Skip files already applied. Do not rely on `MIGRATE_ON_BUILD` for this release. Date the changelogs on the actual release day.

Run this read-only check immediately before migration, after deployment and again after any code rollback before settlement resumes.

```sql
SELECT count(*) AS posizioni, coalesce(sum(saldo), 0) AS totale FROM (
  SELECT l.member_id, l.cycle_id, sum(l.amount) AS saldo
  FROM ledger_entries l
  JOIN members m ON m.member_id = l.member_id
  JOIN order_cycles c ON c.cycle_id = l.cycle_id
  WHERE c.payment_mode = 'per_order' AND (m.household_of IS NOT NULL OR m.merged_into IS NOT NULL)
  GROUP BY 1, 2 HAVING sum(l.amount) <> 0
) x;
```

Require zero positions or stop for individual reconciliation, even when the total is zero. A transferred debt can be legitimate. This check misses former members. Never automatically adjust the ledger. Repeat after any repair. Before administrators resume, verify health and migration status, compare net positions per cycle with the ledger excluding routing_only entries, run the invariants and repeat the check above. Do not complete cycles until rollback is ruled out. On rollback retain both migrations and never run a down script.

## The usual steps

1. Back up the database (Neon keeps a few hours of history; take a
   `pg_dump` if you want more).
2. Apply the pending migrations **before** the new code goes live: the code
   names every column of the tables it writes.
   ```bash
   DATABASE_URL="postgres://…" node scripts/db-migrate.mjs --dir drizzle --status
   DATABASE_URL="postgres://…" node scripts/db-migrate.mjs --dir drizzle
   ```
   For releases without a write freeze only, you can instead set `MIGRATE_ON_BUILD=true` on your Vercel project: every production
   build applies them first (preview builds never do), and a failing
   migration stops the deploy.
3. Add any new environment variable and any new Stripe webhook event listed
   below.
4. Deploy, then open `/api/health`: it answers `ok: true` with the version.

Every migration is additive and can run twice without harm. Each file runs in
one transaction with a lock timeout. If your own environment files name the
production database in `PRODUCTION_DB_HOST`, the script asks for `--allow-prod`
before touching it (builds with `MIGRATE_ON_BUILD` pass it themselves).

## Restricted database role (optional, recommended)

A group installed from the FlyLabs Console already has it: the console
creates `app_rw` and sets both variables. These steps are for the other
installations.

By default the app connects as the database owner, so a leaked `DATABASE_URL`
could drop tables. With a restricted role the app can read and write rows
(`SELECT`, `INSERT`, `UPDATE`, `DELETE`) but never change the schema, and the
ledger's append-only trigger cannot be dropped by it.

1. Back up, then create the role with the owner's address (Neon refuses a
   guessable password: use a random one of 24+ characters):
   ```bash
   DATABASE_URL="<owner address>" APP_ROLE_PASSWORD="$(openssl rand -base64 24)" \
     node scripts/create-app-role.mjs        # --role app_rw by default, --allow-prod when asked
   ```
   To avoid handling the password at all, leave `APP_ROLE_PASSWORD` out and add
   `--save-url <file> --save-as <NAME>`: the script generates one, appends
   `NAME="<the role's address>"` to the file (mode 600) and checks, connected
   as the role, that it cannot create objects.
   Keep the password: the script never prints it. Running it again resets the
   password and re-grants tables created since (new tables are covered by
   default privileges for later owner migrations too).
2. On the Vercel project, set `DATABASE_URL` to the same address with the role
   name and its password (user `app_rw`), and add `DATABASE_MIGRATION_URL` with
   the owner's address. `scripts/db-migrate.mjs` uses `DATABASE_MIGRATION_URL`
   when set, so migrations keep working. Redeploy and open `/api/health`.
3. Admin → Impostazioni → *Configuration status* shows "Database access with a
   restricted role" as OK (it asks the database whether the connected role can change the schema, so it does not depend on which variables are set).

`MIGRATE_ON_BUILD` runs inside the Vercel build, so with it the owner's address
must be in the project environment too: for the full benefit run the migrations
from your machine or CI instead and leave the variable off.

Way back: put the owner's address in `DATABASE_URL` again and redeploy; then
revoke the role (`appRoleRevokeStatements` in `scripts/db-role-lib.mjs` lists
the statements; on Neon the owner cannot `DROP OWNED BY`, so privileges are
revoked one by one before `DROP ROLE`). `test/int/app-role.integration.test.ts` checks
the role end to end, and the whole integration suite passes with it.

## Per version

| Version | Migration | Environment | Stripe webhook events |
|---|---|---|---|
| 1.71.0 | none | With `CRON_SECRET` set, card cycles with accounts settled and every pickup marked complete by themselves 7 days after the last pickup. Rollback: redeploy the previous version | none |
| 1.70.2 | none | none. Rollback: redeploy the previous version | none |
| 1.70.1 | none | No new variable. The Deploy to Vercel button now also asks for `CRON_SECRET`: an installation without it can add it (at least 32 characters) to run the scheduled jobs. Rollback: redeploy the previous version | none |
| 1.70.0 (first names for a supplier) | `0065_supplier_short_names.sql` (lets `suppliers.order_sheet` be `names`; no row changes). Apply before deploying, after `0063`. Rollback: redeploy the previous version, then run `0065_supplier_short_names_down.sql`, which moves the suppliers on `names` to `totals` | none | none |
| 1.70.0 (products by weight) | `0064_weighed_products.sql` (adds `expected_weight_kg` to `supplier_products` and `products`, `weighed_kg` to `orders`, all NULL). Apply before deploying: the new code selects them, the running code ignores them. Rollback: redeploy the previous version, then run `0064_weighed_products_down.sql`; costs already written after a weighing stay, only the kg are lost | none | none |
| 1.70.0 (supplier order) | `0063_supplier_order_sheet.sql` (adds `suppliers.order_sheet`, `members` by default, so every existing supplier keeps receiving the sheet by member; suppliers created from now on start on `totals`). Apply before deploying: the new code reads the column, the running code ignores it. Rollback: redeploy the previous version, then run `0063_supplier_order_sheet_down.sql` | none | none |
| 1.69.0 | `0062_draft_cycles.sql` (replaces the function behind the fee-freeze trigger, so a `draft` cycle can change its fee; no row and no column change, `status` has no CHECK). Apply before deploying: harmless for the running code, which never writes `draft`. A planned cycle with no products no longer opens by itself. Rollback: open or delete the drafts in the app, redeploy the previous version, then run `0062_draft_cycles_down.sql`, which cancels any draft left | none | none |
| 1.67.0 (look and demo) | none | No variable needed. A deployment named WeGrocery with no `theme` turns green; one with its own `appName` keeps its colours. `public/logo.png` is now the basket; the tab icon follows the group's logo. Demo only, optional: `DEMO_LOCALE` (repository variable), `DEMO_OTHER_LANGUAGE_URL`, `DEMO_IT_DATABASE_URL` (repository secret). Rollback: redeploy the previous version | none |
| 1.67.0 (schedules) | none | No variable. In `vercel.json` the hourly push retry moved from `crons` to `schedules`, so the Hobby plan accepts the file unchanged: an installation that had removed the hourly entry by hand takes the new file. After the deploy the schedule is listed in the Vercel project. Rollback: redeploy the previous version. Demo only: the nightly reset sets the contact from the optional repository variable `DEMO_CONTACT_EMAIL` | none |
| Unreleased (W3) | `0057_push_subscriptions.sql` adds push subscriptions, consent and delivery tables. After backup, apply with `node scripts/db-migrate.mjs --dir drizzle` before W4 is deployed. For eligible white-label installations, use the FlyLabs Console migration rollout. Rollback: stop delivery jobs, switch to code without push, then run `0057_push_subscriptions_down.sql` and remove its migration ledger entry. This discards push data | none | none |
| Unreleased (W6) | none | Optional Web Push variables: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `PUSH_TRANSPORT`, `PUSH_SEGREGATED_ORIGIN`, `PUSH_PILOT_MEMBER_IDS`. See [Web Push operations](./push.md). | none |
| Unreleased (W2) | none | `PWA_SW_ENABLED` is optional and server-only. `true` registers `/sw.js`; `false` unregisters it; leaving it unset takes no registration action. | none |
| 1.48.0 | `0056_stripe_events.sql` (additive: `stripe_events`, the register of Stripe webhook deliveries from FlyLabs Kit `pagamenti` 1.0). Apply to staging before merging, then production and demo before deployment: without the table the webhook answers 500 and Stripe retries; example-brand installs migrate on build. Rollback: deploy code without the register, then run `0056_stripe_events_down.sql` | none | none |
| 1.47.3 | none. The new runner (`scripts/db-migrate.mjs`, kit `migrazioni` 1.0, now run with `--dir drizzle`) adds a nullable `checksum` column to `_migrations` on its first run and fills it from the local files without running them; example-brand installs do it on build | none | none |
| 1.47.2 | none | none. Pages send `Content-Security-Policy-Report-Only` (nothing blocked); the public `POST /api/csp-report` logs what the policy would block. A new outside origin (script, frame, form target, fetch) must be added to `lib/security/csp.ts` before the policy is enforced | none |
| 1.47.1 | none | No app variable. The backup workflows need GitHub secrets `BACKUP_AGE_RECIPIENT` (required, or the daily backup fails instead of uploading a readable dump), `BACKUP_AGE_RECIPIENT_RESTORE` and `AGE_RESTORE_IDENTITY` (for the weekly restore test); see docs/agents/database.md "Backup & Restore" | none |
| 1.47.0 | `0055_draft_reminders.sql` (additive: `draft_reminders`, one reservation per cycle/member). Apply to staging before merging, then production and demo before deployment; example-brand installs migrate on build. Rollback: stop the reminder cron, deploy code without the table, then run `0055_draft_reminders_down.sql` | Existing `CRON_SECRET` now also enables draft reminders at 05:00 and 17:00 UTC; no new variable. New `draft_reminder` category defaults to app and email on only for unconfirmed drafts; saved preferences remain unchanged | none |
| 1.46.0 | none | `CRON_SECRET` (optional, at least 32 characters): planned cycles open by themselves on the morning of their planned day through the Vercel Cron in `vercel.json` (daily at 05:00 UTC; on Hobby Vercel may run it at any minute of that hour). A planned opening is now a day: older planned cycles keep their day and lose their time. Without it `/api/cron/open-cycles` answers 404 and admins open planned cycles by hand | none |
| 1.45.0 | `0051_terms_acceptance.sql` (additive: `app_settings.terms_required` false, `terms_version`, `members.terms_accepted_at` / `terms_accepted_version`; nobody is asked anything until an admin turns it on), `0052_signup.sql` (additive: `app_settings.signup_mode` `closed`, i.e. as before, `signup_role`, `signup_prepaid`, `members.joined_via`, table `membership_requests`; the app's role needs read and write on the new table, which it gets through the default privileges when the owner creates it), `0053_public_page.sql` (additive: `app_settings.public_page_enabled` false and the page's options; `/` without a session now redirects to `/gruppo`, which sends on to `/login` while the page is off) and `0054_stock_limits.sql` (additive: `products.max_quantity`, `products.max_per_member`, `app_settings.stock_limits_enabled` false, partial index `payments_order_pending_cycle_idx`; new nightly invariant `product_max_quantity`). Apply all four before deploying, the code selects the columns; each has its `_down.sql` | none (optional brand field `termsUrl`) | none |
| 1.44.0 | `0048_planned_cycles.sql` (additive: `order_cycles.dates_tentative`, false for every cycle, and the fee-freeze trigger of 0026 now also lets a `planned` cycle change its fee; the code writes the new status `planned` only after the deploy; apply it before deploying, the cycle reads select the column; rollback in `0048_planned_cycles_down.sql`, which turns planned cycles into cancelled ones) and `0049_cycle_open_alerts.sql` (additive: table `cycle_open_alerts`, the "Avvisami quando apre" requests on planned cycles, empty at first; apply it before deploying, `/calendario` reads it; rollback in `0049_cycle_open_alerts_down.sql`, which drops the pending requests) and `0050_pickup_tentative.sql` (additive: `order_cycles.pickup_tentative`, false for every cycle, i.e. every pickup reads as confirmed as before; apply it before deploying, the cycle reads select the column; rollback in `0050_pickup_tentative_down.sql`) | none | none |
| 1.43.0 | `0046_cycle_pickups.sql` (additive: table `cycle_pickups`, the pickup register of a closed cycle, empty at first; apply it before deploying, Admin → Ciclo and Storico read it; rollback in `0046_cycle_pickups_down.sql`, which drops the pickups recorded) and `0047_orders_referent.sql` (additive: `members.orders_referent`, false for everyone, i.e. as before; apply it before deploying, the session reads the column; rollback in `0047_orders_referent_down.sql`, which turns the referents back into plain members) | none | none |
| 1.40.0 | `0045_weighing_deposit.sql` (additive: `order_cycles.weighing_deposit_pct`, empty = no deposit, i.e. as before; CHECK `order_cycles_weighing_deposit_check` allows it only on `per_order` cycles, above 0 and at most 25; apply it before deploying, the code selects the column; rollback in `0045_weighing_deposit_down.sql`) | none | none |
| 1.39.0 | `0044_wallet_topups.sql` (additive: `app_settings.wallet_topups_enabled`, on by default, i.e. as before, and `app_settings_wallet_channel_check` widened to allow a wallet group without a channel while top-ups are off; apply it before deploying, the code selects the column; rollback in `0044_wallet_topups_down.sql` while every wallet group has a channel on) | none | none |
| 1.38.0 | `0043_new_cycle_defaults.sql` (additive: `app_settings.new_cycle_payment_mode` and `app_settings.new_cycle_defaults`, both NULL by default, i.e. as before; apply it before deploying, the code selects the columns; rollback in `0043_new_cycle_defaults_down.sql`) and `0042_card_settles_wallet.sql` (additive: `app_settings.card_settles_wallet`, off by default, `payments.balance_cents`, 0 by default, and the `ledger_entries` counterpart check widened to `wallet_transfer` pairs; apply it before deploying, the code selects the columns; rollback in `0042_card_settles_wallet_down.sql` while no `wallet_transfer` row exists) | none | none |
| 1.36.0 | `0040_cycle_product_order.sql` (additive: `order_cycles.product_order`, `alpha` by default, and `order_cycles.product_order_saved_at`; apply it before deploying, the code selects the columns; rollback in `0040_cycle_product_order_down.sql`) | none | none |
| 1.33.0 | `0039_admin_welcome.sql` (additive: `members.admin_welcome_dismissed_at`; apply it before deploying, the code selects the column; rollback in `0039_admin_welcome_down.sql`) | none | none |
| 1.32.0 | `0038_card_cycles_switch.sql` (additive: `app_settings.card_cycles_enabled`, on by default; apply it before deploying, the code selects the column; rollback in `0038_card_cycles_switch_down.sql`) | none | none |
| 1.28.0 | `0036_welcome_step.sql` (additive: `members.welcome_step`; apply it before deploying, the code selects the column; rollback in `0036_welcome_step_down.sql`), `0037_usage_events.sql` (additive: table `usage_events`; the app tolerates a missing table, Admin → Statistiche shows it empty; rollback in `0037_usage_events_down.sql`) | `DATABASE_MIGRATION_URL` (optional: the owner's address for `scripts/db-migrate.mjs` while `DATABASE_URL` is a restricted role) | none |
| 1.25.0 | `0030_group_info.sql` (additive: `app_settings.group_info`), `0031_welcome.sql` (additive: `members.welcome_dismissed_at`, set for members who already ordered), `0032_guide_search_misses.sql` (additive: table `guide_search_misses`); apply them before deploying | none | none |
| 1.27.0 | `0034_group_identity.sql` (additive: table `group_identity`, marked as set up where members exist); apply it before deploying. `0035_stripe_connection.sql` (additive: table `stripe_connection`, for a Stripe account connected from Admin → Impostazioni; the code treats a missing table as "not connected") | `INSTANCE_STATS_SECRET` (optional, at least 32 characters: opens `/api/instance-stats` to a fleet console); no new variable for the in-app Stripe connection, which is ignored while `STRIPE_SECRET_KEY` is set | none (an in-app connection creates its own endpoint) |
| 1.26.0 | `0033_bank_reference.sql` (additive: `app_settings.bank_reference_template`, `app_settings.bank_receipt_email`); apply it before deploying | none | none |
| 1.23.0 | `0028_member_duplicate_dismissals.sql` (additive: table `member_duplicate_dismissals`), `0029_families.sql` (additive: `members.household_of`, `app_settings.families_enabled`, table `family_invites`); apply them before deploying | none | none |
| 1.22.0 | `0027_member_merge.sql` (additive: `members.merged_into`, `ledger_entries.counterpart`; apply it before deploying) | none | none |
| 1.21.0 | none | none (the sign-in email now also carries a code; nothing to configure) | none |
| 1.20.0 | none | none (Node.js 20.19 or later, for Next.js 16) | none |
| 1.19.0 | `0025_schema_catch_up.sql` (three `order_cycles` columns; a no-op where they exist), `0026_handling_charge.sql` (apply it right before deploying when `MIGRATE_ON_BUILD` is off) | `BOOTSTRAP_ADMIN_EMAIL` (new installations only); `MIGRATE_ON_BUILD` now runs on production builds only | none |
| 1.18.0 | `0023_ledger_append_only.sql` (right before deploying), `0024_settlement.sql` | none | none |
| 1.17.0 | `0021_pay_per_order.sql`, `0022_auth_sessions.sql` | email (`RESEND_API_KEY`, `MAIL_FROM`) needed for the email link; Google now optional; everyone signs in again once | none |
| 1.16.1 | none | `SENTRY_DSN` (optional) | none |
| 1.16.0 | none | theme colours in `NEXT_PUBLIC_BRAND_JSON` must be hex | none |
| 1.15.0 | `0020_stripe_refunds.sql` | none | add `refund.created`, `refund.updated`, `refund.failed` |
| 1.14.0 | `0019_payment_settings_and_drafts.sql` | none | none |
| 1.13.0 | `0017_member_email_unique.sql`, `0018_ledger_method_external_ref.sql` | none | none |
| 1.12.0 | `0016_stripe_payments.sql` | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (optional) | `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `charge.refunded` |
| 1.11.0 | `0012` to `0015` | `WALLYFOR_API_KEY`, `WALLYFOR_MERCHANT_ID` (optional) | none |
| 1.9.0 | `0011_drop_cycle_reminder.sql` | none | none |
| 1.7.0 | `0010_cycle_reminder.sql` | none | none |

The full list of events the webhook needs is `REQUIRED_STRIPE_EVENTS` in
`lib/payments/config.ts`. Older versions: see the CHANGELOG.
