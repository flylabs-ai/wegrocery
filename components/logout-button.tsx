"use client";

import { signOutWithDevice } from "@/lib/push/logout-client";

import { t } from "@/lib/i18n";
import { confirm } from "@/components/app-ui/confirm";

type Props = {
  action: (endpoint?: string) => Promise<void>;
  /** The group's name as the admins set it (getBrand), for the question. */
  appName: string;
};

// The last row of the Profile page (app/profilo), away from the header's
// bell so it is not tapped by mistake; asks before signing out.
export function LogoutButton({ action, appName }: Props) {
  async function handleClick() {
    const ok = await confirm({
      title: t.logout.confirmTitle,
      message: t.logout.confirmMessage(appName),
      confirmLabel: t.logout.confirmButton,
      cancelLabel: t.common.cancel,
    });
    if (ok) await signOutWithDevice(action);
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      className="flex min-h-[52px] w-full items-center rounded-card border border-border bg-card px-4 py-3 text-left text-[14px] font-bold text-destructive shadow-card transition-colors hover:bg-danger-bg"
    >
      {t.logout.confirmButton}
    </button>
  );
}
