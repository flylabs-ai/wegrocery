import Link from "next/link";
import { adminAccess } from "@/lib/auth/access";
import { brand } from "@/lib/brand";
import { AppShell } from "@/components/app-shell";
import { ChangelogView } from "@/components/changelog-view";
import { NewsSeen } from "@/components/news-seen";
import { NewsView } from "@/components/news-view";
import { requireUserSession } from "@/lib/auth/session";
import { loadChangelog, readShowTechnical, type ChangelogLanguage } from "@/lib/changelog";
import { en } from "@/lib/i18n/en";
import { it } from "@/lib/i18n/it";
import { currentNewsFor, loadCurrentNews, loadNews, newsFor } from "@/lib/news";

type SearchParams = Promise<{ lang?: string; tech?: string | string[] }>;

// What's new (Playbook 4.5, 4.6 and 4.7): the FlyLabs Kit `changelog` module
// 2.2 in the app shell. One digest a month (NOVITA.md / NEWS.md), with the
// month in progress on top (its `[in-corso]` section), every
// release of the period under "Technical details". Without digest files the
// page falls back to the 1.0 view, one block per release.
export default async function ChangelogPage({ searchParams }: { searchParams: SearchParams }) {
  const session = await requireUserSession();

  const { lang: langParam, tech } = await searchParams;
  // The changelogs exist in Italian and English: a Spanish or French deploy reads the English one.
  const lang: ChangelogLanguage =
    langParam === "en" || langParam === "it" ? langParam : brand.locale === "it" ? "it" : "en";
  const admin = adminAccess(session.user);
  // Admins and order referents see every item, the admin ones marked; members
  // only what is for them (items tagged [admin] in NOVITA.md / NEWS.md).
  const viewer = admin ? "admin" : "member";
  const [allDigests, allCurrent, versions] = await Promise.all([loadNews(lang), loadCurrentNews(lang), loadChangelog(lang)]);
  const digests = newsFor(allDigests, viewer);
  // The month in progress (kit changelog 2.2): on top, never on the dot.
  const current = currentNewsFor(allCurrent, viewer);
  const t = (lang === "it" ? it : en).changelog;

  return (
    <AppShell
      email={session.user.email}
      name={session.user.fullName}
      admin={admin}
      memberId={session.user.memberId!}
      personId={session.user.personId}
    >
      {allDigests.length > 0 ? (
        <>
          <NewsSeen latest={digests[0]?.date} />
          <NewsView digests={digests} current={current} versions={versions} lang={lang} viewer={viewer} />
        </>
      ) : (
        <ChangelogView versions={versions} lang={lang} showTechnical={readShowTechnical(tech)} />
      )}

      <div className="mt-8 text-center text-label text-muted-foreground">
        <Link href="/guida" className="hit-44 inline-block text-accent-text underline-offset-2 hover:underline">
          ← {t.backToGuide}
        </Link>
      </div>
    </AppShell>
  );
}
