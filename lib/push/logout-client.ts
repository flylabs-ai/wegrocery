"use client";

import { clearBadge, existingSubscription, takeObservedDevice } from "./device-client";

// Next dispatches Server Actions in sequence. Send the endpoint in the logout
// request itself so it never waits behind a stalled unbind request.
export async function signOutWithDevice(action: (endpoint?: string) => Promise<void>): Promise<void> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let done = false;
  let endpoint: string | undefined;
  async function cleanup() {
    const known = takeObservedDevice();
    // A different tab or push service may have replaced the subscription.
    // A resolved null means it was removed. Only a timeout uses the cache.
    let lookupTimer: ReturnType<typeof setTimeout> | undefined;
    const fresh = existingSubscription(false).catch(() => null);
    const subscription = known ? await Promise.race([
      fresh,
      new Promise<PushSubscription>((resolve) => {
        lookupTimer = setTimeout(() => resolve(known), 750);
      }),
    ]).finally(() => clearTimeout(lookupTimer)) : await fresh;
    if (done) return; // A late lookup could now belong to the next account.
    endpoint = subscription?.endpoint;
    await Promise.allSettled([clearBadge(), subscription?.unsubscribe()]);
  }
  try {
    await Promise.race([
      cleanup(),
      new Promise<void>((resolve) => { timeout = setTimeout(resolve, 3000); }),
    ]);
  } catch {
    // Device cleanup is best effort.
  } finally {
    done = true;
    clearTimeout(timeout);
  }
  await action(endpoint);
}
