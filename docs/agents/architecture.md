# Architecture, codebase map and data model

Part of [AGENTS.md](../../AGENTS.md). Read it before adding a page, an action, a table or a column.

## Request Flow

```
Browser → Next.js Server Component (data fetch via queries.ts)
        → JSX response with Server Action handlers
User interaction → Server Action ("use server") → auth check → DB mutation → revalidatePath()
```

## Codebase structure

```
├── app/                        # Next.js App Router pages
│   ├── page.tsx                # Home: one list of cycles, each once, by what to do (lib/home.ts): Da ordinare (OpenCycleCard: date tile, deadline in words, order folded, one small action), Da ritirare and In arrivo (CycleRow); then Saldo e movimenti (HomeBalance, on top when negative). From lg: this month (HomeMonth) and the money on the right
│   ├── ordine/page.tsx         # Order: the cycle card (cycle-header.tsx: dates in three steps, countdown, producer website), then the confirmed recap (edit/cancel) or the stepper form
│   ├── storico/page.tsx        # Order history + ledger movements tabs
│   ├── calendario/page.tsx     # Order calendar (components/calendar/cycle-calendar.tsx, model in lib/calendar-view.ts): chips of the month's cycles above the grid (one at a time by default, the one Home puts first; "Tutti"), the chosen cycle's days to order as a band, its last day as a solid tile, the pickup with a ring and a package; a pickup "da confermare" (`pickup_tentative`) is drawn dashed and reads "Ritiro previsto ..., da confermare" here, on Home and in Storico; "Tutti" draws no ranges, only the icons of each day's events (basket opens, lock last day, package pickup) with "+n"; the chips are one sideways-scrolling row on a phone. Tapping a day chooses its cycle or lists the day's cycles. Under it a Home-style card (opens, order by, pickup, the action); planned cycles with a product preview; on a planned cycle "Avvisami quando apre", and "Aggiungi al calendario" downloads `/calendario/ics/[cycleId]` (lib/calendar-ics.ts on lib/ics.ts, the FlyLabs Kit module `ics` copied as is: the opening of a planned cycle, the last moment to order with a 3-hour reminder, each pickup; members who can see the cycle or ordered on it, else 404)
│   ├── notifiche/page.tsx      # Notification list with mark-as-read
│   ├── profilo/page.tsx        # Profile (header avatar): name, emails, card, family, notifications, money, app, sign-out (privacy stays in the footer)
│   ├── guida/page.tsx          # Guide index: "Il nostro gruppo" (admin text), search, topics, news; cards in guida/[topic] (content in lib/guide); admin guide in guida/admin (lib/guide/admin, server only: adminGuideFor checks the role, 404 for members)
│   ├── admin/page.tsx          # Admin: Ciclo ("Da fare ora" on top, lib/admin/cycle-phase.ts; workspace: cycle list + Panoramica/Prodotti/Ordini/Fornitore/Conti, components/admin/cycle-workspace.tsx, lib/admin/cycle-views.ts) · Cassa · Soci · Catalogo (Prodotti, Fornitori) · ⋯ Statistiche, Impostazioni (views Pagamenti · Gruppo · Soci e guida · Tecniche, each block a folded `SettingsPanel` with a one-line summary, components/admin/settings-panel.tsx, lib/admin/settings-summary.ts) (lib/admin/nav.ts; old ?tab= links resolve)
│   ├── admin/avvio/page.tsx    # First-run setup wizard (lib/admin/setup-steps.ts), offered by a banner while group_identity.setup_completed_at is null
│   ├── brand/[file]/route.ts   # Uploaded logo (/brand/logo-<ms>.<ext>), public, immutable cache
│   ├── login/page.tsx          # Login: email link or code, optional Google
│   ├── api/admin/export/       # "Export all data": every table as CSV in a zip, admins only (lib/export/)
│   ├── api/instance-stats/     # Signed anonymous counts for the operator console (404 without a valid signature)
│   └── api/auth/[...all]/      # Better Auth handler, limited to lib/auth/public-endpoints.ts
├── components/
│   ├── app-shell.tsx           # Async layout wrapper: phone header (logo, bell, Profile avatar) + bottom nav; SideNav from md; NamePrompt (name-prompt.tsx) instead of the page for a member named after their address (lib/members/name.ts)
│   ├── bottom-nav.tsx          # Bottom nav (4 items, 5 for admins), phone only (hidden from md)
│   ├── side-nav.tsx            # Same items: rail from md, sidebar from lg (admin sections under Admin)
│   ├── nav-items.ts            # Nav items + isItemActive (icons in nav-icon.tsx)
│   ├── shell-width.ts          # SHELL_WIDTH (phone card) + CONTENT_WIDTH (reading column vs wide)
│   ├── shell-skeleton.tsx      # Skeleton mirroring AppShell, used by loading.tsx files
│   ├── home/cycle-countdown.tsx
│   ├── admin/                  # Admin tab components (one per tab)
│   └── ui/                     # Button, Card, Sheet and ConfirmDialog (Base UI Dialog), Toast
├── lib/
│   ├── db/
│   │   ├── schema.ts           # Drizzle tables: members, order_cycles, products, orders, order_drafts,
│   │   │                       #   ledger_entries, payments, refunds, app_settings, notifications, audit_log, suppliers, supplier_products
│   │   ├── queries.ts          # All read queries + getUnreadNotificationCount
│   │   └── client.ts           # Neon connection (DATABASE_URL)
│   ├── actions/
│   │   ├── admin.ts            # Admin Server Actions: cycles, ledger, topup, members, suppliers,
│   │   │                       #   adminSendSupplierEmail, adminUpdateOrderLineActuals,
│   │   │                       #   adminEditClosedOrder, adminSaveOpenOrder
│   │   ├── admin-cycles.ts     # Cycle-specific actions
│   │   ├── admin-products.ts   # Product/catalog actions
│   │   ├── admin-settings.ts   # adminUpdatePaymentSettings (Impostazioni tab)
│   │   ├── admin-members.ts    # previewMemberMerge, adminMergeMembers (Soci → Unisci)
│   │   ├── notifications.ts    # markNotificationRead, markAllNotificationsRead
│   │   ├── profile.ts          # updateMyName (Profile: the signed-in person renames themselves)
│   │   └── order.ts            # saveOrder, saveOrderDraft, discardOrderDraft (member)
│   ├── email/                  # Resend wrapper + supplier-email templates
│   ├── csv/                    # Server-side CSV builders (e.g. supplier aggregated export)
│   └── auth/                   # session.ts: requireUserSession(), requireAdmin(), requireActiveMember(), getUserRole()
│                               #   access.ts: pure checkAccess/sessionClaims (no imports, used by proxy.ts)
├── proxy.ts                     # Redirect unauthenticated to /login (Next.js 16's middleware)
├── auth.ts                     # Better Auth instance, auth() (session + member), signOut()
├── drizzle/                    # SQL migrations (numbered SQL files, listed in lib/migrations.ts)
└── public/logo.png, public/mail/logo.png (email logo, 3x)
```

