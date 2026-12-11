"use server";

import { requireActiveMember } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { testPushPayload } from "@/lib/push/payload";
import { sendTestPush, type TestSendResult } from "@/lib/push/test-send";
import { pushTopic, sendPush } from "@/lib/push/transport";

/** "Invia una notifica di prova": a test push to the signed-in person's own devices. */
export async function sendTestPushAction(): Promise<TestSendResult | { ok: false; error: "unavailable" }> {
  const { personId } = await requireActiveMember();
  if (!process.env.VAPID_PUBLIC_KEY?.trim()) return { ok: false, error: "unavailable" };
  return sendTestPush(getDb(), personId, new Date(), {
    send: (target, payload, opts) => sendPush(target, payload, opts),
    payload: testPushPayload,
    topic: pushTopic,
  });
}
