# Status: where the work stands

The living snapshot of what is released, what waits on `staging` and what is planned. Any agent (Claude Code, Codex or another) reads it before starting and updates it in the same PR that changes the picture: a release, a migration applied somewhere, a plan approved or dropped. Keep it short; the detail lives in `CHANGELOG.md`, the dated plans in `docs/` and the PRs.

Last updated: 2026-12-18. Release 1.66.0 prepared for promotion.

1.66.0: reserve sign-in email capacity and send one final summary per pay-per-order cycle. Order edits, weighing and shipping changes retain app and push notices. Settlement email attempts use audit_log, including email-only recipients. No migration. Optional MAIL_DAILY_CAP and MAIL_LOGIN_RESERVE default to 100 and 10.

1.65.1: [Neon compute budget](2026-12-17-neon-compute.md). Move hourly push recovery to :02 UTC while retaining 05:17 and 17:17 for reminder retries. The compute-budget CI job checks schedules and polling before release.

Kit 0.35 and Guardia 1.0 on staging. Run `node --test .github/kit/test-check.mjs` and `node .github/kit/check.mjs` from the repository root. Enabled rules fail CI, including missing policy and integrity failures. The existing design guard remains mandatory. For a reproduced false positive only, change that ID to `warn` in `kit-ci.json` in a reviewed PR with evidence, then observe three relevant PRs before restoring `error`.

Verify the six inputs against a reviewed local Kit commit with `node .github/kit/provenance.mjs "$KIT_DIR" "$KIT_SHA"` (full SHA). For updates use a dedicated PR, align only reviewed files, run with `--print` to a temporary file, inspect and replace the lock, verify again and test both apps. Revert the whole update to roll back.

On staging: [refund retries and order balance reconciliation](progress/2026-12-16-refund-retry.md). Follow-up in review: show the excess amount on return from Checkout. No migration or historical adjustment.

## Versions and migrations

| Installation | Version | Migrations applied |
|---|---|---|
| Production (`main`) | 1.65.1 (2026-12-18) | up to `0061` |
| Public demo (`main`) | 1.65.1 | up to `0061` |
| Example brand installation | 1.64.0 | up to `0061` (migrates on build) |
| Staging (`staging`) | 1.66.0 | up to `0061` |

FlyLabs Kit 0.35 (Playbook 10.1), profile `white-label`. See `flylabs-kit.json` for current versions, local adaptations and test evidence.

## Local acceptance checks (H0-W)

See [test/h0](../test/h0/README.md) for the disposable PostgreSQL and browser fixture. Run `npm run test:h0` after installing its prerequisites. No application deployment settings or database migrations are required for this change.

## In 1.64.0

The first family keeps corrections after unlinking, including joins with zero balance. Original lines stay in place. Each card refund goes to the card used for that payment. New orders after leaving are personal. Historical data is unchanged. See `scripts/audit-family-balances.sql`.

- Balance alerts explain lock-screen amounts before linking a phone. Sign-out continues even if removing the device stalls. Apply 0060 and 0061 manually where pending, with writes suspended until the new deployment passes checks. Verify hidden card balances before migration and after rollback. See docs/upgrading.md for rollback.

- Web Push transport uses the named ESM export in web-push 4. No migration or subscription reset.
- Phone alerts require each recipient’s effective App setting at booking and again when processing the queue. Turning App back on restores the saved Phone choice. The holder’s draft reminder is booked atomically. Queued reminders for the family also stop after confirmation or when payment starts. The separate lock-screen detail setting does not enable delivery. No additional migration for phone preferences.

Migrations 0060 and 0061 are applied on all four installations. Closing orders still charges once. Delivery verification, pickup attestation and completion are separate audited actions. The migration keeps previously inactive deliveries available for review without completing them. Product-level batch corrections and undo are for wallet cycles only. Push previews show event details by default, with a personal opt-out.

## In 1.63.1

