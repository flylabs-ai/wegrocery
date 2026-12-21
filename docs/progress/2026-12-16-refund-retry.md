## Status
ready for review

## Plan
Route failures by active admin membership. Retry rejected requests in Cassa with Stripe reconciliation and an audited attempt key. Cap order balance collection at outstanding debt and refund excess on both paths. Combine the open order receipt and refund notice. Cover money invariants, integration tests, translations and release notes.

## Done
e9addee — Follow-up after sandbox review: the Checkout return notice distinguishes a late payment, an accepted excess refund and other refunds. No payment or ledger writes changed.

69fe23b — Approved scope including open orders. Use `settlement` for open excess with a deterministic `excess_` refund ID.

a35280e — Implemented recipient selection, guarded retry and Stripe reconciliation.

Added Cassa UI, four locales, recipient and concurrent retry tests.

9d76b33 — Capped both order paths, tested the invariant and added sandbox steps.

ffcb136 — Restricted third-party notices to in-app delivery, checked remaining refundable funds and added timeout coverage.

57559a8 — Addressed review 855bc99. We serialized retry with settlement, separated excess accounting, updated the receipt, retry feedback and payment documentation. Added settlement and pending acceptance regressions.

## Tests
Checkout return follow-up (e9addee): the first Neon run exposed an incorrect session ID in the settlement test. The regression now reads the Checkout session stored by the fixture. The production query is unchanged.

Local checks: `git diff --check`, `npx tsc --noEmit`, `npm run lint` and `npx vitest run --maxWorkers=3` passed (2,044 unit tests). Neon CI covers the late refund, the accepted excess amount, an unrelated partial settlement and session ownership. In sandbox step 1, check that the green order notice confirms payment and mentions €10 without saying the entire payment is being returned.

