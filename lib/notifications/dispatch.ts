// Central notification dispatch. Every notification the server emits goes
// through here so channel preferences (in-app / email) are honoured in one
// place instead of being re-checked at each call site.
//
// This is a plain server module (NOT "use server"): it is imported by the
// Server Actions in lib/actions/* and by the cron route. It never throws for
// delivery problems — a failed email must not roll back the caller's DB work.

import { t } from "@/lib/i18n";
import type { EmailSection } from "./email-sections";
import { cycleIdFromHref } from "./cycle-ref";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { auditLog, members, notifications } from "@/lib/db/schema";
import { getBrand } from "@/lib/brand/get-brand";
import { notificationEmail } from "@/lib/email/templates";
import { getAppBaseUrl } from "@/lib/email/base-url";
import { emailIdempotencyKey } from "@/lib/email/idempotency";
import { sendMail, sendMailBatch } from "@/lib/email/resend";
import { memberUnsubscribeHeaders } from "@/lib/email/unsubscribe-config";
import { pushNotices } from "@/lib/push/notification-queue";
import { categoryForType, channelsForType } from "./categories";
import { getResolvedPreferences, type ResolvedPrefs } from "./preferences";

type Db = ReturnType<typeof getDb>;

export { getResolvedPreferences, type ResolvedPrefs } from "./preferences";

