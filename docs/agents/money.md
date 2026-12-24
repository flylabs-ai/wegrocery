# Money: ledger, balances, closed cycles

Part of [AGENTS.md](../../AGENTS.md). Read it before touching the ledger, balances, order totals, the cycle close or corrections.

## Ledger and invariants

**Append-only ledger** (since `drizzle/0023_ledger_append_only.sql`): a trigger refuses every UPDATE and DELETE on `ledger_entries`, except setting `reversed_by` once. A correction is `reverseEntry` / `reverseEntrySql` (`lib/ledger-reversal.ts`): a `reversal` row with the opposite amount (`reverses` → the original, which gets `reversed_by`), plus, for an edit, a replacement of the same type (`replaces` → the original, same entry date, no bank reference). Cassa "edit" and "delete", the shipping recompute of a closed cycle and the supplier-sheet import all work this way. **Any filter by type must use `liveLedger`** (`lib/db/ledger-live.ts`: not reversed, not a reversal), or a corrected movement counts twice; plain sums (balances, a cycle's net) are the same either way. Movement lists show live rows only, a replacement with "corrected on <date>". The one-charge-per-member-and-cycle index counts live rows only. Maintenance that must delete rows sets `wegrocery.ledger_maintenance = on` in its own transaction (the integration tests' cleanup); the demo's TRUNCATE does not fire the trigger.

**Money invariants**: `lib/invariants.ts` lists read-only checks that must return no rows (refunded cents match the refunds, every accepted refund is debited, every paid payment credited once, every closed-cycle order charged, for the amount of the order on wallet cycles...). The nightly backup workflow runs them on production (`scripts/check-invariants.mts`, job `invariants`, independent of the dump so a failed backup never skips it); a failure fails the run and the `notify` job opens (or comments on) a GitHub issue. Run them on any database with `node --env-file=<env> node_modules/tsx/dist/cli.mjs scripts/check-invariants.mts`. A new money rule gets a check there and a case in `lib/invariants.integration.test.ts`. `closed_cycle_amount` compares, per closed wallet cycle and account, what the app wrote (`order_charge` plus every `correction` without `replaces`, `routing_only` aside) with the orders' effective totals: a write that changes a closed order's total must post its `correction` in the same batch, and a correction edited or deleted by hand in Cassa is not a break. A new kind of `correction` on a wallet cycle that is not about the order must be left out of the check.

**Weighings** (`planWeighing` in `lib/admin/delivery.ts`, written by `lib/admin/delivery-store.ts` like "Correggi consegna"): a line of a product with `expected_weight_kg` costs `weighedCostCents` (`lib/products/weight.ts`), always from the line's `unit_price_snapshot`; the product's `price_per_kg` counts only when price per kg × expected weight gives that same unit price, otherwise the cost is in proportion to the expected weight. The write is one batch (order actuals, `weighed_kg`, one `correction` with the difference per account and person, notices, audit row) guarded by the snapshot the admin reviewed. Open on wallet cycles until completion, on card cycles only until "Chiudi i conti". Whoever else writes an order's actuals clears `weighed_kg` (check `weighed_line_cost`).

## Key Business Rules

