"use client";

import Link from "next/link";
import { markNotificationRead } from "@/lib/actions/notifications";
import { t } from "@/lib/i18n";

// One notification, a plain link: the page opens at once and the row is
// marked read on the way (the action's revalidation updates the bell).
// What happened is the title, the figure or the date one line under it, and
// (listed by date) the cycle it is about as a small label.
export function NotificationRow({
  id,
  href,
  title,
  body,
  time,
  unread,
  cycleLabel,
}: {
  id: string;
  href: string;
  title: string;
  body: string;
  time: string;
  unread: boolean;
  cycleLabel?: string | null;
}) {
  return (
    <Link
      href={href}
      onClick={() => {
        if (unread) void markNotificationRead(id).catch(() => {});
      }}
      className="flex w-full items-start gap-3 px-4 py-3.5 text-left hover:bg-tint/[0.02]"
    >
      <span aria-hidden className={`mt-2 h-2 w-2 shrink-0 rounded-full ${unread ? "bg-primary" : "bg-transparent"}`} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-3">
          <span className={`text-[15px] leading-snug ${unread ? "font-bold text-foreground" : "font-semibold text-secondary-foreground"}`}>
            {unread && <span className="sr-only">{t.notifications.unreadLabel}: </span>}
            {title}
          </span>
          <span className="shrink-0 text-label tabular-nums text-muted-foreground">{time}</span>
        </span>
        <span className="mt-0.5 block text-[14px] leading-snug text-foreground">{body}</span>
        {cycleLabel && (
          <span className="mt-1.5 block">
            <span className="inline-block max-w-full truncate rounded-full border border-border bg-background px-2.5 py-0.5 align-top text-label font-semibold text-secondary-foreground">
              {cycleLabel}
            </span>
          </span>
        )}
      </span>
    </Link>
  );
}