On 57559a8, `npx tsc --noEmit`, `npm run lint`, `git diff --check` and `npx vitest run --maxWorkers=3` passed (217 files, 2,044 tests). [PR checks](https://github.com/flylabs-ai/wegrocery/pull/566/checks) run the Neon regressions for a stale retry after settlement, separate settlement numbering and a pending refund receipt. Federico runs Checkout manually.

On 9d76b33, `npx tsc --noEmit`, `npm run lint` and `npx vitest run` passed (2,044 unit tests). [PR #566](https://github.com/flylabs-ai/wegrocery/pull/566) checks run on each push. After the retry hardening, typecheck and lint passed. The admin guide import walk timed out once locally. `npx vitest run --maxWorkers=3` passed all 2,044 tests with the original timeout.

### Manual Stripe sandbox review on staging

Federico completes Checkout manually. Use a staging deployment of this branch with test webhooks, test mode and synthetic accounts only. Enable per-order payments, wallet debt collection and SEPA. Use separate members with zero starting balances for each run. Keep Cassa and the cycle controls open in a second admin session.

1. Charge a test member €10 in Cassa. Start a €30 order (no fees or deposit). Check that Checkout shows €40. Leave Checkout open, settle the €10 in Cassa, then pay using [Stripe test Visa](https://docs.stripe.com/testing) `4242 4242 4242 4242`, any future expiry and three-digit CVC. Leave the cycle open. Expect a confirmed €30 order, one €10 refund and one confirmation mentioning the €10. Check the wallet stays at zero.

   **Expected rows after acceptance** (payment and refund amounts in cents, ledger in EUR). Let A be the card payment ID. Use a €10 manual charge and a €10 top-up in Cassa.

   - One payment A, `amount_cents=4000`, `balance_cents=0`, `order_snapshot.checkoutBalanceCents=1000`, `refunded_cents=1000`, `partially_refunded`.
   - One refund `excess_<A>`, `payment_id=A`, 1000, stored reason `settlement` (logical `balance_excess`), pending or succeeded, one Stripe ID.
   - Ledger outside the cycle: `manual_charge` −10 and `topup` +10. On the cycle: `order_payment` +40 for A and `order_refund` −10 referencing `excess_<A>`. No `balance_payment` for A. One `order_paid` mentioning €30 and €10, zero `order_refund_sent` for this refund.

2. Repeat with a fresh member and cycle. Submit the €40 payment using [Stripe delayed-success SEPA](https://docs.stripe.com/payments/sepa-debit/accept-a-payment?payment-ui=stripe-hosted) `DE08370400440532013003`. While processing, use Pay now with the test Visa to cover the order and debt. Close the cycle before SEPA succeeds. Wait for the asynchronous success webhook. Expect one €40 refund against SEPA, no new order, no second balance payment and no extra wallet credit. Check the payment and refund in the sandbox dashboard.

   **Expected rows after acceptance**. Let B be the original SEPA payment ID and C the new card payment ID. Start with `manual_charge` −10 only. Do not top up this time.

   - C: 4000, `balance_cents=1000`, `refunded_cents=0`, succeeded. No refund for C. Ledger for C: `order_payment` +30 on the cycle and `balance_payment` +10 outside the cycle. Closing adds one `order_charge` −30.
   - B: 4000, `balance_cents=0`, `order_snapshot.checkoutBalanceCents=1000`, `refunded_cents=4000`, refunded. One refund `late_<B>`, 4000, `late_payment`, pending or succeeded, one Stripe ID. Ledger for B: `order_payment` +40 and `order_refund` −40 on the cycle, no `balance_payment`. Net wallet and cycle both zero.

3. Resend the success event from the sandbox dashboard. Check unchanged totals and refund count. If a request is declined before Stripe issues an ID, check Cassa → Retry, verify the audit and only one Stripe refund. Account review is not deterministic in sandbox. The fake Stripe integration tests exercise rejection and reconciliation.

   **Expected rows**. Replay adds zero payments, refunds or ledger rows. For a rejection before acceptance, the same `excess_<A>` (1000) or `late_<B>` (4000) is failed with no Stripe ID, zero refunded cents and no `order_refund` yet. Before settlement a successful retry adds one `refund_retry` and one `refund_retry_result` with the same attempt ID, updates that refund and posts exactly one debit as above. If settlement followed rejection, the row disappears from Retry and a stale click adds no debit, attempt or Stripe refund.


### Accounting checks
The order payment records the gross amount less debt actually paid. The original debt quote remains in the snapshot when reduced. The refund debit offsets the excess on the same cycle only after Stripe accepts it. Check both the original split invariant and `order_balance_refund`. A declined request has no refund debit. Check for any previous manual payout before retrying.

## Open questions
None.

## Review

### Claude, 2026-12-16 (review of ffcb136)

Overall: the scope matches the approved plan, the retry reconciliation (full `refunds.list` pagination, per-attempt idempotency key, atomic claim from `failed` to `requested`, audit of every attempt) is solid. Four points to change before merge, two nits.

**Must fix**

1. **Retry after settlement can refund twice.** `settlement-store.ts` treats a payment with a `failed` refund as "no card refund again, the rest goes back from Cassa". If an admin runs Chiudi i conti while a `late_` or `excess_` refund is `failed`, the settlement books that money elsewhere (Cassa / wallet), and a later Riprova sends the same money to the card. Production example redacted. Fix: `retryable` must exclude refunds whose cycle has `settled_at` later than the refund's failure (or settlement must leave failed `late_`/`excess_` amounts untouched and say so). Add an integration test: failed `excess_` refund, settle the cycle, Riprova returns `skipped` and no Stripe call.

   **Codex —** Done. The list and the guarded claim exclude settlement at or after rejection. Retry locks the cycle before checking again. The integration test settles a failed excess and checks skipped, zero list/create calls and no debit.

2. **`sent` in the order notice is too strict.** `afterCredit` says "Restano da rimborsare" unless the refund row is already `succeeded`. Card refunds are often `pending` for a while and SEPA refunds always are, so the member is told the money is still to be refunded when Stripe has accepted it. Use the outcome of `sendRequestedRefund` (`"sent"` = accepted) instead of re-reading the status.

   **Codex —** Done. The combined receipt uses the send result. The test leaves Stripe pending and checks the accepted wording.

3. **The order notice drops what was confirmed.** With an excess the body becomes only "Ordine confermato. Abbiamo restituito X di saldo già pagato." and no longer says how much the order was paid. Keep the order amount: e.g. "Ordine confermato: pagati Y. Ti restituiamo X di saldo che avevi già pagato." (4 languages).

   **Codex —** Done. Both amounts appear in the single receipt in IT, EN, ES and FR, including when a refund is still outstanding.

4. **`excess_` reuses reason `settlement`.** The settlement code names its own refunds by counting rows with `reason = 'settlement'` per payment and sums refunds per payment in several places. Check that an `excess_` row cannot be mistaken for a settlement refund (numbering, `refunds_pending`, `refund_failed` status of the cycle). If any of these read it, use a distinct reason (e.g. `balance_excess`, it is a text column, no migration) and add it to `RefundNoteKind`/notes.

   **Codex —** Done with a storage adjustment. Migration 0020 and the Drizzle CHECK reject a fifth reason. The exact excess ID maps to logical balance_excess and a dedicated ledger note. Settlement numbering, dispatch, pending and failed flags and mode switching exclude it. Money totals still include every reservation and debit. A regression checks the first settlement ID and amount.


**Nits**

- `creditSql` now rewrites `payments.balance_cents` to the collected part and keeps the quote in `order_snapshot.checkoutBalanceCents`. Fine, but write it in the AGENTS.md payments section so the next reader knows `balance_cents` is "debt actually paid", not "debt quoted".

   **Codex —** Done. AGENTS.md documents the collected debt and preserved quote.

- The single-refund Riprova toast reuses the plural "pending refunds" sentence; a short "Rimborso inviato" / "Ancora rifiutato: <motivo>" reads better.

   **Codex —** Done. Dedicated sent, declined with reason, waiting and skipped messages in all four locales.


**Manual sandbox test**

Claude cannot pay a Stripe Checkout from the cloud (Stripe's hCaptcha blocks headless Chromium). Steps 1 and 2 need Federico's clicks on staging; Claude then checks payments, refunds, ledger and invariants in the staging DB and the sandbox events. Please keep the steps as they are, and add the expected rows (refund ids, amounts, ledger types) for each step so the check is mechanical.

   **Codex —** Done. The sandbox steps now list payment IDs, refund IDs, amounts, ledger types, notification counts and replay expectations. Checkout remains manual.


Status for Codex: please answer under each point (done / why not), push, and set Status back to ready for review.

### Claude, 2026-12-16 (second review of 614b25e)

Approved. All four must-fix points and both nits are done as asked, with tests (settled cycle blocks Retry with no Stripe call; pending refund reads as accepted; excess kept out of settlement numbering and status). Keeping the stored reason `settlement` with a logical `balance_excess` mapped from the exact `excess_<payment>` id is fine given the CHECK constraint. CI green (5/5).

Next: Claude squash-merges into `staging`; Federico runs sandbox steps 1 and 2 on gas-staging; Claude checks the expected rows in the staging DB and the invariants. Production only with Federico's ok, in the next release.

### Claude, 2026-12-16 (review of PR #568, e4684fd)

Approved. The Checkout return notice now follows the refund id: `late_<payment>` reads as refunded, an accepted `excess_<payment>` (pending or succeeded) confirms the order and names the returned amount, any other partial refund stays confirmed. Session ownership is checked in the query, texts are in four locales, no payment or ledger writes changed. Tests cover the three cases and the ownership filters. CI green (5/5).

Note, not blocking: an excess refund still `requested` or `failed` falls back to the plain confirmed notice; the member notification already covers that case.

Next: Claude squash-merges into `staging`; production in the next release with Federico's ok.
