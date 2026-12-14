import { getBrand } from "@/lib/brand/get-brand";
import { t } from "@/lib/i18n";
import { formatDeadlineLong } from "@/lib/i18n/deadline";
import { parseInternalPath } from "@/lib/pwa/safe-internal-path";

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

export type DraftReminderPushInput = {
  cycleId: string;
  cycleTitle: string;
  closeAt: Date | string;
  eventKey: string;
  showDetails: boolean;
};

export type NotificationPushInput = {
  eventKey: string;
  title: string;
  body: string;
  cycleTitle: string | null;
  href: string | null;
  showDetails: boolean;
};

export function draftReminderPayload({ cycleId, cycleTitle, closeAt, eventKey, showDetails }: DraftReminderPushInput): Promise<PushPayload> {
  const url = `/ordine?${new URLSearchParams({ cycleId })}`;
  if (!showDetails) return pushPayload(eventKey, url);
  return pushPayload(eventKey, url, {
    title: t.notificationsServer.draftReminderTitle,
    cycleTitle,
    body: t.pwa.draftReminder(formatDeadlineLong(closeAt)),
  });
}

export function notificationPushPayload({ eventKey, title, body, cycleTitle, href, showDetails }: NotificationPushInput): Promise<PushPayload> {
  const url = (href && href.length <= 500 && !href.startsWith("//") ? parseInternalPath(href) : null) ?? "/notifiche";
  return pushPayload(eventKey, url, showDetails ? { title, body, cycleTitle } : undefined);
}

function compactText(text: string, limit: number): string {
  const compact = text.replace(/[ \t\r\n]+/g, " ").trim();
  const chars = Array.from(compact);
  return chars.length <= limit ? compact : chars.slice(0, limit - 1).join("").trimEnd() + "…";
}

async function pushPayload(eventKey: string, url: string, details?: {
  title: string;
  body: string;
  cycleTitle: string | null;
}): Promise<PushPayload> {
  const eventTitle = details?.title.trim();
  const cycleTitle = details?.cycleTitle?.trim();
  const title = eventTitle && cycleTitle && !eventTitle.endsWith(` ${cycleTitle}`)
    ? t.email.titleWithCycle(eventTitle, cycleTitle)
    : eventTitle;
  const payload: PushPayload = {
    title: compactText(title || (await getBrand()).shortName, 125),
    body: compactText(details?.body || t.pwa.privatePush, 220),
    url,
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