- History and Admin share cycle badges with distinct pickup states (#549, #550). Profile shows the name in the wide sidebar and marks unread digests (Kit 0.30, #552). React Hooks lint checks state updates in effects again (#551). No migration.

## In 1.63.0

- Notifications per person of a family (no migration): `dispatch` writes one notice and one email per active person of the account's family (`getFamilyRecipients`; every group, unknown/admin types stay with the holder), each on that person's own App/Email/Phone choices; the Notifications page and its saves use `personId`; a relative's bell reads only their own notices (`notificationOwners`). The holder's draft-reminder push keeps `bookDraftReminderPushes`; a relative's rides on their notice. Spec `idee/spec-notifiche-famiglia.md`.
- Short notifications grouped by day or cycle: migration `0059_notification_cycle` (`notifications.cycle_id`, nullable, backfilled from the link). 7-day totals in `/api/instance-stats`. History accounting view keeps the signs of payments and refunds.

## In 1.63.0

- Notifications per person of a family (no migration): `dispatch` writes one notice and one email per active person of the account's family (`getFamilyRecipients`; every group, unknown/admin types stay with the holder), each on that person's own App/Email/Phone choices; the Notifications page and its saves use `personId`; a relative's bell reads only their own notices (`notificationOwners`). The holder's draft-reminder push keeps `bookDraftReminderPushes`; a relative's rides on their notice. Spec `idee/spec-notifiche-famiglia.md`.
- Short notifications grouped by day or cycle: migration `0059_notification_cycle` (`notifications.cycle_id`, nullable, backfilled from the link). 7-day totals in `/api/instance-stats`. History accounting view keeps the signs of payments and refunds.

## In 1.62.0

- Web manifest `launch_handler: { client_mode: ["navigate-existing", "auto"] }` (Chromium only): a link opened from outside reuses the installed app window. Push is inert on production until `VAPID_*`, `PWA_SW_ENABLED`, `PUSH_TRANSPORT` (and `PUSH_PILOT_MEMBER_IDS` for a pilot) are set there; the one-time "phone alerts" notice waits for that.

- Storico and Cassa made clear (no migration): `lib/member-movement.ts` reads card flows with the member's sign and hides the costs of pay-per-order cycles from the movement list (the accounting switch adds them as tinted, unsigned entries; `foldCardCorrections` folds the per-product recalculation of one moment into one row with its parts, so payments and refunds stay one row each); `buildCycleHistory` adds `cost` and the card `flows`; Cassa lists the consolidated wallet (`getWalletCentsByMember`, same rules as `getWalletBalance`) with the card money in transit apart, and warns about cycles open 14+ days after the order close (pickup, if set, over 7 days ago; `getStaleOpenCycles`).

- Month in progress on What's new (FlyLabs Kit `changelog` 2.2): `## [in-corso] Dicembre 2026` / `## [in-progress] December 2026` on top of `NOVITA.md` / `NEWS.md`, read by `parseCurrentNews` / `currentNewsFor` (`lib/news.ts`, copied from the kit), linted in `lib/news.test.ts`, shown by `components/news-view.tsx` above the latest digest with "Mese in corso · si aggiorna man mano"; admins get the releases so far folded. Never lights the Profile dot. December so far (1.56.0 - 1.61.0) filled in; each release with member-facing changes updates it, the January digest replaces it. No migration.

## In 1.61.0

- Pickup notice by choice: `adminUpdateCycle` takes `notifyPickup`; without it `shouldNotifyPickup` (`lib/notifications/pickup.ts`) keeps a pickup still "da confermare" quiet and announces a confirmed one. Saving the edit form with pickup fields that differ from how they opened asks in a confirm dialog "Avvisare chi ha ordinato?" (the message says a pickup "da confermare" is usually announced once confirmed; closing it saves without a notice; for a pickup "da confermare" the dialog puts "Non avvisare" forward, kit `ui` 1.1.2 `recommended: "cancel"`). No migration.
- Notification emails: kit `email` 2.1 (key-facts box, a paragraph of `> ` lines); dispatch inputs take email-only `facts` ("Label: value", labels in `notificationsServer.facts`) for pickup, deadline, opening, open alert, draft reminder, close, cancel, payments, refunds, top-ups, settlement and manual movements; titles read "What: cycle" without quotes. `public/mail/logo.png` is now the basket logo on its own white plate (116x32 shown), readable when mail clients darken the message; the footer is a small line (logo and "by flylabs.ai", both to https://www.flylabs.ai/<locale>/wegrocery, `FLYLABS_PRODUCT_SLUG`, which the in-app signatures use too).

## In 1.60.0

- What's new by role: digest items tagged `[admin]` (same tag in `NOVITA.md` and `NEWS.md`) are hidden from members by `newsFor` (`lib/news.ts`); admins and order referents see them with an "Admin" chip and a legend. Members no longer get the "Technical details and versions" fold; the Profile dot and the Guide teaser count only what the reader sees. October and November digests tagged. A WeGrocery extension of kit `changelog` 2.0, to propose upstream. No migration.

## In 1.59.0

- What's new once a month (FlyLabs Kit `changelog` 2.0, Playbook 4.7): `/changelog` renders the digests in `NOVITA.md` / `NEWS.md` (October and November 2026) with `components/news-view.tsx`, every release of the period folded under "Technical details and versions"; falls back to the 1.0 view without digest files. A dot on Profile → What's new until the member opens the latest digest (`news_seen` cookie, `hasUnseenNews`, 45-day window for people who never opened it). The Guide's teaser shows the digest's highlights. Next digest (December) in the first days of January, skill `changelog-digest`. No migration.

## In 1.58.0

- Order page cycle card (`app/ordine/cycle-header.tsx`): title, supplier (not repeated when the title names it, `lib/cycles/supplier-in-title.ts`, also on Home, the cycle chooser and the calendar), the producer's website, three steps (opened, closes, pickup) and a countdown to the close (`formatTimeLeft` in `lib/i18n/deadline.ts`, ticks once a minute on the server's clock, red on the last day, turns the confirm off at the close). Migration `0058_supplier_website` (`suppliers.website`, https only, `lib/suppliers/website.ts`), edited in Catalogo → Fornitori, applied to demo and production. "Altro" no longer shows twice: products with no category join a category typed as "Altro" (`groupCycleProducts`).
- Home "In arrivo" rows link to `/calendario?cycleId=<id>`; the page opens on that cycle (`initialView` in `lib/calendar-view.ts`: today's month when the cycle touches it, else its first month) and scrolls its chip into view on a phone. No migration.

## In 1.57.1

- Limited quantities: a pending order payment with a PaymentIntent (SEPA waiting for the bank) holds its units until the bank answers, not only the 32 minutes of its Checkout (`lib/products/stock.ts`, PR #510). Home shows the real order total: the open cycle's card and the order recap's header use `orderTotalBreakdown` (`lib/payments/order-payment.ts`, on `orderPaymentAmount` and `handlingFeeCents`): products plus fee, fixed shipping and weighing deposit on a card cycle, plus the fee estimate on a wallet cycle; the folded card lists the parts. Display only, no migration. (PR #511)

## In 1.57.0

- Notification preferences in four groups (PR #505): `payments` (all money types, email on by default), `draft_reminder`, `cycles`, `pickup` (`lib/notifications/categories.ts`). Legacy rows are folded in code (OR of the old effective values) and deleted when a member saves the new group; old unsubscribe links map to the new group. Admin cycle drafts show a pending SEPA order payment with amount and time (PR #507). No migration or configuration change.

## In 1.56.0

- SEPA Direct Debit on order payments (PR #499, #502): the order Checkout leaves `sepa_debit` out when the cycle closes in fewer than 5 business days (TARGET2 calendar), has no close date, or replaces a waiting payment (`lib/payments/delayed-methods.ts`). A completed, unpaid Checkout is remembered (`payment_intent_id` on the pending row, `lib/payments/delayed-store.ts`) and shown as "Pagamento in attesa di conferma" on Home and the order page; "Paga subito con carta" closes the waiting row as `failed` (audit `order_payment_superseded`), and if the bank pays it later the existing closed-but-paid path refunds its order part. Draft reminders skip members with a pending order payment. Top-ups keep every method. A pending row reads as waiting only once its PaymentIntent is recorded. Confirm dialogs no longer push the confirm button out on tablets and desktops (PR #500, Kit 0.25.1). No migration or configuration change.

## In 1.55.0

- W7 adopts Kit 0.25 with PWA 1.1 and Web Push 0.1. The worker URL, scope, offline cache, push payload and queue contracts carry forward. See [PWA and push CI coverage](./pwa-ci-matrix.md).

- W6 provides the Web Push transport, VAPID diagnostics and anonymous daily counters. W5 connects the delivery queue.
- W5 (WGR-03/04/05/08) books push jobs for draft reminders (holder's consenting devices only), sends them after the reminder run and retries them hourly from `/api/cron/push-deliveries` (`2 * * * *` plus `17 5,17 * * *` after reminder backoff, Vercel Pro). Transport is `simulated` unless live for that person (`docs/push.md`).
- W4 (WGR-02/07, DEV-01/02/04/06) adds device notification settings, a personal draft-reminder consent and sign-out cleanup. The settings are visible where the server has a VAPID public key, and delivery is simulated. Migration `0057` is already applied on staging and production.

- W3 (WGR-01) adds migration `0057_push_subscriptions.sql`.

- W2 adds service worker v1, the public offline page and the notification deep-link bridge with draft and checkout protection. `PWA_SW_ENABLED` is optional and unset by default. W2 requires no migration.

- W1a adopts FlyLabs Kit `pwa` 1.0, removes the installed app's portrait lock, and opens the future service worker path to anonymous requests. No migration or configuration is required. [PWA rollout note](./2026-11-26-pwa-base.md)

## Recent releases

- **1.55.1** (2026-11-30): order bar no longer covers the last product, sharp header in the installed iPhone app, "Review and pay" on Home.
- **1.55.0** (2026-11-27): PWA and Web Push groundwork (W1 to W7), sign-in returns to the page asked for.
- **1.54.0** (2026-11-26): the deadline reads the same everywhere, and moving the close of an open cycle notifies members (PR #475).
- **1.53.0** (2026-11-23): Treasury records manual credits and charges with a reason and a balance preview (PR #473).
- **1.52.3** (2026-11-22): compact Admin cycle activity and a searchable cycle picker (PRs #468, #469 and #471).
- **1.52.2** (2026-11-20): updated FlyLabs signature and post-transfer release workflow fixes.
- **1.52.1** (2026-11-20): the WeGrocery Console (`console/`) is removed; the FlyLabs Console (https://console.flylabs.ai) reads all instances and runs the fleet work for white-label apps (redeploy, rollout, *Migrazioni*, new group wizard). Production migrations stay manual (rollout order 1000). The maintainer deletes the old `wegrocery-console` Vercel project and its database.
- **1.52.0** (2026-11-20): Content Security Policy enforced (Report-Only since 1.47.2; no `csp-report` on production from 2026-11-17 to 2026-11-20). Violations are `csp-report` lines in the Vercel runtime logs.
- **1.51.0** (2026-11-18): Console fleet migrations (kit C2), sign-in for the automated staging check, listing import fixes.
- **1.47.0 to 1.50.0** (2026-11-15/16): draft reminders (migration `0055`), security headers and encrypted backups with a restore test that decrypts them, kit modules `pagamenti` (migration `0056_stripe_events`), `email` 2.0, `auth`, `sicurezza`, `i18n`, `migrazioni` (adds `_migrations.checksum` on first run), `ui` 1.1 and `shell` 1.1. Details in `CHANGELOG.md` and the release PRs.

WP0 is done (2026-11-11): the repositories are under `flylabs-ai` and the Vercel projects are in the Flylabs team.

## Released in 1.45.0, off by default

Launch phase 1 ([plan](./2026-11-07-launch-phase1.md)): terms and privacy acceptance, open sign-up and `/aderisci`, public page `/gruppo`, member import from CSV, limited quantities (also from the listing import). Better Auth 1.7.18 (GHSA-965c-763c-88jm, not exploitable here; sign-in links emailed before the deploy stopped working, codes did not). `/api/health` checked on every deploy from GitHub Actions.

Still to do before a group turns on limited quantities with card payments: a Stripe sandbox run on staging (a Checkout that holds the units, a late payment refunded when the product ran out).

## Planned and in progress

- Launch phase 2, "safe fleet": executable spec in `docs/2026-11-09-launch-phase2-fleet.md`. Work packages in order: WP0 (done 2026-11-11), WP1 (invariants per instance), WP2 (backups and restore tests, private repo `flylabs-ai/wegrocery-backups`), WP3 (data export), WP4 (shared sender), WP5 (subdomains), WP6 (rollouts). One PR per work package to `staging`. Choices marked **[default]** stand unless the maintainer changes them; steps marked **Maintainer** (transfers, private repo, secrets, keys, domain) are done by him, so stop and ask when one blocks you.
- Possible next steps, undecided: comments from members on the calendar and Home; moving more pieces (planned cycles) into the FlyLabs Kit.

## Known open items

- Manual backup dispatch: an agent with the GitHub connector can start `backup.yml` (done for 1.47.0 and 1.47.1); the GitHub CLI credential on the maintainer's computer still gets 403 on dispatch.
- The backup's rclone remote uses rclone's shared Google Drive client id, which rclone says stops working during 2026: the maintainer should create his own client id (https://rclone.org/drive/#making-your-own-client-id) and update `RCLONE_CONFIG`.

- Issue #383: Dependabot advisories that do not affect the app (tracking).
- Issue #111: ESLint 10, blocked upstream by `eslint-config-next`.

## Where the rest of the context lives

The repository is public, so specs with group details, business plans and the maintainer's to-do list are kept outside it, in the maintainer's private notes (see "Context outside the repository" in `AGENTS.md`). An agent without access to them works from this file, `AGENTS.md` and the dated plans in `docs/`, and asks the maintainer for anything else.

Kit compatibility tests cover payment retries with a simulated store, push permissions, theme cookies and health recovery. No runtime changes.
