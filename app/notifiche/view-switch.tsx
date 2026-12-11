"use client";

import Link from "next/link";
import { rememberNotificationView } from "@/lib/actions/notifications";
import { t } from "@/lib/i18n";

// By date or by cycle. The choice is in the address (so the page is the same
// for the server) and remembered in a cookie for the next visit.
export function ViewSwitch({ view }: { view: "date" | "cycle" }) {
  const item = (value: "date" | "cycle", label: string) => (
    <Link
      href={value === "cycle" ? "/notifiche?vista=ciclo" : "/notifiche?vista=data"}
      replace
      onClick={() => void rememberNotificationView(value).catch(() => {})}
      aria-current={view === value ? "true" : undefined}
      className={`inline-flex min-h-11 items-center rounded-full border px-4 text-[13px] font-semibold ${
        view === value ? "border-primary bg-primary text-primary-foreground" : "border-border text-secondary-foreground"
      }`}
    >
      {label}
    </Link>
  );
  return (
    <nav aria-label={t.notifications.view.label} className="mb-4 flex gap-2">
      {item("date", t.notifications.view.byDate)}
      {item("cycle", t.notifications.view.byCycle)}
    </nav>
  );
}
