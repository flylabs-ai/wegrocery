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
import { loadNews } from "@/lib/news";

type SearchParams = Promise<{ lang?: string; tech?: string | string[] }>;

// What's new (Playbook 4.5, 4.6 and 4.7): the FlyLabs Kit `changelog` module
// 2.0 in the app shell. One digest a month (NOVITA.md / NEWS.md), every
// release of the period under "Technical details". Without digest files the
// page falls back to the 1.0 view, one block per release.
export default async function ChangelogPage({ searchParams }: { searchParams: SearchParams }) {
  const session = await requireUserSession();

  const { lang: langParam, tech } = await searchParams;
  // The changelogs exist in Italian and English: a Spanish or French deploy reads the English one.
  const lang: ChangelogLanguage =
    langParam === "en" || langParam === "it" ? langParam : brand.locale === "it" ? "it" : "en";
  const [digests, versions] = await Promise.all([loadNews(lang), loadChangelog(lang)]);
  const t = (lang === "it" ? it : en).changelog;

  return (
    <AppShell
      email={session.user.email}
      name={session.user.fullName}
      admin={adminAccess(session.user)}
      memberId={session.user.memberId!}
      personId={session.user.personId}
    >
      {digests.length > 0 ? (
        <>
          <NewsSeen latest={digests[0].date} />
          <NewsView digests={digests} versions={versions} lang={lang} />
        </>
      ) : (
        <ChangelogView versions={versions} lang={lang} showTechnical={readShowTechnical(tech)} />
      )}

      <div className="mt-8 text-center text-label text-muted-foreground">
        <Link href="/guida" className="text-accent-text underline-offset-2 hover:underline">
          ← {t.backToGuide}
        </Link>
      </div>
    </AppShell>
  );
}
