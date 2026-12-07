import { readFile } from "node:fs/promises";
import path from "node:path";
import type { ChangelogLanguage, ChangelogVersion } from "./changelog";

// What's new for people using the app (Playbook 4.6 and 4.7): one digest
// a month instead of one block per release. A digest has a title,
// up to three highlights, a few one-line extras and the fixes, and points at
// the range of releases it sums up, so the full CHANGELOG (technical bullets
// included) stays one tap away under "Technical details and versions".
//
// FlyLabs Kit registry module `changelog` 2.0, plus a WeGrocery extension to
// propose to the kit: an item may start with `[admin]` (same tag in both
// languages) when only whoever runs the group needs it; `newsFor` hides those
// from members. The page body is components/news-view.tsx.

export const NEWS_FILES: Record<ChangelogLanguage, string> = {
  it: "NOVITA.md",
  en: "NEWS.md",
};

export type NewsKind = "highlights" | "also" | "fixes";

/** Section headings, in either language. Anything else is a lint error. */
const KIND_BY_HEADING: Record<string, NewsKind> = {
  "in evidenza": "highlights",
  highlights: "highlights",
  anche: "also",
  also: "also",
  correzioni: "fixes",
  fixes: "fixes",
};

/** Who an item is for: everyone, or only whoever runs the group
 * (admins and order referents). Written as a leading `[admin]` tag. */
export type NewsAudience = "all" | "admin";

export type NewsItem = {
  /** The bold part: what the person gains, at most 8 words. */
  title: string;
  /** The rest of the line, at most 20 words. */
  body: string;
  /** Leading emoji, if any. */
  emoji: string | null;
  /** "admin" when the line starts with `[admin]`: members never see it. */
  audience: NewsAudience;
};

export type NewsDigest = {
  /** Publication date, YYYY-MM-DD: also the digest's id for the "new" badge. */
  date: string;
  /** "November 2026", written for people. */
  title: string;
  /** Releases summed up, inclusive: "0.26.0" to "0.36.2". */
  fromVersion: string | null;
  toVersion: string | null;
  tagline: string | null;
  highlights: NewsItem[];
  also: NewsItem[];
  fixes: NewsItem[];
  /** Headings the parser did not recognise, for the lint. */
  unknownSections: string[];
};

export async function loadNews(lang: ChangelogLanguage): Promise<NewsDigest[]> {
  const filePath = path.join(/*turbopackIgnore: true*/ process.cwd(), NEWS_FILES[lang]);
  try {
    return parseNews(await readFile(filePath, "utf8"));
  } catch (error) {
    // No digest file yet: the page falls back to the per-release changelog.
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

const DIGEST_HEADING = /^\[(\d{4}-\d{2}-\d{2})\]\s+(.+)$/;
const VERSIONS_LINE = /^(?:Versioni|Versions):\s*([\w.]+)\s+-\s+([\w.]+)\s*$/i;
const TAGLINE = /^(?:\*([^*].*[^*])\*|_([^_].*[^_])_)$/;
const EMOJI = /^(\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic})*)\s*/u;
const BOLD_TITLE = /^\*\*(.+?)\*\*\s*(.*)$/;
/** Same tag in both languages, like `[tech]` / `[tecnico]` in the CHANGELOG. */
const ADMIN_TAG = /^\[admin\]\s*/i;

