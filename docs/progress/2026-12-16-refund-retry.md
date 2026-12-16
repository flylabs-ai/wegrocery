## Status
in progress

## Plan
Route failures by active admin membership. Retry rejected requests in Cassa with Stripe reconciliation and an audited attempt key. Cap order balance collection at outstanding debt and refund excess on both paths. Combine the open order receipt and refund notice. Cover money invariants, integration tests, translations and release notes.

## Done
69fe23b — Approved scope including open orders. Use settlement for open excess with a deterministic excess_ refund ID.

Implemented recipient selection, guarded retry and Stripe reconciliation.

Added Cassa UI, four locales, recipient and concurrent retry tests.

## Tests
Pending.

## Open questions
None.

## Review
