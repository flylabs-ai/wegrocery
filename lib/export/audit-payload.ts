// audit_log.payload_json is free JSON. The Stripe object ids some actions note
// there (webhook endpoints, sessions, refunds) say nothing to the group, so
// the export replaces them; the ones that help to find a payment are in the
// payments and refunds tables.
const STRIPE_ID = /\b(?:sk|rk|pk|whsec|we|pi|cs|re|ch|py|evt|pm|cus|acct|seti|src|txn)_(?:test_|live_)?[A-Za-z0-9]{14,}(?:_secret_[A-Za-z0-9]+)?\b/g;

export const withoutStripeIds = (json: string): string => json.replace(STRIPE_ID, "[stripe]");
