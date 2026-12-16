## Status
ready for review

## Plan
Route failures by active admin membership. Retry rejected requests in Cassa with Stripe reconciliation and an audited attempt key. Cap order balance collection at outstanding debt and refund excess on both paths. Combine the open order receipt and refund notice. Cover money invariants, integration tests, translations and release notes.

## Done
69fe23b — Approved scope including open orders. Use `settlement` for open excess with a deterministic `excess_` refund ID.

a35280e — Implemented recipient selection, guarded retry and Stripe reconciliation.

Added Cassa UI, four locales, recipient and concurrent retry tests.

9d76b33 — Capped both order paths, tested the invariant and added sandbox steps.

ffcb136 — Restricted third-party notices to in-app delivery, checked remaining refundable funds and added timeout coverage.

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
