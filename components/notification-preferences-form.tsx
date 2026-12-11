"use client";

import { useState, useTransition } from "react";
import { toast } from "@/components/app-ui/toast";
import { t } from "@/lib/i18n";
import { updateNotificationPreference } from "@/lib/actions/notifications";
import { writePushConsentAction } from "@/lib/actions/push-consents";
import { Checkbox } from "@/components/ui/checkbox";
import {
  NOTIFICATION_CATEGORIES,
  type ChannelPrefs,
  type NotificationCategory,
} from "@/lib/notifications/categories";

type Props = {
  initial: Record<NotificationCategory, ChannelPrefs>;
  /** The "Telefono" choice per group; absent when this installation has no push channel. */
  phone?: Record<NotificationCategory, boolean> | null;
  /** The groups to show, in order; all of them by default. */
  categories?: readonly NotificationCategory[];
};

// Per-category channel toggles. State is optimistic: we flip the checkbox
// immediately, persist in the background, and roll back only if the server
// action reports an error. Each toggle sends the whole (app, email) pair so
// the upsert writes a complete row.
export function NotificationPreferencesForm({ initial, phone: initialPhone = null, categories = NOTIFICATION_CATEGORIES }: Props) {
  const [prefs, setPrefs] = useState<Record<NotificationCategory, ChannelPrefs>>(initial);
  const [phone, setPhone] = useState(initialPhone);
  const [isPending, startTransition] = useTransition();

  function togglePhone(category: NotificationCategory, value: boolean) {
    if (!phone) return;
    const previous = phone[category];
    setPhone({ ...phone, [category]: value });
    startTransition(async () => {
      const result = await writePushConsentAction(category, value).catch(() => ({ ok: false }));
      if (!result.ok) {
        setPhone((p) => (p ? { ...p, [category]: previous } : p));
        toast.error(t.notifications.push.consentError);
      } else {
        toast.success(t.notifications.settings.saved);
      }
    });
  }

  function toggle(category: NotificationCategory, channel: "app" | "email", value: boolean) {
    const previous = prefs[category];
    const next: ChannelPrefs = { ...previous, [channel]: value };
    setPrefs((p) => ({ ...p, [category]: next }));
    startTransition(async () => {
      const result = await updateNotificationPreference({
        category,
        appEnabled: next.app,
        emailEnabled: next.email,
      });
      if ("error" in result) {
        setPrefs((p) => ({ ...p, [category]: previous }));
        toast.error(result.error);
      } else {
        toast.success(t.notifications.settings.saved);
      }
    });
  }

  return (
    <>
    <div className="overflow-hidden rounded-card border border-border bg-card shadow-card">
      {categories.map((category, i) => {
        const cfg = t.notifications.settings.categories[category];
        const p = prefs[category];
        const hint = "text-[12px] leading-snug text-secondary-foreground";
        return (
          <div
            key={category}
            className={`px-4 py-3.5 ${i < categories.length - 1 ? "border-b border-border" : ""}`}
          >
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <div className="text-[14px] font-bold text-foreground">{cfg.label}</div>
                {/* With three columns the text is too narrow on a phone: it goes below, full width. */}
                <div className={`mt-0.75 ${hint} ${phone ? "hidden sm:block" : ""}`}>{cfg.hint}</div>
              </div>
              <div className="flex shrink-0 gap-1">
                <ChannelToggle
                  label={t.notifications.settings.channelApp}
                  checked={p.app}
                  disabled={isPending}
                  onChange={(v) => toggle(category, "app", v)}
                />
                <ChannelToggle
                  label={t.notifications.settings.channelEmail}
                  checked={p.email}
                  disabled={isPending}
                  onChange={(v) => toggle(category, "email", v)}
                />
                {phone && (
                  <ChannelToggle
                    label={t.notifications.settings.channelPhone}
                    checked={phone[category] && p.app}
                    disabled={isPending || !p.app}
                    onChange={(v) => togglePhone(category, v)}
                  />
                )}
              </div>
            </div>
            {phone && <div className={`mt-1 sm:hidden ${hint}`}>{cfg.hint}</div>}
          </div>
        );
      })}
    </div>
    {phone && <p className="mt-2 text-[12px] leading-snug text-secondary-foreground">{t.notifications.settings.phoneHint}</p>}
    </>
  );
}

function ChannelToggle({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex min-w-[52px] cursor-pointer flex-col items-center gap-1 py-1">
      <span className="font-mono text-label font-bold uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
      {/* A smaller box than a form field: three of them sit side by side on a phone.
          The whole label (about 50 px tall) is still the tap target. */}
      <Checkbox
        className="min-h-7 min-w-7 pointer-coarse:min-h-7 pointer-coarse:min-w-7"
        checked={checked}
        disabled={disabled}
        onCheckedChange={(checked) => onChange(checked)}
      />
    </label>
  );
}