/** Pure parser, exposed for testing. Digests are "## [YYYY-MM-DD] Title". */
export function parseNews(md: string): NewsDigest[] {
  const blocks = `\n${md.replace(/\r\n/g, "\n")}`.split(/\n## /).slice(1);
  const digests: NewsDigest[] = [];
  for (const block of blocks) {
    const lines = block.split("\n");
    const heading = lines[0].trim().match(DIGEST_HEADING);
    if (!heading) continue;
    const digest: NewsDigest = {
      date: heading[1],
      title: heading[2].trim(),
      fromVersion: null,
      toVersion: null,
      tagline: null,
      highlights: [],
      also: [],
      fixes: [],
      unknownSections: [],
    };
    let current: NewsKind | null = null;
    let inSection = false;
    for (const raw of lines.slice(1)) {
      const line = raw.trimEnd();
      if (line.startsWith("### ")) {
        const name = line.slice(4).trim();
        current = KIND_BY_HEADING[name.toLowerCase()] ?? null;
        if (!current) digest.unknownSections.push(name);
        inSection = true;
        continue;
      }
      if (!inSection) {
        const versions = line.trim().match(VERSIONS_LINE);
        if (versions) {
          digest.fromVersion = versions[1];
          digest.toVersion = versions[2];
          continue;
        }
        const tagline = line.trim().match(TAGLINE);
        if (tagline && !digest.tagline) digest.tagline = (tagline[1] ?? tagline[2]).trim();
        continue;
      }
      if (current && line.startsWith("- ")) digest[current].push(parseItem(line.slice(2).trim()));
    }
    digests.push(digest);
  }
  return digests;
}

function parseItem(raw: string): NewsItem {
  const audience: NewsAudience = ADMIN_TAG.test(raw) ? "admin" : "all";
  const text = raw.replace(ADMIN_TAG, "");
  const emojiMatch = text.match(EMOJI);
  const emoji = emojiMatch ? emojiMatch[1] : null;
  const rest = emojiMatch ? text.slice(emojiMatch[0].length) : text;
  const bold = rest.match(BOLD_TITLE);
  if (!bold) return { emoji, title: "", body: rest.trim(), audience };
  return { emoji, title: bold[1].trim().replace(/[.:]$/, ""), body: bold[2].trim(), audience };
}

// ---------------------------------------------------------------------------
// Who reads what.

/** "admin" sees every item, admin ones marked; "member" only the items for
 * everyone. A digest left with nothing for the reader is dropped, so its
 * date never lights the "new" badge for them. */
export type NewsViewer = "admin" | "member";

export function newsFor(digests: NewsDigest[], viewer: NewsViewer): NewsDigest[] {
  if (viewer === "admin") return digests;
  const keep = (items: NewsItem[]) => items.filter((i) => i.audience !== "admin");
  return digests
    .map((d) => ({ ...d, highlights: keep(d.highlights), also: keep(d.also), fixes: keep(d.fixes) }))
    .filter((d) => d.highlights.length + d.also.length + d.fixes.length > 0);
}

/** True when the digest has at least one item only admins see. */
export function hasAdminItems(digest: NewsDigest): boolean {
  return [...digest.highlights, ...digest.also, ...digest.fixes].some((i) => i.audience === "admin");
}

// ---------------------------------------------------------------------------
// Writing rules (Playbook 4.7), checked by the app's test.

export const NEWS_LIMITS = {
  highlightsMin: 1,
  highlightsMax: 3,
  alsoMax: 6,
  fixesMax: 6,
  titleWords: 8,
  bodyWords: 20,
} as const;

/** Words that belong to whoever builds the app, never to a digest. Matched
 * case-insensitively as whole words. Extend it in the app with its own
 * internal names. */
export const NEWS_BANNED_TERMS = [
  "FlyLabs Kit",
  "kit",
  "modulo",
  "module",
  "migrazione",
  "migration",
  "CSP",
  "Content Security Policy",
  "API",
  "endpoint",
  "webhook",
  "cron",
  "deploy",
  "repository",
  "repo",
  "staging",
  "refactoring",
  "Vercel",
  "Neon",
  "Sentry",
  "art.",
];

function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Problems in a digest file, one readable line each. Empty means it is fine. */
export function lintNews(digests: NewsDigest[], bannedTerms: readonly string[] = NEWS_BANNED_TERMS): string[] {
  const problems: string[] = [];
  const banned = bannedTerms.map((term) => ({
    term,
    re: new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(term)}(?=$|[^\\p{L}\\p{N}])`, "iu"),
  }));
  const seen = new Set<string>();
  let previous: string | null = null;

  for (const d of digests) {
    const at = `[${d.date}]`;
    if (seen.has(d.date)) problems.push(`${at} two digests on the same date`);
    seen.add(d.date);
    if (previous && d.date > previous) problems.push(`${at} digests must be newest first`);
    previous = d.date;
    if (!d.fromVersion || !d.toVersion) problems.push(`${at} missing "Versioni: X - Y" line`);
    for (const s of d.unknownSections) problems.push(`${at} unknown section "${s}"`);

    const n = d.highlights.length;
    if (n < NEWS_LIMITS.highlightsMin || n > NEWS_LIMITS.highlightsMax)
      problems.push(`${at} ${n} highlights, expected ${NEWS_LIMITS.highlightsMin}-${NEWS_LIMITS.highlightsMax}`);
    if (d.also.length > NEWS_LIMITS.alsoMax) problems.push(`${at} ${d.also.length} "also" items, max ${NEWS_LIMITS.alsoMax}`);
    if (d.fixes.length > NEWS_LIMITS.fixesMax)
      problems.push(`${at} ${d.fixes.length} fixes, max ${NEWS_LIMITS.fixesMax}: group the small ones in one line`);

    const all = [d.title, d.tagline ?? ""];
    for (const kind of ["highlights", "also", "fixes"] as const) {
      for (const item of d[kind]) {
        const label = `${at} ${kind} "${item.title || item.body.slice(0, 30)}"`;
        if (kind !== "fixes" && !item.title) problems.push(`${label}: needs a **bold title**`);
        if (wordCount(item.title) > NEWS_LIMITS.titleWords) problems.push(`${label}: title over ${NEWS_LIMITS.titleWords} words`);
        if (wordCount(item.body) > NEWS_LIMITS.bodyWords) problems.push(`${label}: text over ${NEWS_LIMITS.bodyWords} words`);
        if (/^\[(?:tecnico|tech|technical)\]/i.test(item.body) || /`/.test(item.title + item.body))
          problems.push(`${label}: technical content belongs in the CHANGELOG`);
        all.push(item.title, item.body);
      }
    }
    const text = all.join(" ");
    if (/\u2014/.test(text)) problems.push(`${at} uses an em dash`);
    for (const { term, re } of banned) if (re.test(text)) problems.push(`${at} uses the internal term "${term}"`);
  }
  return problems;
}