## Data Model (Neon Postgres, Drizzle ORM)

| Table | Purpose |
|---|---|
| `members` | User registry; `role`: admin / attivi / utenti; `orders_referent` the "Referente ordini" flag (migration 0047, see Role System); `merged_into` on an account absorbed by a merge (see Member merge); `household_of` on a person who joined a family (see Families); `welcome_dismissed_at` when the person closed the welcome card on Home (migration 0031, `lib/guide/welcome.ts`; `/?benvenuto=1` shows it again) and `welcome_step` where they stopped (migration 0036, `saveWelcomeStep`) |
| `order_cycles` | Weekly order windows; one `open` at a time. `status`: `draft` → (`planned` →) `open` → `closed`, or `cancelled` once closed (`lib/cycle-status.ts`). A `draft` (migration 0062, the form's default) is read only by Admin → Ciclo: whatever members see lists the statuses it allows (`CALENDAR_STATUSES`), so never filter with "not cancelled"; `adminScheduleDraftCycle` makes it planned, `adminOpenPlannedCycle` opens it. A draft or planned cycle with no active product does not open (`lib/cycles/open-planned.ts`; `to_fill` in "Da fare ora"). A `planned` cycle (migration 0048) shows in `/calendario` with its dates and its products as a preview (`getPlannedPreviews`), takes products, fee and product-order changes like an open one (`BEFORE_CLOSE_STATUSES`; the 0026 fee trigger allows both), but nobody orders on it: every order write checks `status = 'open'`. `adminCreateCycle` with `planned` stores the planned `order_open_at`; `adminOpenPlannedCycle` opens it (now, `dates_tentative` cleared, `cycle_opened` sent), refused once its deadline has passed; `adminDeletePlannedCycle` deletes it with its products. `dates_tentative` = "Date indicative" in the calendar. Admin → Ciclo shows it under "In programma" (views Panoramica, Prodotti) and "Da fare ora" asks to open it from its planned day (`to_open`, `lib/admin/cycle-phase.ts`); firm dates open through `/api/cron/open-cycles` |
| `products` | Per-cycle product list |
| `orders` | Order lines per member per cycle |
| `ledger_entries` | Balance: `topup` (+), `order_charge` (−), `shipping_charge` (−), `correction` (±), `payout` / `manual_charge` / `membership_fee` (−, Cassa, reason required), `refund_failed` (+, a Stripe refund that did not go through), `member_merge` (±, a pair with `counterpart`, see Member merge, never editable), `wallet_transfer` (±, a pair with `counterpart`: wallet credit moved onto a card cycle or back, see Wallet in card payments, never editable), legacy `adjustment`. Manual rows carry `method` (bonifico/contanti/satispay/altro) and `external_ref` (CRO/TRN, unique on `upper(trim())`, migration 0018). Rows of a refund carry `refund_id` (unique with `type`) |
| `orders.actual_quantity` / `actual_line_total` | Recorded after delivery when the supplier weighed something different from what was ordered (e.g. 1 kg → 800 g). NULL = delivered as ordered. `orders.weighed_kg` (migration 0064) is the weight behind that cost, written only by "Pesate"; any other write of the actuals sets it to NULL |
| `notifications` | Per-member or per-role messages with `read_at` |
| `payments` | Online top-ups (Stripe Checkout): `status` pending → succeeded / failed / expired → partially_refunded / refunded, amounts in integer cents; `refunded_cents` = sum of its `pending` / `succeeded` refunds |
| `refunds` | Stripe refunds, one row each (`ref_*`): `status` requested → pending / succeeded → failed / canceled, `reason` (only `dashboard` until the app starts refunds), `stripe_refund_id`. Written only by `upsertStripeRefund` (`lib/payments/refund-store.ts`). Pre-1.15.0 refunds were imported by migration 0020 (`created_by = 'import'`, no Stripe id until an event names them) |
| `app_settings` | Payment settings from admin → Impostazioni, one row (`id = 1`): `payment_mode` (`wallet` | `per_order`, changed only by `adminChangePaymentMode`), `min_balance` / `max_balance`, bank transfer on/off with holder and IBAN, online payments on/off, `families_enabled`, `group_info` ("Il nostro gruppo" at the top of `/guida`, migration 0030, `lib/guide/group-info.ts`), `bank_reference_template` / `bank_receipt_email` (the bank transfer reference of each order paid by bank transfer, shown with Copy on `/ricarica` and in Storico, and the receipt address; migration 0033, `lib/payments/bank-reference.ts`, `order-reference.ts`). No row = brand defaults. Read only through `getPaymentSettings` (`lib/payments/get-settings.ts`) |
| `stripe_events` | Register of Stripe webhook deliveries (migration 0056, FlyLabs Kit `pagamenti` 1.0): `id` (the event id), `type`, `received_at`, `processed_at` (null while running or after a failure), `error` (fixed codes only, never payment data). Written only by `lib/payments/shared/events.ts` |
| `draft_reminders` | One reminder reservation per cycle and account (`cycle_id`, `member_id`, `sent_at`, migration 0055); foreign keys cascade when the member or cycle is deleted. Member merges and family joins move reservations to the survivor, keeping the earliest `sent_at` on a collision |
| `order_drafts` | A member's unconfirmed edits on an open cycle (`member_id`, `cycle_id`, `lines` jsonb), autosaved by the order form; `saveOrder` and the cycle close delete them in their batch |
| `order_cycles.payment_mode` / `handling_fee_*`, `payments.kind` / `cycle_id` / `order_snapshot` | Pay-per-order (`drizzle/0021_pay_per_order.sql`): see Online top-ups (Stripe). Ledger types `order_payment` (+) and `order_refund` (−) sit on the cycle. `order_cycles.settled_at` and `members.pays_offline` (`drizzle/0024_settlement.sql`): see Pay-per-order |
| `cycle_pickups` | Pickup register of a closed cycle (migration 0046, `lib/pickups.ts`, `lib/db/pickups.ts`, `lib/actions/admin-pickups.ts`): one row per cycle and member (the account that ordered) once the order was collected, `picked_up_at`, optional `collected_by` and `note` (admins only, never shown to the member), `recorded_by`. No row = not collected; clearing deletes the row (audit `pickup_marked` / `pickup_updated` / `pickup_cleared`). Only on a `closed` cycle, only for a member with an order on it. Admin → Ciclo → **Ritiri** (on an open cycle the view only says to close it), the steps under the cycle title (`components/admin/cycle-progress.tsx`), the `complete` step of "Da fare ora" (`lib/admin/cycle-phase.ts`, once everyone collected or after the last pickup day), the automatic completion (`lib/cycles/auto-complete.ts`) and a warning in "Chiudi i conti" once some pickups are marked; the member's Storico shows "Ritirato il …" (`historyBadge` → `pickedUp`) |
| `cycle_open_alerts` | "Avvisami quando apre" on a planned cycle (migration 0049): one row per cycle and person (session `personId`) who asked for an email when its orders open (`setCycleOpenAlert`, `lib/actions/cycle-alerts.ts`). `adminOpenPlannedCycle` calls `sendOpenAlerts` (`lib/notifications/open-alerts.ts`) after the usual `cycle_opened` notice: one email to each active person whose own `cycle_opened` email channel is off (so nobody gets two; no unsubscribe header, it was asked once), then deletes the cycle's rows. Rows go with the cycle (FK cascade) |
| `audit_log` | Append-only admin action log |
| `usage_events` | Usage counters (migration 0037): `day`, `name` (a fixed list in `lib/usage/events.ts`), `count`; no member id, no text, no amount, and `DEMO_MODE` records nothing. Written by `recordUsage` (never throws), read by Admin → Statistiche; pruned after 400 days at sign-in |
| `guide_search_misses` | Guide searches with no results, counted with no member id (migration 0032): `query` normalized by `missQuery` (`lib/guide/search-misses.ts`, which drops addresses, long numbers and sentences), `count`, `last_at`; pruned after 90 days, listed in admin → Impostazioni |
| `suppliers` | Supplier registry. `order_sheet` (migrations 0063, 0065): `totals`, `names` (first names, numbered group-wide when shared) or `members`, what the order file and email contain; any one send can override it |
| `supplier_products` | Supplier product catalog (source for cycle products) |

ID prefix convention: `cyc_*`, `mem_*`, `prd_*`, `ord_*`, `led_*`, `not_*`, `aud_*`, `sup_*`, `spr_*`, `pay_*`, `ref_*`.

**A new table or column** is also a choice for the export: list it in `lib/export/tables.ts` (with its text in `lib/i18n/data-export.ts` for a table), or leave it out there with the reason. `test/int/data-export.integration.test.ts` compares the list with a migrated database and fails when something is in neither. Never export a credential or a code.

## Known Gotchas

- `AppShell` is an **async Server Component** (fetches unread notification count). Don't convert to Client Component.
- Every page that renders `AppShell` must pass `memberId={session.user.memberId!}`.
- All Server Actions use `requireUserSession()` / `requireAdmin()` / the manager guards of `lib/auth/manager.ts` — never trust client payloads for auth.
- `revalidatePath()` must be called after mutations so Server Components re-fetch fresh data.
- A cycle's deadline and pickups are written only through `lib/i18n/deadline.ts`: `formatDeadlineLong` and `formatPickupsLong` wherever a member reads them (Home, calendar, order page, notifications, emails), `formatDeadline` and `formatPickupSlot` for compact admin cards. Never build a date string by hand, or Home and a notice will disagree.
