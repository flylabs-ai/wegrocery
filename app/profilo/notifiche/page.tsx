import { BackLink } from "@/components/ui/back-link";
import { adminAccess } from "@/lib/auth/access";
import { AppShell } from "@/components/app-shell";
import { NotificationPreferencesForm } from "@/components/notification-preferences-form";
import { PushSettings } from "@/components/push-settings";
import { readPushConsentsAction } from "@/lib/actions/push-consents";
import { t } from "@/lib/i18n";
import { requireUserSession } from "@/lib/auth/session";
import { getNotificationPreferences } from "@/lib/db/queries";
import { FAMILY_CATEGORIES, resolvePreferences } from "@/lib/notifications/categories";
import { HelpLink } from "@/components/guide/help-link";
import type { Metadata } from "next";

export const metadata: Metadata = { title: t.notifications.settings.title };

export default async function NotificationSettingsPage() {
  const session = await requireUserSession();
  const memberId = session.user.memberId!;
  // A family member has their own choices (App, Email, Phone) apart from the account's.
  const personId = session.user.personId ?? memberId;
  const inFamily = personId !== memberId;

  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const [rows, phone] = await Promise.all([
    getNotificationPreferences(personId),
    publicKey ? readPushConsentsAction() : null,
  ]);
  const initial = resolvePreferences(rows);

  return (
    <AppShell email={session.user.email} name={session.user.fullName} admin={adminAccess(session.user)} memberId={memberId} personId={session.user.personId}>
      <div className="mb-4">
        <BackLink href="/profilo">{t.profile.title}</BackLink>
      </div>
      <div className="mb-1 flex items-center gap-2">
        <h1 className="text-title font-black text-foreground">
          {t.notifications.settings.title}
        </h1>
        <HelpLink href="/guida/notifiche#preferenze-notifiche" />
      </div>
      <p className="mb-5 text-[14px] leading-snug text-secondary-foreground">
        {t.notifications.settings.intro}
      </p>

      <NotificationPreferencesForm initial={initial} phone={phone} categories={inFamily ? FAMILY_CATEGORIES : undefined} />
      {publicKey && <PushSettings publicKey={publicKey} />}
    </AppShell>
  );
}
