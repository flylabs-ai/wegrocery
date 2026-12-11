import { categoryForType } from "@/lib/notifications/categories";
import { getBrand } from "@/lib/brand/get-brand";
import { t } from "@/lib/i18n";
import { formatDeadlineLong } from "@/lib/i18n/deadline";

export type PushPayload = {
  title: string;
  body: string;
  url: string;
  tag?: string;
  badge?: number;
  schemaVersion: 1;
  eventId?: string;
};

const MAX_PUSH_PAYLOAD_BYTES = 3 * 1024;

export function serializePushPayload(payload: PushPayload): string {
  const serialized = JSON.stringify(payload);
  if (Buffer.byteLength(serialized) > MAX_PUSH_PAYLOAD_BYTES) throw new RangeError("Push payload exceeds 3 KB");
  return serialized;
}

export async function draftReminderPayload({ cycleId, closeAt, eventKey }: {
  cycleId: string;
  closeAt: Date | string;
  eventKey: string;
}): Promise<PushPayload> {
  const brand = await getBrand();
  const payload: PushPayload = {
    title: brand.shortName,
    body: t.pwa.draftReminder(formatDeadlineLong(closeAt)),
    url: `/ordine?${new URLSearchParams({ cycleId })}`,
    tag: eventKey,
    schemaVersion: 1,
  };
  serializePushPayload(payload);
  return payload;
}

// A path of this app, or the notifications page: the worker opens only
// internal paths and a stored href is never trusted blindly.
function internalPath(href: string | null): string {
  return href && href.length <= 500 && href.startsWith("/") && !href.startsWith("//") && !href.includes("\\") ? href : "/notifiche";
}

// The phone copy of an in-app notice. Everything that moves money stays
// generic on a locked screen (no amounts, no names): the notice itself is
// one tap away in the app. The other groups carry the notice title, which
// has no amounts.
export async function notificationPushPayload({ eventKey, type, title, href }: {
  eventKey: string;
  type: string;
  title: string;
  href: string | null;
}): Promise<PushPayload> {
  const brand = await getBrand();
  const payload: PushPayload = {
    title: brand.shortName,
    body: categoryForType(type) === "payments" ? t.pwa.paymentNews : title.slice(0, 160),
    url: internalPath(href),
    tag: eventKey,
    schemaVersion: 1,
  };
  serializePushPayload(payload);
  return payload;
}

export async function testPushPayload(eventKey: string): Promise<PushPayload> {
  const brand = await getBrand();
  const payload: PushPayload = { title: brand.shortName, body: t.pwa.testPush, url: "/profilo/notifiche", tag: eventKey, schemaVersion: 1 };
  serializePushPayload(payload);
  return payload;
}
