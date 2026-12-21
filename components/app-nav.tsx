"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { NavIcon } from "@/components/nav-icon";
import { visibleNavItems } from "@/components/nav-items";
import { AppShell } from "@/components/shell/app-shell";
import type { NavItem } from "@/components/shell/nav";
import { cn, focusClass } from "@/components/ui/cn";
import { ADMIN_GUIDE_HREF, adminHref, adminSectionsFor } from "@/lib/admin/nav";
import { t } from "@/lib/i18n";
import { initials } from "@/components/shell/account";
import { refreshAllowed } from "@/lib/ui/refresh";
import type { AdminAccess } from "@/lib/roles";

type AppNavProps = {
  admin: AdminAccess | null;
  unreadCount: number;
  name?: string | null;
  email: string;
  appName: string;
  logoUrl: string;
  showName: boolean;
  unseenNews: boolean;
  children: ReactNode;
};

/**
 * WeGrocery's navigation on the FlyLabs Kit shell 1.2: bottom bar on phones,
 * rail on tablets, sidebar from lg with Admin's sections under Admin. The
 * shell draws the group's account anchors from serializable data. A tap on the
 * current item goes back to the top with fresh data, except on the order page.
 */
export function AppNav({ admin, unreadCount, name, email, appName, logoUrl, showName, unseenNews, children }: AppNavProps) {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const router = useRouter();

  const items: NavItem[] = visibleNavItems(admin !== null).map((item) => ({
    href: item.href,
    label: item.label,
    icon: <NavIcon name={item.icon} />,
    match: item.exact ? { exact: [item.href], sections: item.also ?? [] } : undefined,
    children:
      item.href === "/admin" && admin
        ? [
            ...[...adminSectionsFor(admin).primary, ...adminSectionsFor(admin).more].map((s) => ({
              href: adminHref(s.id),
              label: s.label,
              icon: null,
            })),
            { href: ADMIN_GUIDE_HREF, label: t.admin.nav.guide, icon: null },
          ]
        : undefined,
  }));

  const brand = (
    <Link href="/" aria-label={t.nav.home} className={cn("inline-flex min-h-11 items-center gap-2 rounded-(--control-radius)", focusClass)}>
      <Image src={logoUrl} alt={appName} width={26} height={26} priority className="h-[26px] w-auto shrink-0" />
      {showName && <span className="truncate text-[15px] font-semibold text-foreground">{appName}</span>}
    </Link>
  );

  // On the tablet rail only the logo fits; the name comes back with the sidebar.
  const sidebarHeader = (
    <Link href="/" aria-label={t.nav.home} className={cn("flex min-h-11 items-center justify-center gap-2 rounded-(--control-radius) lg:justify-start lg:px-1", focusClass)}>
      <Image src={logoUrl} alt={appName} width={28} height={28} className="h-7 w-auto shrink-0" />
      {showName && <span className="hidden truncate text-[15px] font-semibold text-foreground lg:inline">{appName}</span>}
    </Link>
  );

  return (
    <AppShell
      items={items}
      pathname={pathname}
      search={search}
      wideFrom="lg"
      labels={{ skip: t.common.skipToContent, navigation: t.nav.mainAria, more: t.admin.nav.more, close: t.common.close }}
      brand={brand}
      sidebarHeader={sidebarHeader}
      // The header's own 0.75rem below the status bar, plus room for iOS's
      // fade in the installed iPhone app (--standalone-top, app/globals.css).
      classNames={{ header: "pt-[calc(env(safe-area-inset-top)+0.75rem+var(--standalone-top,0px))]" }}
      account={{
        notifications: {
          href: "/notifiche",
          label: t.notifications.title,
          ariaLabel: unreadCount > 0 ? t.notifications.unreadCountLabel(unreadCount) : t.notifications.title,
          count: unreadCount,
        },
        profile: {
          href: "/profilo",
          label: t.profile.title,
          ariaLabel: t.profile.title,
          initials: initials(name, email),
          name,
          news: unseenNews,
          match: ["/famiglia"],
        },
      }}
      onReselect={() => {
        if (!refreshAllowed(pathname)) return;
        window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
        router.refresh();
      }}
    >
      {children}
    </AppShell>
  );
}
