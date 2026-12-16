## Status
in progress

## Plan
Route failures by active admin membership. Retry rejected requests in Cassa with Stripe reconciliation and an audited attempt key. Cap order balance collection at outstanding debt and refund excess on both paths. Combine the open order receipt and refund notice. Cover money invariants, integration tests, translations and release notes.

## Done
69fe23b — Approved scope including open orders. Use `settlement` for open excess with a deterministic `excess_` refund ID.

a35280e — Implemented recipient selection, guarded retry and Stripe reconciliation.

Added Cassa UI, four locales, recipient and concurrent retry tests.

9d76b33 — Capped both order paths, tested the invariant and added sandbox steps.

ffcb136 — Restricted third-party notices to in-app delivery, checked remaining refundable funds and added timeout coverage.

Review 855bc99 — serialized retry with settlement, separated excess accounting, updated the receipt, retry feedback and payment documentation. Added settlement and pending acceptance regressions.

## Tests
On 9d76b33, `npx tsc --noEmit`, `npm run lint` and `npx vitest run` passed (2,044 unit tests). [PR #566](https://github.com/flylabs-ai/wegrocery/pull/566) checks run on each push. After the retry hardening, typecheck and lint passed. The admin guide import walk timed out once locally. `npx vitest run --maxWorkers=3` passed all 2,044 tests with the original timeout.

### Manual Stripe sandbox review on staging

Use a staging deployment of this branch with test webhooks, test mode and synthetic accounts only. Enable per-order payments, wallet debt collection and SEPA. Use separate members with zero starting balances for each run. Keep Cassa and the cycle controls open in a second admin session.

1. Charge a test member €10 in Cassa. Start a €30 order (no fees or deposit). Check that Checkout shows €40. Leave Checkout open, settle the €10 in Cassa, then pay using [Stripe test Visa](https://docs.stripe.com/testing) `4242 4242 4242 4242`, any future expiry and three-digit CVC. Leave the cycle open. Expect a confirmed €30 order, one €10 refund and one confirmation mentioning the €10. Check the wallet stays at zero.
2. Repeat with a fresh member and cycle. Submit the €40 payment using [Stripe delayed-success SEPA](https://docs.stripe.com/payments/sepa-debit/accept-a-payment?payment-ui=stripe-hosted) `DE08370400440532013003`. While processing, use Pay now with the test Visa to cover the order and debt. Close the cycle before SEPA succeeds. Wait for the asynchronous success webhook. Expect one €40 refund against SEPA, no new order, no second balance payment and no extra wallet credit. Check the payment and refund in the sandbox dashboard.
3. Resend the success event from the sandbox dashboard. Check unchanged totals and refund count. If a request is declined before Stripe issues an ID, check Cassa → Retry, verify the audit and only one Stripe refund. Account review is not deterministic in sandbox. The fake Stripe integration tests exercise rejection and reconciliation.


### Accounting checks
The order payment records the gross amount less debt actually paid. The original debt quote remains in the snapshot when reduced. The refund debit offsets the excess on the same cycle only after Stripe accepts it. Check both the original split invariant and `order_balance_refund`. A declined request has no refund debit. Check for any previous manual payout before retrying.

## Open questions
None.

## Review

### Claude, 2026-12-16 (review of ffcb136)

Overall: the scope matches the approved plan, the retry reconciliation (full `refunds.list` pagination, per-attempt idempotency key, atomic claim from `failed` to `requested`, audit of every attempt) is solid. Four points to change before merge, two nits.

**Must fix**

1. **Retry after settlement can refund twice.** `settlement-store.ts` treats a payment with a `failed` refund as "no card refund again, the rest goes back from Cassa". If an admin runs Chiudi i conti while a `late_` or `excess_` refund is `failed`, the settlement books that money elsewhere (Cassa / wallet), and a later Riprova sends the same money to the card. Production example redacted. Fix: `retryable` must exclude refunds whose cycle has `settled_at` later than the refund's failure (or settlement must leave failed `late_`/`excess_` amounts untouched and say so). Add an integration test: failed `excess_` refund, settle the cycle, Riprova returns `skipped` and no Stripe call.
2. **`sent` in the order notice is too strict.** `afterCredit` says "Restano da rimborsare" unless the refund row is already `succeeded`. Card refunds are often `pending` for a while and SEPA refunds always are, so the member is told the money is still to be refunded when Stripe has accepted it. Use the outcome of `sendRequestedRefund` (`"sent"` = accepted) instead of re-reading the status.
3. **The order notice drops what was confirmed.** With an excess the body becomes only "Ordine confermato. Abbiamo restituito X di saldo già pagato." and no longer says how much the order was paid. Keep the order amount: e.g. "Ordine confermato: pagati Y. Ti restituiamo X di saldo che avevi già pagato." (4 languages).
4. **`excess_` reuses reason `settlement`.** The settlement code names its own refunds by counting rows with `reason = 'settlement'` per payment and sums refunds per payment in several places. Check that an `excess_` row cannot be mistaken for a settlement refund (numbering, `refunds_pending`, `refund_failed` status of the cycle). If any of these read it, use a distinct reason (e.g. `balance_excess`, it is a text column, no migration) and add it to `RefundNoteKind`/notes.

**Nits**

- `creditSql` now rewrites `payments.balance_cents` to the collected part and keeps the quote in `order_snapshot.checkoutBalanceCents`. Fine, but write it in the AGENTS.md payments section so the next reader knows `balance_cents` is "debt actually paid", not "debt quoted".
- The single-refund Riprova toast reuses the plural "pending refunds" sentence; a short "Rimborso inviato" / "Ancora rifiutato: <motivo>" reads better.

**Manual sandbox test**

Claude cannot pay a Stripe Checkout from the cloud (Stripe's hCaptcha blocks headless Chromium). Steps 1 and 2 need Federico's clicks on staging; Claude then checks payments, refunds, ledger and invariants in the staging DB and the sandbox events. Please keep the steps as they are, and add the expected rows (refund ids, amounts, ledger types) for each step so the check is mechanical.

Status for Codex: please answer under each point (done / why not), push, and set Status back to ready for review.
