import { sql } from "drizzle-orm";
import type { getDb } from "@/lib/db/client";
import type { PushPayload } from "./payload";
import type { PushOutcome, PushTarget } from "./transport";

// "Invia una notifica di prova" (Profilo > Notifiche): one test push to each
// device of the signed-in person, sent at once, not through the queue. The
// jobs table records it, and doubles as the limit: one test per person per
// minute (the key holds the minute). Nothing here touches orders, the ledger
// or the notification preferences.

type Db = ReturnType<typeof getDb>;

export type TestSendResult =
  | { ok: true; outcome: "sent" | "simulated" | "failed" }
  | { ok: false; error: "no_device" | "too_soon" };

export type TestSendDeps = {
  send: (target: PushTarget, payload: PushPayload, opts: { ttl: number; topic: string }) => Promise<{ outcome: PushOutcome }>;
  payload: (eventKey: string) => Promise<PushPayload> | PushPayload;
  topic: (eventKey: string) => string;
};

const TEST_TTL_SECONDS = 60;
const FINAL: Partial<Record<PushOutcome, string>> = { accepted: "accepted", simulated: "simulated", expired: "expired" };

export async function sendTestPush(db: Db, personId: string, now: Date, deps: TestSendDeps): Promise<TestSendResult> {
  const eventKey = `push_test:${personId}:${Math.floor(now.getTime() / 60_000)}`;
  // Booked as already claimed, with a short life: the queue never picks it up.
  const claimed = (await db.execute<{ subscription_id: string; endpoint: string; p256dh: string; auth: string }>(sql`
    WITH booked AS (
      INSERT INTO push_deliveries (event_key, subscription_id, status, attempts, not_before, claimed_at, expires_at, created_at, updated_at)
      SELECT ${eventKey}, s.subscription_id, 'sending', 1, ${now}::timestamptz, ${now}::timestamptz,
        ${now}::timestamptz + make_interval(mins => 2), ${now}::timestamptz, ${now}::timestamptz
      FROM push_subscriptions s WHERE s.person_id = ${personId}
      ON CONFLICT (event_key, subscription_id) DO NOTHING
      RETURNING subscription_id
    )
    SELECT s.subscription_id, s.endpoint, s.p256dh, s.auth
    FROM booked JOIN push_subscriptions s ON s.subscription_id = booked.subscription_id
  `)).rows;

  if (claimed.length === 0) {
    const [row] = (await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM push_subscriptions WHERE person_id = ${personId}`)).rows;
    return { ok: false, error: (row?.n ?? 0) === 0 ? "no_device" : "too_soon" };
  }

  const payload = await deps.payload(eventKey);
  const outcomes: PushOutcome[] = [];
  for (const device of claimed) {
    let outcome: PushOutcome = "transient";
    try {
      ({ outcome } = await deps.send(
        { subscriptionId: device.subscription_id, endpoint: device.endpoint, p256dh: device.p256dh, auth: device.auth, personId },
        payload,
        { ttl: TEST_TTL_SECONDS, topic: deps.topic(eventKey) },
      ));
    } catch {
      outcome = "transient";
    }
    outcomes.push(outcome);
    await db.execute(sql`UPDATE push_deliveries SET status = ${FINAL[outcome] ?? "failed"}, updated_at = ${now}::timestamptz
      WHERE event_key = ${eventKey} AND subscription_id = ${device.subscription_id}`);
    // 404/410: the device is gone, as in the queue.
    if (outcome === "expired") {
      await db.execute(sql`DELETE FROM push_subscriptions WHERE subscription_id = ${device.subscription_id} AND endpoint = ${device.endpoint}`);
    }
  }
  if (outcomes.includes("accepted")) return { ok: true, outcome: "sent" };
  return { ok: true, outcome: outcomes.every((outcome) => outcome === "simulated") ? "simulated" : "failed" };
}