function genNotificationId(): string {
  return `not_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

// The people who joined these accounts' families (active, not merged), by
// account. Notices of the family groups go to each of them too, on their own
// channels: dispatch writes one notice and one email per person.
export async function getFamilyRecipients(
  db: Db,
  accountIds: ReadonlyArray<string>,
): Promise<Map<string, { memberId: string; email: string | null }[]>> {
  const unique = [...new Set(accountIds)];
  const result = new Map<string, { memberId: string; email: string | null }[]>();
  if (unique.length === 0) return result;
  const rows = await db
    .select({ memberId: members.memberId, email: members.email, accountId: members.householdOf })
    .from(members)
    .where(and(inArray(members.householdOf, unique), eq(members.active, true), isNull(members.mergedInto)));
  for (const row of rows) {
    if (!row.accountId) continue;
    const list = result.get(row.accountId) ?? [];
    list.push({ memberId: row.memberId, email: row.email });
    result.set(row.accountId, list);
  }
  return result;
}

function isFamilyType(type: string): boolean {
  // Every group: payments, draft reminder, cycles, pickup. Unknown types (admin-only) stay personal.
  return categoryForType(type) !== null;
}

// member_id → email for a set of members. Used by dispatch paths that need to
// email opted-in members but only hold their IDs.
export async function getMemberEmails(
  db: Db,
  memberIds: ReadonlyArray<string>,
): Promise<Map<string, string>> {
  const unique = [...new Set(memberIds)];
  if (unique.length === 0) return new Map();
  const rows = await db
    .select({ memberId: members.memberId, email: members.email })
    .from(members)
    .where(inArray(members.memberId, unique));
  return new Map(rows.map((r) => [r.memberId, r.email]));
}

// In the app the title says what happened and the cycle is a label; the email
// has no label, so its title names the cycle: "Ordine pagato: Verdura dicembre".
function emailTitle(title: string, cycleTitle: string | null | undefined): string {
  return cycleTitle ? t.email.titleWithCycle(title, cycleTitle) : title;
}

export type DispatchInput = {
  memberId: string;
  type: string;
  title: string;
  body: string;
  href?: string | null;
  /** Email only: the key facts boxed above the body ("Nuovo saldo: 12,00 €"). */
  facts?: readonly string[] | null;
  /** Email only: amounts summary and next steps under the body. */
  sections?: readonly EmailSection[] | null;
  /** Email only: a sentence for the email when the one in the app would repeat what its box says. */
  emailBody?: string | null;
  /** The cycle's title: the email's title becomes "Ordine pagato: <cycle>"; in the app the cycle is a label from `cycleId`. */
  cycleTitle?: string | null;
  createdAt?: Date;
  // When provided and the member's email channel is on for this type, an email
  // is sent. Omit to skip the email channel (in-app only).
  memberEmail?: string | null;
};

// Single-member dispatch. Inserts an in-app notification when the app channel
// is on, and sends an email when the email channel is on and `memberEmail` was
// given. Pass `prefs` (from getResolvedPreferences) to skip the per-member
// lookup inside a loop. Email failures are logged, never thrown.
export async function dispatchNotification(
  db: Db,
  input: DispatchInput,
  prefs?: ResolvedPrefs,
): Promise<void> {
  await dispatchOne(db, input, prefs);
  if (!isFamilyType(input.type)) return;
  const relatives = (await getFamilyRecipients(db, [input.memberId])).get(input.memberId) ?? [];
  for (const person of relatives) {
    await dispatchOne(db, { ...input, memberId: person.memberId, memberEmail: input.memberEmail ? person.email : null });
  }
}

async function dispatchOne(
  db: Db,
  input: DispatchInput,
  prefs?: ResolvedPrefs,
): Promise<void> {
  const resolved =
    prefs ?? (await getResolvedPreferences(db, [input.memberId])).get(input.memberId)!;
  const channels = channelsForType(input.type, resolved);

  const createdAt = input.createdAt ?? new Date();
  const notificationId = genNotificationId();
  if (channels.app) {
    await db.insert(notifications).values({
      notificationId,
      memberId: input.memberId,
      role: null,
      type: input.type,
      title: input.title,
      body: input.body,
      href: input.href ?? null,
      cycleId: cycleIdFromHref(input.href),
      readAt: null,
      createdAt,
    });
    // The phone channel follows the app one: the push is the same notice.
    await pushNotices(db, [{ notificationId, memberId: input.memberId, type: input.type }]);
  }

  if (channels.email && input.memberEmail) {
    const { subject, text, heading } = notificationEmail(
      { title: emailTitle(input.title, input.cycleTitle), body: input.emailBody ?? input.body, href: input.href, facts: input.facts, sections: input.sections },
      await getBrand(),
    );
    const headers = memberUnsubscribeHeaders(
      { memberId: input.memberId, category: categoryForType(input.type) },
      getAppBaseUrl(),
      process.env.AUTH_SECRET,
    );
    const result = await sendMail({
      to: input.memberEmail,
      subject,
      text,
      heading,
      ...(headers ? { headers } : {}),
      idempotencyKey: emailIdempotencyKey("notification", notificationId),
    });
    if ("error" in result && result.code !== "daily_cap") console.error("[notifications] email send failed:", result.error);
  }
}

type BodyItem = {
  directOnly?: boolean;
  // Email-only settlement attempts are claimed after family expansion.
  settlementMail?: { cycleId: string; dueCents: number };
  memberId: string;
  email?: string | null;
  title: string;
  body: string;
  href?: string | null;
  /** Email only, see DispatchInput.facts. */
  facts?: readonly string[] | null;
  /** Email only, see DispatchInput.sections. */
  sections?: readonly EmailSection[] | null;
  /** See DispatchInput.emailBody. */
  emailBody?: string | null;
  /** See DispatchInput.cycleTitle. */
  cycleTitle?: string | null;
};

// Batch dispatch with per-member bodies (e.g. cycle close, where each member's
// charge differs). One preference query, one batched app-insert, one batched
// email send — each filtered by the member's channels for `type`.
export async function dispatchWithBodies(
  db: Db,
  items: ReadonlyArray<BodyItem>,
  type: string,
  createdAt: Date = new Date(),
  inAppOnly = false,
): Promise<void> {
  if (items.length === 0) return;
  const prepared = await prepareNotificationBatch(db, items, type, createdAt);
  if (prepared.appRows.length > 0) await db.insert(notifications).values(prepared.appRows);
  if (!inAppOnly) await prepared.deliver();
}

// A transaction can persist app notices alongside the change they describe.
// Phone and email delivery start only after that transaction has committed.
export async function prepareNotificationBatch(
  db: Db,
  items: ReadonlyArray<BodyItem>,
  type: string,
  createdAt: Date,
  deliveryKey: string | Date = createdAt,
) {
  if (isFamilyType(type)) {
    // Each person of a family gets the same notice on their own channels.
    const family = await getFamilyRecipients(db, items.map((i) => i.memberId));
    items = items.flatMap((item) => item.directOnly ? [item] : [
      item,
      ...(family.get(item.memberId) ?? []).map((person) => ({ ...item, memberId: person.memberId, email: item.email ? person.email : null })),
    ]);
  }
  const prefsByMember = await getResolvedPreferences(db, items.map((i) => i.memberId));

  const appRows = items
    .filter((i) => !i.settlementMail && channelsForType(type, prefsByMember.get(i.memberId)!).app)
    .map((i) => ({
      notificationId: genNotificationId(),
      memberId: i.memberId,
      role: null,
      type,
      title: i.title,
      body: i.body,
      href: i.href ?? null,
      cycleId: cycleIdFromHref(i.href),
      readAt: null,
      createdAt,
    }));
  return {
    appRows,
    async deliver() {
      if (appRows.length > 0) {
        await pushNotices(db, appRows.map((row) => ({ notificationId: row.notificationId, memberId: row.memberId, type })));
      }

      const eligible = items.filter((i) => i.email && channelsForType(type, prefsByMember.get(i.memberId)!).email);
      if (!eligible.length) return;
      const identity = await getBrand();
      const claims = eligible.flatMap((item) => {
        if (!item.settlementMail) return [];
        const { cycleId, dueCents } = item.settlementMail;
        return [{
          auditId: emailIdempotencyKey("settlement", cycleId, item.memberId, dueCents),
          entityId: cycleId, entityType: "cycle", action: "settlement_email_attempt",
          userEmail: "system:settlement", createdAt,
        }];
      });
      // One attempt even if app notices are disabled or Resend's retry window has expired.
      const claimed = claims.length
        ? await db.insert(auditLog).values(claims).onConflictDoNothing().returning({ id: auditLog.auditId })
        : [];
      const ids = new Set(claimed.map((row) => row.id));
      const emailItems = eligible
        .filter((item) => !item.settlementMail || ids.delete(emailIdempotencyKey(
          "settlement", item.settlementMail.cycleId, item.memberId, item.settlementMail.dueCents,
        )))
        .map((i) => {
          const { subject, text, heading } = notificationEmail({ title: emailTitle(i.title, i.cycleTitle), body: i.emailBody ?? i.body, href: i.href, facts: i.facts, sections: i.sections }, identity);
          const headers = memberUnsubscribeHeaders(
            { memberId: i.memberId, category: categoryForType(type) },
            getAppBaseUrl(),
            process.env.AUTH_SECRET,
          );
          return { to: i.email as string, subject, text, heading, ...(headers ? { headers } : {}) };
        });
      if (emailItems.length > 0) {
        const result = await sendMailBatch(emailItems, undefined, claimed.length
          ? emailIdempotencyKey("closing", ...claimed.map((row) => row.id).sort())
          : emailIdempotencyKey("notifications", type, deliveryKey));
        if ("error" in result) console.error("[notifications] batch email send failed:", result.error);
      }
    },
  };
}

// Batch dispatch with a single shared body for every member (broadcasts:
// cycle opened, closing reminder). Thin wrapper over dispatchWithBodies.
export async function dispatchToMembers(
  db: Db,
  targets: ReadonlyArray<{ memberId: string; email?: string | null }>,
  message: {
    directOnly?: boolean;
    inAppOnly?: boolean;
    type: string;
    title: string;
    body: string;
    href?: string | null;
    facts?: readonly string[] | null;
    sections?: readonly EmailSection[] | null;
    emailBody?: string | null;
    cycleTitle?: string | null;
  },
  createdAt: Date = new Date(),
): Promise<void> {
  await dispatchWithBodies(
    db,
    targets.map((tgt) => ({
      memberId: tgt.memberId,
      directOnly: message.directOnly,
      email: tgt.email,
      title: message.title,
      body: message.body,
      href: message.href,
      facts: message.facts,
      sections: message.sections,
      cycleTitle: message.cycleTitle,
      emailBody: message.emailBody,
    })),
    message.type,
    createdAt,
    message.inAppOnly,
  );
}
