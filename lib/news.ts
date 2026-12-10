import { readFile } from "node:fs/promises";
import path from "node:path";
import type { ChangelogLanguage, ChangelogVersion } from "./changelog";

// What's new for people using the app (Playbook 4.6 and 4.7): one digest
// a month instead of one block per release. A digest has a title,
// up to three highlights, a few one-line extras and the fixes, and points at
// the range of releases it sums up, so the full CHANGELOG (technical bullets
// included) stays one tap away under "Technical details and versions".
//
// FlyLabs Kit registry module `changelog` 2.2. Copy it to lib/news.ts.
// 2.1 (from WeGrocery): an item may start with `[admin]` (same tag in both
// languages) when only whoever runs the account needs it; `newsFor` hides
// those from everyone else and drops a digest left empty.
// 2.2: an optional `## [in-corso] <Month YYYY>` section on top (`[in-progress]`
// in NEWS.md) lists what already shipped this month and will flow into the
// next digest. It is updated at each release with user-facing items, never
// lights the "new" badge, and becomes the digest at month close.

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

/** Who an item is for: everyone, or only whoever runs the account
 * (the app decides who: admins in WeGrocery, the owner in Stellar). Written as a leading `[admin]` tag. */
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
// The month in progress (2.2).

/** `[in-corso]` in NOVITA.md, `[in-progress]` in NEWS.md (either is read). */
const CURRENT_HEADING = /^\[(?:in-corso|in-progress)\]\s+(.+)$/i;

/** What already shipped this month, before its digest is written. */
export type NewsCurrent = {
  /** "Dicembre 2026": the month the items will be summed up in. */
  title: string;
  /** Releases so far, inclusive, when the section has a "Versioni:" line. */
  fromVersion: string | null;
  toVersion: string | null;
  /** One flat list: no highlights yet, that choice is made at month close. */
  items: NewsItem[];
  /** "### ..." headings found in the section, for the lint (none allowed). */
  unknownSections: string[];
  /** True when a dated digest comes before it in the file. */
  misplaced: boolean;
  /** How many `[in-corso]` sections the file has (more than one is an error). */
  count: number;
};