- Closing a cycle auto-generates `order_charge` ledger entries + `order_closed` notifications for every member with orders.
- Member balance = `SUM(ledger_entries.amount)` for that member.
- Negative balance is allowed — UI warns — down to the optional credit limit:
  the minimum balance of the payment settings (`getPaymentSettings`; before an
  admin saves, `brand.minBalance`; null = no limit; Porta Moneta: -50).
  `saveOrder` refuses a save when balance − uncharged orders on other open
  cycles − the new total would fall below it (saves that do not raise the
  cycle's total always pass). The check runs before the write batch, so
  concurrent saves can overshoot it.
- **Maximum balance** (payment settings, optional): online top-ups stop there
  (`topupCeilingCents`, rechecked in `startOnlineTopup`; a soft limit, two
  checkouts opened together can overshoot it). The bank details stay visible
  with how much still fits; a Cassa top-up is never refused, the admin gets a
  notice and Cassa filters "above max". A member in debt gets the exact debt
  as the first top-up amount.
- **Order drafts**: `/ordine` autosaves the form (`saveOrderDraft`, 800 ms
  debounce, guarded by the cycle row `FOR SHARE` so no draft lands after the
  close or the deadline). A draft equal to the confirmed order is deleted;
  `saveOrder` and `performCycleClose` delete drafts in their batch.
  Admin → Ciclo → Panoramica summarizes the count and estimated value of resumable `order_drafts` when present; Ordini lists them by name below confirmed orders, with Confirmed/Drafts/Both filters (Both by default, `components/admin/cycle-orders-content.tsx`) and a tinted, dashed draft section. Each draft expands to show its current products, quantities and estimated line amounts, or an empty-draft message. Admins and order referents see the same open-cycle list (`getCycleDrafts`, `lib/admin/cycle-drafts.ts`, `components/admin/cycle-drafts-card.tsx`); `getOpenCycleStats.unpaidDrafts` counts it, with estimates from current available products only. Open payment attempts can refer to those same drafts and are not a second order count.
- **Server Actions return expected refusals as values, never throw them**:
  Next.js masks thrown Server Action messages in production. Internally a
  refusal is an `ActionError` (`lib/action-error.ts`, also thrown by the
  guards); each exported action converts it at the boundary with
  `actionErrorMessage(e, fallback, action)`, which rethrows `redirect()` /
  `notFound()` (`unstable_rethrow`), passes an `ActionError` message through
  and logs anything else, returning the generic fallback. `saveOrder` returns
  `{ success: false, error, code }` (`SaveOrderErrorCode`, e.g.
  `cycle_not_open`, which the order form uses to refresh); admin actions
  return `{ error }` next to their data.
- Products loaded from semicolon-delimited text: `Name;Variant;Format;Price;Supplier;Notes`.
- **Product order of a cycle** (migration 0040): `order_cycles.product_order` is `alpha` (default: by category, the fixed "frutta, verdura, insalate" first, then alphabetical) or `custom` (`products.sort_order`, set in Admin → Ciclo → Prodotti by arrows or drag, `@dnd-kit`). One sort for every member-facing and admin list: `productDisplayOrder` (`lib/db/product-order.ts`) in SQL, `groupCycleProducts` (`lib/products/cycle-order.ts`) for the sections. "Usa l'ordine dell'ultimo ciclo" copies the latest other custom cycle (same supplier first) by product identity. The supplier sheet stays alphabetical. Display only: no price, order or ledger row changes.
- Email is the unique member identifier (login key). Alias email supported for non-Google accounts.
  Emails and aliases share one case-insensitive namespace: unique indexes on
  `lower(email)` / `lower(alias_email)` (migration 0017) plus the email-vs-alias
  cross-check in `adminUpsertMember`; `normalizeEmail` (`lib/member-email.ts`)
  is the one normalizer for storing and comparing.

## Post-closure adjustments

Keep two identities separate. Wallet adjustments follow the account holding the money even after leaving a family. A new order after leaving is personal. Card refunds always go to the original paying card, including after a change of family. Migration 0061 maintains cycle_positions per original payer and cycle. Set order_source on ledger movements posted to another account. Never edit one side of a routing_only pair. See docs/upgrading.md before rollout or rollback.

The admin has four independent ways to correct a closed cycle:

1. **Edit cycle metadata** (`adminUpdateCycle` on a `status='closed'` cycle) — change title/notes/pickup dates/supplier freely; changing shipping mode or amount **recomputes `shipping_charge` ledger entries in place** on the members' effective totals (`coalesce(actual_line_total, line_total)`, `planShippingRecompute` in `lib/shipping.ts`), reversing to 0 a member left without an order, and emits `order_adjusted` only to members whose share moved. `orderCloseAt` and `accessLevel` are locked (supplier stays editable post-closure since a cycle can close before one was ever set — that's the only way to unblock the "Fornitore" send/import actions on it). UI: ✎ Modifica button in admin → Ultimi cicli.
2. **Edit a member's whole order** (`adminEditClosedOrder`) — change integer quantities, add or remove products, or create an order from scratch for a member who didn't originally participate. Posts a single `correction` ledger entry with the delta vs the original total. Original `order_charge` row is left intact. Unless the cycle is `manual`, the shipping is re-split in the same guarded batch (the edited member's shipping change is folded into their `order_corrected` notification; other movers get `order_adjusted`). UI: ✎ Modifica button on each member row inside Recap ordini.
3. **Record actual delivered weight/cost per line** (`adminUpdateOrderLineActuals`) — for the case where 1 kg of beetroot weighed 800 g. Writes the actuals to `orders.actual_quantity` / `orders.actual_line_total` and posts a `correction` ledger entry with the delta. Composes with #2 because both use the same correction-ledger model. UI: click any order line inside Recap ordini.
4. **Import a supplier-filled distinta (`.xlsx`)** (`adminApplyDistintaImport`) — round-trip flow: Admin → Ciclo → Fornitore (`components/admin/supplier-steps.tsx`, steps 1-2) sends an Excel sheet built by `lib/csv/distinta-builder.ts` (products × members matrix with formulas + locked refs + hidden `_meta` sheet carrying cycleId/productId/memberId). The supplier overwrites the yellow cells after weighing, sends the file back, the admin uploads it in step 3, or, when the sheet is back before the close, in the cycle-close sheet ("Carica la distinta", `adminCloseCycleWithDistinta`: preview against the open cycle with `parseSupplierDistinta(..., { allowOpenCycle: true })`, whose shipping baseline is `projectedCloseShipping`; then `commitCycleClose` and the same apply on the closed cycle, one `order_closed` notification per member with the final cost; a sheet failing after the close leaves the cycle closed with the ordinary close messages). A sheet built while the cycle is open prefills the shipping row with the shares the close will charge. This round trip needs a sheet with a column per member, full names or first names only (`names`, same file and `_meta`): a supplier on "Totals only" (`suppliers.order_sheet = "totals"`, `lib/suppliers/order-sheet.ts`) receives `lib/csv/order-totals-builder.ts`, one sheet with no member data and no `_meta`, which the parser refuses. Products paid by weight have a second sheet for the kg (`_meta` B11 and the `weight` rows): the parser turns them into the cost with `weighedCostCents` and saves `weighed_kg` with it, while an amount typed over our formula wins, clears the weight and gives a warning. The parser (`lib/csv/distinta-parser.ts`) shows a diff preview; on apply, every product correction goes through `adminUpdateOrderLineActuals` (#3 above), while the shipping row writes `shipping_charge` ledger entries directly per member and flips `orderCycles.shippingMode` to **`"manual"`**. The `manual` sentinel causes `recomputeShippingForClosedCycle` to early-return, so a later admin edit to the shipping field won't overwrite the per-member values (the cycle form shows an orange banner instead of the shipping inputs).

All four emit `order_adjusted` or `order_corrected` notifications and `audit_log` entries. Admin → Ciclo → Conti (`components/admin/cycle-accounts-view.tsx`) lists what they left on the ledger, read only through `liveLedger` (`getCycleLedgerRows`, summarized by `lib/admin/cycle-money.ts`).
