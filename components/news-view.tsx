import Link from "next/link";
import type { ReactNode } from "react";
import { UiIcon } from "@/components/ui-icon";
import { en } from "@/lib/i18n/en";
import { it } from "@/lib/i18n/it";
import { splitInlineBold, type ChangelogLanguage, type ChangelogVersion } from "@/lib/changelog";
import {
  hasAdminItems,
  monthNames,
  versionsOf,
  type NewsCurrent,
  type NewsDigest,
  type NewsItem,
  type NewsViewer,
} from "@/lib/news";

// The /changelog page body from changelog 2.0 (Playbook 4.6 and 4.7): one
// digest a month, the newest open, up to three highlights as cards, the
// extras as one-liners, the fixes folded and the releases of the period
// (technical bullets included) folded under "Technical details".
// Everything folds with <details>, so the page needs no client script.
//
// FlyLabs Kit registry module `changelog` 2.0, adapted to WeGrocery like
// changelog-view.tsx: strings in lib/i18n (both packs, since the page
// switches language on its own), the app's token names (Playbook 2.2
// deviation), hand-drawn icons and emoji instead of lucide (Playbook 2.7
// deviation).
//
// WeGrocery extension (to be proposed to the kit): items tagged `[admin]` are
// for whoever runs the group. The page receives digests already filtered by
// `newsFor`; an admin sees the admin items with an "Admin" chip and a legend,
// a member never gets them, nor the releases fold (the CHANGELOG mixes admin
// and technical changes in).

// The month in progress (kit changelog 2.2): a lighter block on top with what
// already shipped this month and will flow into its digest. It never lights
// the Profile dot, which stays with the digests.

const STRINGS: Record<ChangelogLanguage, typeof it.changelog> = { it: it.changelog, en: en.changelog };

