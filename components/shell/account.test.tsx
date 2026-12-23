import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { countBadge, initials, isAccountPath, type AccountNav } from "./account";
import { AccountFooter, NotificationBell, ProfileAvatar } from "./account-links";

const account: AccountNav = {
  notifications: { href: "/notifiche", label: "Notifiche", ariaLabel: "Notifiche, 12 da leggere", count: 12 },
  profile: { href: "/profilo", label: "Profilo", initials: "AR", name: "Ada Rossi", news: true, match: ["/famiglia"] },
};

describe("account helpers", () => {
  it("counts like the bell: nothing at zero, 9+ beyond nine", () => {
    expect(countBadge(0)).toBeNull(); expect(countBadge(-1)).toBeNull(); expect(countBadge(3)).toBe("3"); expect(countBadge(10)).toBe("9+");
  });
  it("matches whole segments and the app's extra paths", () => {
    expect(isAccountPath("/profilo/notifiche", account.profile)).toBe(true);
    expect(isAccountPath("/famiglia", account.profile)).toBe(true);
    expect(isAccountPath("/profilone", account.profile)).toBe(false);
  });
  it("takes initials from the name, else from the address", () => {
    expect(initials("Ada Maria Rossi", "a@x.it")).toBe("AR");
    expect(initials("élodie", "a@x.it")).toBe("É");
    expect(initials(null, "9lives@x.it")).toBe("9");
    expect(initials("  ", "@x.it")).toBe("?");
  });
});

describe("account links", () => {
  it("draws the bell with its accessible count and the avatar as a link, never a menu", () => {
    const html = renderToStaticMarkup(<><NotificationBell account={account} pathname="/" /><ProfileAvatar account={account} pathname="/profilo" /></>);
    expect(html).toContain('<span class="sr-only">Notifiche, 12 da leggere</span>'); expect(html).toContain(">9+<");
    expect(html).not.toContain('aria-label="Notifiche');
    expect(html).toContain('aria-label="Profilo, AR"');
    expect(html).toContain('href="/profilo"'); expect(html).toContain('aria-current="page"'); expect(html).not.toContain("aria-haspopup");
  });
  it("puts notifications then the person in the sidebar foot, the name only from the wide breakpoint", () => {
    const html = renderToStaticMarkup(<AccountFooter account={account} pathname="/famiglia" wideFrom="lg" />);
    expect(html).not.toContain("aria-label=");
    expect(html).toContain('<span class="sr-only">, 12 da leggere</span>');
    expect(html.indexOf("/notifiche")).toBeLessThan(html.indexOf("/profilo"));
    expect(html).toContain("Ada Rossi"); expect(html).toContain("hidden min-w-0 flex-col text-left lg:flex");
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
  });
  it("hides the number when nothing is unread", () => {
    const quiet = { ...account, notifications: { ...account.notifications, count: 0 } };
    expect(renderToStaticMarkup(<AccountFooter account={quiet} pathname="/" />)).not.toContain("da leggere");
    expect(renderToStaticMarkup(<NotificationBell account={quiet} pathname="/" />)).not.toContain("bg-destructive");
  });
});
