# Payments: Stripe, card cycles, settlement

Part of [AGENTS.md](../../AGENTS.md). Read it before touching Checkout, webhooks, refunds, card cycles or the settlement.

## Online top-ups (Stripe)

- Optional per deploy (`STRIPE_SECRET_KEY` + `STRIPE_WEBHOOK_SECRET`) and
  switchable in admin → Impostazioni: `/ricarica` offers online top-ups only
  when both hold, and the bank details only when that channel is on (holder
  and IBAN from the settings, `brand.bankTransfer` until an admin saves; with
  no channel at all, an "ask the treasurer" line). `resolveStripeKey`
  (`lib/payments/config.ts`) accepts live keys only on a real production deploy
  and test keys everywhere else, demo included. A restricted key (`rk_*`)
  needs Checkout Sessions: Write, PaymentIntents: Read and, since 1.15.0,
  Refunds: Read (`charge.refunded` re-lists the charge's refunds); without it
  every `charge.refunded` answers 500.
- **In-app connection** (migration 0035, table `stripe_connection`, one row):
  without `STRIPE_SECRET_KEY` an admin connects the group's own account from
  Impostazioni → Collegamento a Stripe (`components/admin/stripe-connection-card.tsx`,
  also in the setup wizard's payments step) by pasting a restricted key
  (Checkout Sessions write, PaymentIntents read, Refunds write, Webhook
  Endpoints write). `adminConnectStripe` (`lib/actions/admin-stripe.ts`, pure
  rules in `lib/payments/stripe-connect.ts`) checks mode and permissions with
  list calls, replaces endpoints with exactly our URL, creates the webhook
  endpoint (`REQUIRED_STRIPE_EVENTS`, SDK API version) and stores key and
  endpoint secret sealed with AES-256-GCM under a key derived from
  `AUTH_SECRET` (`lib/payments/stripe-secret-box.ts`): rotating `AUTH_SECRET`
  makes them unreadable and the card asks to reconnect. Disconnect (and
  replacing a working connection) is refused while a checkout of the last 3
  days is pending, a refund is requested/pending or a per_order cycle is
  running or unsettled. **The env always wins**: everything reads
  `getStripeCredentials()` (`lib/payments/stripe-credentials.ts`: env, else
  the row, same live/test policy via `applyStripeKeyPolicy`; per-request plus
  30 s module cache, a missing table = not connected), and with
  `STRIPE_SECRET_KEY` set it never queries the database. `getStripe()` is
  async; refusals for the demo (`DEMO_MODE`), where every visitor is an admin.
- Flow: `startOnlineTopup` (`lib/actions/topup.ts`) validates the amount
  (0,50-300 €; 0,50 is Stripe's EUR minimum charge), inserts a `pending` payment and opens a hosted Checkout Session
  (idempotency key = paymentId, 30 min expiry) whose success/cancel URLs point
  back at the deploy the member is on. `/ricarica` only displays the payment
  row's status; **only the signed webhook credits**.
- Webhook `app/api/stripe/webhook/route.ts`, excluded from the auth
  proxy, goes through FlyLabs Kit `pagamenti` 1.0 (`lib/payments/shared/`,
  adapter `lib/payments/webhook-receive.ts`): it verifies the signature on the
  raw body, rejects events whose `livemode` differs from the key's and claims
  the event id in `stripe_events` (migration 0056): a processed id answers 200
  without running the handlers, one still running 409, a failure releases it
  for Stripe's retry (500). Only fixed codes go in `stripe_events.error`; the
  handler error is logged with the event id and type. `lib/payments/webhook.ts` maps events
  (`planWebhookAction`, pure) and applies each as ONE SQL statement: a guarded
  `UPDATE payments ... WHERE status = 'pending'` feeding the ledger `INSERT`,
  so a replayed or concurrent event writes nothing. An amount/currency
  mismatch is not credited: it is logged and audited as `stripe_topup_mismatch`.
- **Refunds** (table `refunds`, since 1.15.0): one idempotent entry point,
  `upsertStripeRefund` (`lib/payments/refund-store.ts`), fed by the
  `refund.created` / `refund.updated` / `refund.failed` events and by
  `charge.refunded`, which re-lists the charge's refunds as a safety net. It
  finds the row by Stripe id, then by `metadata.refundId`, then adopts an
  imported pre-1.15.0 row of the same payment and amount; otherwise it
  creates one (`reason = 'dashboard'`). Transitions are pure
  (`planRefundTransition`, `lib/payments/refunds.ts`) and written as one
  guarded statement: the first `pending` / `succeeded` posts the negative
  `correction`, a `failed` / `canceled` after that posts `refund_failed` (+)
  and notifies the member and every admin (return it by bank transfer), and
  `payments.refunded_cents` moves with the ledger row. A refund that arrives
  before its credit answers 500 so Stripe retries it. The endpoint must
  subscribe to the three `refund.*` events: without them `charge.refunded`
  still records refunds, but not their failures.
- **Pay-per-order:** with `app_settings.payment_mode = 'per_order'` a cycle created then keeps `order_cycles.payment_mode = 'per_order'` for life and carries a handling fee (`handling_fee_type` percent | fixed, `handling_fee_value`, default the last cycle's, 10% the first time). The member confirms by paying: `startOrderPayment` (`lib/actions/order-payment.ts`) prices the lines from the DB, computes products + fixed shipping + fee minus what the cycle's payments already cover (`orderPaymentAmount`, `lib/payments/order-payment.ts`; below 0,50 € it charges 0,50, above 1.000 € it refuses), and either confirms at once (`confirmOrderWithoutPayment`, guarded on the coverage) or expires the member's open Checkouts on the cycle and opens a new one (`payments.kind = 'order'`, `cycle_id`, `order_snapshot`). The webhook (`applyOrderCredit`, `lib/payments/order-credit.ts`) writes the order from the snapshot and credits `order_payment` (+) in one batch that locks the cycle like the close; if the cycle closed or a paid product left it, the payment is credited and refunded in full (`late_<paymentId>`). `cancelOrder` deletes the order and asks for `cancel_<paymentId>` refunds. App-requested refunds are rows in `requested`, sent by `sendRequestedRefund` (`lib/payments/refund-request.ts`) with the refund id as idempotency key; an unreachable Stripe leaves them `requested` and Cassa offers "Retry the refunds". `saveOrder` and `startOnlineTopup` refuse on pay-per-order, except `saveOrder` for a member with `pays_offline` (no balance limits; Cassa records the money).
- **Card cycles in a wallet group:** the group's mode is the default of a new cycle; a wallet group may also create a single `per_order` cycle (`resolveNewCycleMode` / `cardCyclesSelectable`, `lib/payments/cycle-mode.ts`: a usable Stripe key and EUR, online top-ups may stay off). Every per-cycle rule above applies; checks read `cycle.paymentMode`, never the group's mode, except the amount-due block in `startOrderPayment` (per_order groups only). The wallet balance members see and spend is `getWalletBalance` (`lib/payments/balance-due.ts`): the consolidated balance, so card money on a cycle not settled stays out of it (plain sum for `pays_offline`); card cycles' orders are left out of the credit limit's pending orders. After the settlement what is left (a credit or a debt) joins the wallet. Admin lists (Cassa, Soci) still show the plain sum.
- **New cycle defaults** (migration 0043, `lib/payments/new-cycle-defaults.ts`): `app_settings.new_cycle_payment_mode` (NULL = the group's) makes Carta the preselected mode of "Nuovo ciclo" in a wallet group (`defaultNewCycleMode`, only while `cardCyclesSelectable`), changeable with cycles running since each cycle keeps its own mode; Impostazioni shows it with `card_cycles_enabled` as one three-way choice (`newCyclePaymentChoice`). `app_settings.new_cycle_defaults` (jsonb, per mode: shipping mode and amount, fee) is what the form starts from; a fee not set falls back to the last one of that mode (`startingFee`). Impostazioni → Pagamenti is in sections: Nuovi cicli, Carta (Stripe), Bonifico, Borsellino, Avanzate (the group's mode, `PaymentModeCard`).
- **Wallet in card payments** (`app_settings.card_settles_wallet`, off by default, Impostazioni → Saldo del borsellino nei pagamenti con carta; migration 0042): a card payment also settles the wallet. `getWalletOffset` (`lib/payments/balance-due.ts`) gives the debt (a negative consolidated balance, all of it) or the credit (the balance minus the member's orders on open wallet cycles), and `orderPaymentAmount` adds the debt to any payment (`balanceCents`, stored on `payments.balance_cents`, its own Checkout line) or takes the credit first (`walletCreditCents`, in the snapshot; less of it when the rest would be under Stripe's 0,50). After credit, `payments.balance_cents` is the debt actually paid. When it drops, `order_snapshot.checkoutBalanceCents` preserves the original quote. Riprova is not offered, and is refused, for a refund whose cycle was settled at or after the rejection (the settlement already booked that money: a retry would pay it twice). An open order returns the excess as `excess_<paymentId>` (logical `balance_excess`, stored as `settlement` under the 0020 CHECK). The webhook books `order_payment` = amount − `balance_cents` on the cycle, the debt as `balance_payment` rows via `balanceDueParts` (never on that cycle), and the credit as a `wallet_transfer` pair (`lib/payments/wallet-transfer.ts`) capped by what the wallet still holds then; `confirmOrderWithoutPayment` moves the credit when it covers the order alone (guarded). The cycle's `wallet_transfer` counts in the coverage. Card refunds (cancel, late, settlement, `cardRefundableCentsSql`) never exceed a payment's order part (`orderPartCents`); a cancel moves the credit back at once; a dashboard refund beyond the order part is booked outside the cycle. Nightly checks `order_payment_split`, `order_refund_cap`, `wallet_transfer_pairs`. In a per_order group the switch replaces the "amount due first" block.
- **Weighing deposit** (migration 0045, `order_cycles.weighing_deposit_pct`, card cycles only, 0 < pct <= 25, NULL = none): `weighingDepositCents` (`lib/payments/order-payment.ts`, the percent-fee rounding) on the products only, part of `requiredCents` as `depositCents` and its own Checkout line. It is plain `order_payment` money on the cycle: no ledger type of its own; the settlement refunds by card what the weighing left (net > 0), and with `card_settles_wallet` anything beyond it is carried. Set per cycle in the cycle form while the cycle is open (`parseWeighingDeposit`), default in `new_cycle_defaults.per_order.depositPct` (Impostazioni → Nuovi cicli). Products sold by weight are not marked in the data, so it applies to the whole order: the admin turns it on for the cycles that need it.
- **Settlement (Chiudi i conti):** `lib/payments/settlement.ts` (pure plan per member: card refunds newest payment first, amount due from 0,50 €, write-off below unless `card_settles_wallet` is on, which carries every shortfall to the next card payment, offline members left out) and `settlement-store.ts` (`previewSettlement`, `settleCycle`: one guarded batch with `settle_<pid>_<n>` refund requests, write-offs and `settled_at`, then the Stripe calls within 240 s; rerunning is safe; `getSettlementStatus` for Admin → Ciclo). Money beyond the card payments is given back in Cassa, outside the cycle.
- **Amount due (Da saldare):** the consolidated balance (`lib/payments/balance-due.ts`) leaves out per_order cycles running or not settled. Below −0,50 € Home and `/ricarica` show "Paga ora": `startBalancePayment` (`lib/actions/balance-payment.ts`) opens a `kind = 'balance'` Checkout whose `order_snapshot.parts` splits the amount over the settled cycles that owe, oldest first, the rest outside cycles; the webhook (`applyBalanceCredit`) books one `balance_payment` (+) per part. `startOrderPayment` refuses a new payment while an amount is due.
- **Mode switch:** `adminChangePaymentMode` (`lib/actions/admin-settings.ts`, rules in `lib/payments/mode-change.ts`): no cycle running, every per_order cycle with money settled, pay-per-order only in EUR with a usable Stripe key; one guarded batch with an audit holding the balances.
- Ledger rows with a `payment_id` cannot be edited or deleted from Cassa (they show as online; `method` stays NULL).
- Staging (Vercel Authentication on): the Stripe sandbox endpoint URL needs
  `?x-vercel-protection-bypass=<Protection Bypass for Automation secret>`.
- Disputes are not handled automatically yet: Stripe emails the account owner,
  the admin records a `correction` by hand.

## Checks on staging

**Stripe on staging**: `scripts/stripe-staging-check.mjs` runs real sandbox refunds against the staging deploy; it refuses live keys and any database other than `STAGING_DB_HOST`. `scripts/stripe-deposit-check.mts` (run with tsx) does the same for the weighing deposit: two fake members pay a fake card cycle through real sandbox Checkouts, then the close, weighed actuals and `settleCycle` (a card refund for one, an amount due for the other); `cleanup` removes every fake row. The events the webhook endpoint must subscribe to are `REQUIRED_STRIPE_EVENTS` (`lib/payments/config.ts`).