export function NewsView({
  digests,
  current = null,
  versions,
  lang,
  viewer,
}: {
  /** Already filtered for the viewer (`newsFor`). */
  digests: NewsDigest[];
  /** The month in progress, already filtered (`currentNewsFor`). */
  current?: NewsCurrent | null;
  /** The full CHANGELOG of the same language, technical bullets included. */
  versions: ChangelogVersion[];
  lang: ChangelogLanguage;
  viewer: NewsViewer;
}) {
  const t = STRINGS[lang];
  const [latest, ...older] = digests;
  return (
    <>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-title font-black text-foreground">{t.title}</h1>
          <p className="mt-1 text-[14px] text-muted-foreground">{t.newsSubtitle}</p>
        </div>
        <LanguageToggle current={lang} />
      </div>

      {viewer === "admin" && (digests.some(hasAdminItems) || current?.items.some((i) => i.audience === "admin")) && (
        <p className="mb-4 flex items-start gap-2 text-label leading-[1.45] text-secondary-foreground">
          <AdminChip label={t.adminBadge} />
          <span>{t.adminLegend}</span>
        </p>
      )}

      {current && <CurrentMonth current={current} versions={versions} lang={lang} viewer={viewer} />}

      {latest && <Digest digest={latest} versions={versions} lang={lang} viewer={viewer} />}

      {older.length > 0 && (
        <section aria-labelledby="older-news" className="mt-8">
          <h2 id="older-news" className="mb-3 font-mono text-label font-semibold uppercase tracking-wide text-muted-foreground">
            {t.olderNews}
          </h2>
          <div className="space-y-2">
            {older.map((d) => (
              <details key={d.date} className="group overflow-hidden rounded-card border border-border bg-card shadow-card">
                <summary className="flex cursor-pointer list-none items-baseline justify-between gap-2 bg-background px-4 py-3 hover:bg-tint/[0.02] group-open:border-b group-open:border-border [&::-webkit-details-marker]:hidden">
                  <h3 className="text-[15px] font-black tracking-[-0.01em] text-foreground">{d.title}</h3>
                  <span aria-hidden="true" className="text-muted-foreground transition-transform group-open:rotate-90">
                    ›
                  </span>
                </summary>
                <div className="px-4 py-4">
                  <Digest digest={d} versions={versions} lang={lang} viewer={viewer} bare />
                </div>
              </details>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

function Digest({
  digest,
  versions,
  lang,
  viewer,
  bare = false,
}: {
  digest: NewsDigest;
  versions: ChangelogVersion[];
  lang: ChangelogLanguage;
  viewer: NewsViewer;
  /** Inside an older digest's <details>: no outer card and heading. */
  bare?: boolean;
}) {
  const t = STRINGS[lang];
  // Members get the digest only: the releases of the period carry admin and
  // technical changes.
  const releases = viewer === "admin" ? versionsOf(digest, versions) : [];
  const content = (
    <div className="space-y-5">
      {digest.tagline && <p className="text-label italic leading-[1.45] text-muted-foreground">{digest.tagline}</p>}

      <section aria-label={t.highlights}>
        <ul className="grid gap-3 sm:grid-cols-3">
          {digest.highlights.map((item, i) => (
            <li
              key={i}
              className={`rounded-card border p-4 ${item.audience === "admin" ? "border-border bg-card" : "border-primary-mid bg-primary-bg"}`}
            >
              <div className="flex items-start justify-between gap-2">
                <span aria-hidden="true" className="text-2xl leading-none">
                  {item.emoji ?? "✨"}
                </span>
                {item.audience === "admin" && <AdminChip label={t.adminBadge} />}
              </div>
              <p className="mt-2 text-[14px] font-bold text-foreground">{item.title}</p>
              {item.body && <p className="mt-1 text-[13px] leading-[1.45] text-secondary-foreground">{item.body}</p>}
            </li>
          ))}
        </ul>
      </section>

      {digest.also.length > 0 && (
        <section>
          <h3 className="mb-2 inline-flex items-center gap-1 rounded-full bg-accent-bg px-2 py-0.5 font-mono text-label font-bold uppercase tracking-wide text-accent-text">
            <span aria-hidden="true">✨</span>
            {t.also}
          </h3>
          <ul className="space-y-2">
            {digest.also.map((item, i) => (
              <OneLiner key={i} item={item} adminLabel={t.adminBadge} />
            ))}
          </ul>
        </section>
      )}

      {digest.fixes.length > 0 && (
        <Fold icon={<span aria-hidden="true">🐛</span>} label={t.fixes(digest.fixes.length)}>
          <ul className="space-y-1.5">
            {digest.fixes.map((item, i) => (
              <OneLiner key={i} item={item} adminLabel={t.adminBadge} />
            ))}
          </ul>
        </Fold>
      )}

      {releases.length > 0 && (
        <Fold icon={<UiIcon name="wrench" className="size-4" />} label={t.details(releases.length)}>
          <div className="space-y-4">
            {releases.map((v) => (
              <Release key={v.version} version={v} badge={t.technicalBadge} />
            ))}
          </div>
        </Fold>
      )}
    </div>
  );

  if (bare) return content;
  return (
    <article className="overflow-hidden rounded-card border border-border bg-card shadow-card">
      <header className="border-b border-border bg-background px-4 py-3">
        <h2 className="text-[15px] font-black tracking-[-0.01em] text-foreground">{digest.title}</h2>
      </header>
      <div className="px-4 py-4">{content}</div>
    </article>
  );
}

// What already shipped this month: dashed and without cards, so it reads as
// a draft of the next digest; admins also get the releases so far.
function CurrentMonth({
  current,
  versions,
  lang,
  viewer,
}: {
  current: NewsCurrent;
  versions: ChangelogVersion[];
  lang: ChangelogLanguage;
  viewer: NewsViewer;
}) {
  const t = STRINGS[lang];
  const releases = viewer === "admin" ? versionsOf(current, versions) : [];
  return (
    <section aria-labelledby="current-news" className="mb-6 rounded-card border border-dashed border-primary-mid bg-card px-4 py-4">
      <p className="inline-flex items-center gap-1 rounded-full bg-primary-bg px-2 py-0.5 font-mono text-label font-bold uppercase tracking-wide text-primary-text">
        <span aria-hidden="true">⏳</span>
        {t.currentLabel}
      </p>
      <h2 id="current-news" className="mt-2 text-[15px] font-black tracking-[-0.01em] text-foreground">
        {current.title}
      </h2>
      <p className="mt-1 text-label leading-[1.45] text-secondary-foreground">{t.currentText(monthNames(current.title, lang))}</p>
      <ul className="mt-3 space-y-2">
        {current.items.map((item, i) => (
          <OneLiner key={i} item={item} adminLabel={t.adminBadge} />
        ))}
      </ul>
      {releases.length > 0 && (
        <div className="mt-4">
          <Fold icon={<UiIcon name="wrench" className="size-4" />} label={t.details(releases.length)}>
            <div className="space-y-4">
              {releases.map((v) => (
                <Release key={v.version} version={v} badge={t.technicalBadge} />
              ))}
            </div>
          </Fold>
        </div>
      )}
    </section>
  );
}

function OneLiner({ item, adminLabel }: { item: NewsItem; adminLabel: string }) {
  return (
    <li className="text-[14px] leading-[1.5] text-foreground">
      {item.audience === "admin" && (
        <>
          <AdminChip label={adminLabel} />{" "}
        </>
      )}
      {item.emoji && (
        <span aria-hidden="true" className="mr-1.5">
          {item.emoji}
        </span>
      )}
      {item.title && <strong className="font-bold">{item.title}.</strong>} {item.body}
    </li>
  );
}

// Marks what only admins (and order referents) see. Text, not colour alone,
// so it reads the same for everyone (WCAG 1.4.1).
function AdminChip({ label }: { label: string }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-inverse px-2 py-0.5 align-middle font-mono text-label font-bold uppercase tracking-wide text-inverse-foreground">
      <UiIcon name="shield" className="size-3" />
      {label}
    </span>
  );
}

function Fold({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <details className="group rounded-card border border-border">
      <summary className="flex min-h-[var(--control-h)] cursor-pointer list-none items-center gap-2 px-3 text-[14px] text-foreground [&::-webkit-details-marker]:hidden">
        <span className="text-muted-foreground">{icon}</span>
        <span className="flex-1">{label}</span>
        <span aria-hidden="true" className="text-muted-foreground transition-transform group-open:rotate-90">
          ›
        </span>
      </summary>
      <div className="border-t border-border px-3 py-3">{children}</div>
    </details>
  );
}

// One release of the period as it is in the CHANGELOG, technical bullets
// included and marked.
function Release({ version, badge }: { version: ChangelogVersion; badge: string }) {
  return (
    <div>
      <p className="flex items-baseline justify-between gap-2 text-[14px] font-bold text-foreground">
        <span>v{version.version}</span>
        {version.date && <span className="font-mono text-label font-normal uppercase tracking-wide text-muted-foreground">{version.date}</span>}
      </p>
      <ul className="mt-1 space-y-1 text-label leading-[1.5] text-secondary-foreground">
        {version.sections.flatMap((s) =>
          s.items.map((item, i) => (
            <li key={`${s.heading}-${i}`}>
              {item.audience === "technical" && (
                <span className="mr-1.5 inline-flex items-center gap-1 rounded border border-border px-1.5 align-middle font-mono text-label uppercase tracking-wide text-muted-foreground">
                  <UiIcon name="wrench" className="size-3" />
                  {badge}
                </span>
              )}
              {splitInlineBold(item.text).map((p, j) =>
                p.bold ? (
                  <strong key={j} className="font-bold text-foreground">
                    {p.value}
                  </strong>
                ) : (
                  <span key={j}>{p.value}</span>
                ),
              )}
            </li>
          )),
        )}
      </ul>
    </div>
  );
}

function LanguageToggle({ current }: { current: ChangelogLanguage }) {
  return (
    <div className="flex shrink-0 overflow-hidden rounded-full border border-border bg-card text-label font-bold">
      {(["it", "en"] as const).map((lang) => (
        <Link
          key={lang}
          href={`/changelog?lang=${lang}`}
          aria-current={current === lang ? "page" : undefined}
          className={`inline-flex min-h-[var(--control-h)] min-w-[var(--control-h)] items-center justify-center px-2.5 ${current === lang ? "bg-inverse text-inverse-foreground" : "text-muted-foreground"}`}
        >
          {lang.toUpperCase()}
        </Link>
      ))}
    </div>
  );
}
