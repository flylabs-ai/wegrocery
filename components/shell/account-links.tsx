import Link from "next/link";
import { Bell } from "lucide-react";
import { cn, focusClass } from "../ui/cn";
import { countBadge, isAccountPath, type AccountNav } from "./account";

// The bell and the avatar (shell 1.2, Playbook 2.13, from WeGrocery):
// - phone header: bell with its number, then the avatar with the initials;
// - tablet rail foot: the same two, stacked, with short labels;
// - wide sidebar foot: "Notifiche" with its number, then avatar + name.
// AppShell draws them from its `account` prop; the app only passes data.

const badgeClass =
  "absolute -top-1.5 -right-2 flex h-[1.125rem] min-w-[1.125rem] items-center justify-center rounded-full bg-destructive px-1 text-xs leading-none font-bold text-destructive-foreground tabular-nums";

function NumberBadge({ count }: { count: number }) {
  const badge = countBadge(count);
  return badge ? <span aria-hidden="true" className={badgeClass}>{badge}</span> : null;
}

function Avatar({ initials, news, size = "md" }: { initials: string; news?: boolean; size?: "sm" | "md" }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative flex shrink-0 items-center justify-center rounded-full bg-primary font-bold tracking-tight text-primary-foreground",
        size === "md" ? "size-(--control-h) text-xs" : "size-7 text-xs",
      )}
    >
      {initials}
      {news ? <span className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-inverse ring-2 ring-card" /> : null}
    </span>
  );
}

/** Header: the bell, an icon button with its number. */
export function NotificationBell({ account, pathname }: { account: AccountNav; pathname: string }) {
  const link = account.notifications;
  const current = isAccountPath(pathname, link);
  return (
    <Link
      href={link.href}
      title={link.label}
      aria-current={current ? "page" : undefined}
      className={cn(
        "relative flex size-(--control-h) items-center justify-center rounded-full transition-colors pointer-coarse:size-11",
        focusClass,
        current ? "bg-primary-bg text-primary-text" : "text-muted-foreground hover:bg-secondary hover:text-foreground",
      )}
    >
      <span className="relative">
        <Bell aria-hidden="true" className="size-5" />
        <NumberBadge count={link.count} />
      </span>
      {/* Text, not aria-label: "9+" on screen can never be part of "121 unread" (WCAG 2.5.3). */}
      <span className="sr-only">{link.ariaLabel ?? link.label}</span>
    </Link>
  );
}

/** Header: the avatar, a link to the Profile page (never a menu). */
export function ProfileAvatar({ account, pathname }: { account: AccountNav; pathname: string }) {
  const link = account.profile;
  const current = isAccountPath(pathname, link);
  return (
    <Link
      href={link.href}
      aria-label={`${link.ariaLabel ?? link.label}, ${link.initials}`}
      title={link.label}
      aria-current={current ? "page" : undefined}
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full transition-opacity hover:opacity-90 pointer-coarse:min-h-11 pointer-coarse:min-w-11",
        focusClass,
        current && "[&>span]:ring-2 [&>span]:ring-primary-text [&>span]:ring-offset-2 [&>span]:ring-offset-card",
      )}
    >
      <Avatar initials={link.initials} news={link.news} />
    </Link>
  );
}

/** Sidebar and rail foot: notifications, then the person. */
export function AccountFooter({ account, pathname, wideFrom = "xl" }: { account: AccountNav; pathname: string; wideFrom?: "lg" | "xl" }) {
  const { notifications, profile } = account;
  const unread = notifications.count > 0 ? notifications.ariaLabel : undefined;
  // English puts "Unread" first. Keep the whole translation in that case.
  const detail = unread?.startsWith(notifications.label)
    ? unread.slice(notifications.label.length)
    : unread ? `, ${unread}` : "";
  const wide = wideFrom === "lg";
  const row = (current: boolean) =>
    cn(
      "flex min-h-(--control-h) flex-col items-center justify-center gap-1 rounded-(--control-radius) px-1 py-2 text-xs pointer-coarse:min-h-11",
      wide ? "lg:flex-row lg:justify-start lg:gap-2 lg:px-3 lg:text-sm" : "xl:flex-row xl:justify-start xl:gap-2 xl:px-3 xl:text-sm",
      focusClass,
      current ? "bg-secondary text-primary-text" : "text-muted-foreground hover:bg-secondary hover:text-foreground",
    );
  const notificationsCurrent = isAccountPath(pathname, notifications);
  const profileCurrent = isAccountPath(pathname, profile);
  return (
    <div data-account-footer="" className="flex flex-col gap-1 border-t border-border pt-3">
      <Link
        href={notifications.href}
        aria-current={notificationsCurrent ? "page" : undefined}
        className={row(notificationsCurrent)}
      >
        <span className="relative flex size-7 items-center justify-center">
          <Bell aria-hidden="true" className="size-5" />
          <NumberBadge count={notifications.count} />
        </span>
        <span>
          {notifications.label}
          {detail ? <span className="sr-only">{detail}</span> : null}
        </span>
      </Link>
      <Link
        href={profile.href}
        aria-current={profileCurrent ? "page" : undefined}
        className={row(profileCurrent)}
      >
        <Avatar initials={profile.initials} news={profile.news} size="sm" />
        {/* Rail: "Profilo". Wide sidebar: the name, "Profilo" under it. */}
        <span className={cn("max-w-full truncate", profile.name ? (wide ? "lg:hidden" : "xl:hidden") : undefined)}>{profile.label}</span>
        {profile.name ? (
          <span className={cn("hidden min-w-0 flex-col text-left", wide ? "lg:flex" : "xl:flex")}>
            <span className="truncate font-medium text-foreground">{profile.name}</span>
            <span className="truncate text-xs text-muted-foreground">{profile.label}</span>
          </span>
        ) : null}
      </Link>
    </div>
  );
}
