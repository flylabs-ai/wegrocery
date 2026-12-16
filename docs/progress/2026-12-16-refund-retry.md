## Status
in progress

## Plan
Route failures by active admin membership. Retry rejected requests in Cassa with Stripe reconciliation and an audited attempt key. Cap order balance collection at outstanding debt and refund excess on both paths. Combine the open order receipt and refund notice. Cover money invariants, integration tests, translations and release notes.

## Done
69fe23b — Approved scope including open orders. Use settlement for open excess with a deterministic excess_ refund ID.

a35280e — Implemented recipient selection, guarded retry and Stripe reconciliation.

Added Cassa UI, four locales, recipient and concurrent retry tests.

## Tests
Local type check passed for retry changes. Full validation in progress.

### Manual Stripe sandbox review on staging

Use a staging deployment of this branch with test webhooks, test mode and synthetic accounts only. Enable per-order payments, wallet debt collection and SEPA. Use separate members with zero starting balances for each run. Keep Cassa and the cycle controls open in a second admin session.

1. Charge a test member €10 in Cassa. Start a €30 order (no fees or deposit). Check that Checkout shows €40. Leave Checkout open, settle the €10 in Cassa, then pay using [Stripe test Visa](https://docs.stripe.com/testing) `4242 4242 4242 4242`, any future expiry and three-digit CVC. Leave the cycle open. Expect a confirmed €30 order, one €10 refund and one confirmation mentioning the €10. Check the wallet stays at zero.
2. Repeat with a fresh member and cycle. Submit the €40 payment using [Stripe delayed-success SEPA](https://docs.stripe.com/payments/sepa-debit/accept-a-payment?payment-ui=stripe-hosted) `DE08370400440532013003`. While processing, use Pay now with the test Visa to cover the order and debt. Close the cycle before SEPA succeeds. Wait for the asynchronous success webhook. Expect one €40 refund against SEPA, no new order, no second balance payment and no extra wallet credit. Check the payment and refund in the sandbox dashboard.
3. Resend the success event from the sandbox dashboard. Check unchanged totals and refund count. If a request is declined before Stripe issues an ID, check Cassa → Retry, verify the audit and only one Stripe refund. Account review is not deterministic in sandbox. The fake Stripe integration tests exercise rejection and reconciliation.


## Open questions
None.

## Review