/** Same digests, the same number of items per section and the same admin
 * tags in both languages. */
export function newsShape(digests: NewsDigest[]): string[] {
  const tags = (items: NewsItem[]) => items.map((i) => (i.audience === "admin" ? "a" : "-")).join("");
  return digests.map((d) => {
    const base = `${d.date} ${d.fromVersion}-${d.toVersion} ${d.highlights.length}/${d.also.length}/${d.fixes.length}`;
    return hasAdminItems(d) ? `${base} admin ${tags(d.highlights)}/${tags(d.also)}/${tags(d.fixes)}` : base;
  });
}

// ---------------------------------------------------------------------------
// Linking a digest to its releases.

function semverParts(v: string): number[] | null {
  const m = v.match(/^v?(\d+)\.(\d+)(?:\.(\d+))?/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)] : null;
}

export function compareVersions(a: string, b: string): number {
  const pa = semverParts(a);
  const pb = semverParts(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
}

/** The released versions a digest sums up, newest first, as in the CHANGELOG. */
export function versionsOf(digest: NewsDigest, versions: ChangelogVersion[]): ChangelogVersion[] {
  const { fromVersion, toVersion } = digest;
  if (!fromVersion || !toVersion) return [];
  return versions.filter(
    (v) =>
      v.date !== null &&
      semverParts(v.version) !== null &&
      compareVersions(v.version, fromVersion) >= 0 &&
      compareVersions(v.version, toVersion) <= 0,
  );
}

// ---------------------------------------------------------------------------
// The "new" badge in the menu.

/** Cookie with the date of the last digest the person opened. */
export const NEWS_SEEN_COOKIE = "news_seen";

/** True when the newest digest is newer than the one last opened. A person
 * who never opened the page sees the badge only for a digest of the last
 * 45 days, so a new account is not greeted by an old one. */
export function hasUnseenNews(digests: NewsDigest[], seen: string | undefined, today: Date = new Date()): boolean {
  const latest = digests[0]?.date;
  if (!latest) return false;
  if (seen) return latest > seen;
  const ageDays = (today.getTime() - Date.parse(`${latest}T00:00:00Z`)) / 86_400_000;
  return ageDays <= 45;
}
