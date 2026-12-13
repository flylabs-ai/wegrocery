"use client";

import { clearBadge, existingSubscription } from "./device-client";

// Next dispatches Server Actions in sequence. Send the endpoint in the logout
// request itself so it never waits behind a stalled unbind request.
export async function signOutWithDevice(action: (endpoint?: string) => Promise<void>): Promise<void> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let done = false;
  let endpoint: string | undefined;
  async function cleanup() {
    const subscription = await existingSubscription().catch(() => null);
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
