// The person's two fixed anchors in every FlyLabs app (shell 1.2, Playbook
// 2.13, from WeGrocery): the bell, for what concerns them now, and the
// avatar, for them and the app. Pure helpers and the data the app passes to
// AppShell's `account` prop; the drawing is in account-links.tsx.

/** One anchor: where it goes, its visible name and its accessible name. */
type AccountLink = {
  href: string;
  /** Visible name in the sidebar: "Notifiche", "Profilo". */
  label: string;
  /** Full accessible name when it says more than label ("Notifiche, 3 da leggere"). */
  ariaLabel?: string;
  /** Other paths that belong to this page (WeGrocery's /famiglia sits in the Profile). */
  match?: readonly string[];
};

export type AccountNav = {
  notifications: AccountLink & {
    /** Unread notifications; 0 hides the number. */
    count: number;
  };
  profile: AccountLink & {
    /** From `initials(name, email)`. */
    initials: string;
    /** The person's name under the avatar in the wide sidebar; label alone when empty. */
    name?: string | null;
    /** A digest the person has not opened yet (Playbook 4.7): a dot on the avatar. */
    news?: boolean;
  };
};

/** The bell's number: nothing at 0, "9+" beyond nine. */
export function countBadge(count: number): string | null {
  if (!Number.isFinite(count) || count <= 0) return null;
  return count > 9 ? "9+" : String(Math.floor(count));
}

/** Whole segments, like the navigation: "/profilo" is current on "/profilo/notifiche", not on "/profilone". */
export function isAccountPath(pathname: string, link: Pick<AccountLink, "href" | "match">): boolean {
  const under = (href: string) => {
    const path = href.split(/[?#]/)[0];
    return pathname === path || pathname.startsWith(`${path}/`);
  };
  return under(link.href) || (link.match ?? []).some(under);
}

/**
 * The avatar's letters: first and last word of the name, else the first
 * letter or digit of the address. Letters as the reader sees them, not
 * UTF-16 units (WeGrocery lib/profile/summary.ts).
 */
export function initials(fullName: string | null | undefined, email: string): string {
  const words = (fullName ?? "").trim().split(/\s+/).filter((w) => /\p{L}/u.test(w));
  if (words.length >= 2) return (first(words[0]) + first(words[words.length - 1])).toUpperCase();
  if (words.length === 1) return first(words[0]).toUpperCase();
  const local = email.split("@")[0] ?? "";
  const letter = [...local].find((c) => /\p{L}|\p{N}/u.test(c));
  return (letter ?? "?").toUpperCase();
}

function first(word: string): string {
  return [...word].find((c) => /\p{L}/u.test(c)) ?? "";
}
