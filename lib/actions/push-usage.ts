"use server";

import { ActionError } from "@/lib/action-error";
import { requireActiveMember } from "@/lib/auth/session";
import { INVITE_USAGE_EVENTS, recordUsage, type UsageEvent } from "@/lib/usage/events";

// The only counters a browser may add to.
const CLIENT_EVENTS: readonly UsageEvent[] = ["pwa_launch_standalone", "pwa_launch_browser", "push_opened", ...INVITE_USAGE_EVENTS];

// The service worker bridge sits in the root layout, so it also calls this on
// public pages (/login, /gruppo) for visitors who are not signed in. Those
// launches are not counted, and the refusal stays here instead of reaching
// the runtime logs as an unhandled Server Action error.
export async function recordPushClientUsage(event: unknown): Promise<void> {
  const name = CLIENT_EVENTS.find((allowed) => allowed === event);
  if (!name) return;
  try {
    await requireActiveMember();
  } catch (e) {
    if (e instanceof ActionError) return;
    throw e;
  }
  await recordUsage(name);
}