/** Pure parser for the month-in-progress section. Null when there is none. */
export function parseCurrentNews(md: string): NewsCurrent | null {
  const blocks = `\n${md.replace(/\r\n/g, "\n")}`.split(/\n## /).slice(1);
  let current: NewsCurrent | null = null;
  let count = 0;
  let digestSeen = false;
  for (const block of blocks) {
    const lines = block.split("\n");
    const first = lines[0].trim();
    if (DIGEST_HEADING.test(first)) {
      digestSeen = true;
      continue;
    }
    const heading = first.match(CURRENT_HEADING);
    if (!heading) continue;
    count++;
    if (current) continue;
    current = {
      title: heading[1].trim(),
      fromVersion: null,
      toVersion: null,
      items: [],
      unknownSections: [],
      misplaced: digestSeen,
      count: 0,
    };
    for (const raw of lines.slice(1)) {
      const line = raw.trimEnd();
      if (line.startsWith("### ")) {
        current.unknownSections.push(line.slice(4).trim());
        continue;
      }
      const versions = line.trim().match(VERSIONS_LINE);
      if (versions) {
        current.fromVersion = versions[1];
        current.toVersion = versions[2];
        continue;
      }
      if (line.startsWith("- ")) current.items.push(parseItem(line.slice(2).trim()));
    }
  }
  if (current) current.count = count;
  return current;
}

export async function loadCurrentNews(lang: ChangelogLanguage): Promise<NewsCurrent | null> {
  const filePath = path.join(/*turbopackIgnore: true*/ process.cwd(), NEWS_FILES[lang]);
  try {
    return parseCurrentNews(await readFile(filePath, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** The month in progress for one reader: members lose `[admin]` items, and
 * get null when nothing is left for them. */
export function currentNewsFor(current: NewsCurrent | null, viewer: NewsViewer): NewsCurrent | null {
  if (!current) return null;
  if (viewer === "admin") return current.items.length > 0 ? current : null;
  const items = current.items.filter((i) => i.audience !== "admin");
  return items.length > 0 ? { ...current, items } : null;
}

const MONTHS: Record<ChangelogLanguage, string[]> = {
  it: ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"],
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
};

/** The month named in a title ("Dicembre 2026", "December 2026") and the one
 * after it, written for a sentence; null when the title names no month. */
export function monthNames(title: string, lang: ChangelogLanguage): { month: string; next: string } | null {
  const lower = title.toLowerCase();
  for (const l of ["it", "en"] as const) {
    const index = MONTHS[l].findIndex((m) => new RegExp(`(^|[^\\p{L}])${m.toLowerCase()}($|[^\\p{L}])`, "u").test(lower));
    if (index >= 0) return { month: MONTHS[lang][index], next: MONTHS[lang][(index + 1) % 12] };
  }
  return null;
}

/** At most this many lines in the month in progress: past it, it is time to
 * group them (or to write a mid-month digest for a big change). */
export const CURRENT_NEWS_MAX_ITEMS = 12;

/** Problems in the month-in-progress section, one readable line each. Same
 * writing rules as a digest item; one flat list, on top of the file. */
export function lintCurrentNews(
  current: NewsCurrent | null,
  digests: NewsDigest[] = [],
  bannedTerms: readonly string[] = NEWS_BANNED_TERMS,
): string[] {
  if (!current) return [];
  const at = `[in-corso] ${current.title}`;
  const problems: string[] = [];
  if (current.count > 1) problems.push(`${at}: ${current.count} month-in-progress sections, keep one`);
  if (current.misplaced) problems.push(`${at}: must come before every digest`);
  for (const s of current.unknownSections) problems.push(`${at}: no sections inside, found "${s}"`);
  if (!monthNames(current.title, "it")) problems.push(`${at}: the title must name the month, e.g. "Dicembre 2026"`);
  if (current.items.length === 0) problems.push(`${at}: empty, remove the section until something ships`);
  if (current.items.length > CURRENT_NEWS_MAX_ITEMS)
    problems.push(`${at}: ${current.items.length} items, max ${CURRENT_NEWS_MAX_ITEMS}: group them`);
  const latest = digests[0];
  if (current.fromVersion && latest?.toVersion && compareVersions(current.fromVersion, latest.toVersion) <= 0)
    problems.push(`${at}: starts at ${current.fromVersion}, already in the digest up to ${latest.toVersion}`);
  if (latest && current.title.toLowerCase() === latest.title.toLowerCase())
    problems.push(`${at}: the digest of ${latest.title} is out, empty this section`);
  // Same item rules as a digest: reuse lintNews on a one-section stand-in.
  const standIn: NewsDigest = {
    date: "0000-00-00",
    title: current.title,
    fromVersion: "0",
    toVersion: "0",
    tagline: null,
    highlights: [],
    also: current.items,
    fixes: [],
    unknownSections: [],
  };
  for (const p of lintNews([standIn], bannedTerms)) {
    if (/highlights, expected|"also" items, max/.test(p)) continue;
    problems.push(p.replace("[0000-00-00] also", at).replace("[0000-00-00]", at));
  }
  return problems;
}

/** Shape of the month in progress, compared across languages. */
export function currentNewsShape(current: NewsCurrent | null): string {
  if (!current) return "none";
  const tags = current.items.map((i) => (i.audience === "admin" ? "a" : "-")).join("");
  return `${current.fromVersion ?? "?"}-${current.toVersion ?? "?"} ${current.items.length} ${tags}`;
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

/** The released versions a digest (or the month in progress) sums up,
 * newest first, as in the CHANGELOG. */
export function versionsOf(
  digest: Pick<NewsDigest, "fromVersion" | "toVersion">,
  versions: ChangelogVersion[],
): ChangelogVersion[] {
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
