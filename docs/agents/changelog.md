# Changelog, monthly digest and docs style

Part of [AGENTS.md](../../AGENTS.md). Read it when a change is visible to members or admins, and when cutting a release.

## Documentation conventions

The repository is public and used as a portfolio piece. Keep contributor-
and visitor-facing docs in English; UI strings live in the language packs.

Outside contributors start from [`CONTRIBUTING.md`](../../CONTRIBUTING.md) (with
`SECURITY.md`, `CODE_OF_CONDUCT.md`, the issue forms in `.github/ISSUE_TEMPLATE/`
and the default `.github/pull_request_template.md`); keep its ground rules in
step with this file when a convention changes.

- **Code, identifiers, comments, JSDoc, commit messages, PR descriptions**:
  English only.
- **UI strings** (toasts, button labels, page copy, notification bodies):
  the four language packs in `lib/i18n/` (`it.ts` is the source; `en.ts`, `es.ts`
  and `fr.ts` are typed against it), never inline in a component.
- **Two changelogs**: [`CHANGELOG.md`](../../CHANGELOG.md) (English) and
  [`CHANGELOG.it.md`](../../CHANGELOG.it.md) (Italian) follow the
  [Keep a Changelog](https://keepachangelog.com/) format and loose SemVer.
  They live at the repo root (the Next.js app root) so they are part of the
  Vercel deploy artifact — the in-app `/changelog` page reads them at runtime.

## Updating the changelog

**Whenever you ship a user-visible change** (new feature, behaviour change,
bug fix, etc.) you must update **both** changelog files:

1. Add an entry under `## [Unreleased]` in `CHANGELOG.md` (English)
2. Add the **same** entry, translated, in the same place in `CHANGELOG.it.md`
3. The two files must stay structurally identical: same section headings,
   same version numbers, same dates, same number of bullets per section.
   Only the prose language differs.
4. Use the right section heading:
   - `### Added` / `### Aggiunte` — new features
   - `### Changed` / `### Modificato` — behaviour changes on existing features
   - `### Fixed` / `### Risolto` — bug fixes
   - `### Performance` / `### Performance` — speed/efficiency improvements
   - `### Removed` / `### Rimosso` — features deleted
   - `### Security` / `### Sicurezza` — vulnerability fixes
5. Write entries from the **user's** perspective, not the developer's.
   Explain what changes for the member or admin, not which file was edited.
   A bullet that only matters to whoever hosts, runs or develops the app
   (environment variables, database and migrations, CI, dependencies,
   monitoring, scripts, refactors) starts with `[tech]` in `CHANGELOG.md` and
   `[tecnico]` in `CHANGELOG.it.md`, on the same bullet in both (Playbook 4.6,
   `lib/changelog.test.ts` compares the two shapes, tags included). `/changelog`
   hides those bullets until "Show technical details" (`?tech=1`), and the
   Guide's teaser skips them; the GitHub release notes keep them.
6. House style, enforced by eye (the `/changelog` page renders it):
   - One **italic tagline** on its own line under the version heading, saying
     what the release is about. The parser reads it; `**bold**` is not a tagline.
   - Every bullet opens with a **topical** emoji (🔔 notifications, 🚚 shipping,
     🗄️ database, 📱 mobile, …) — not the section's own icon, which the chip
     already shows. Avoid three identical ones in a row.
   - Then a **bold headline**, then at most two lines. One bullet per coherent
     change; collapse micro-fixes instead of listing them. Migration names and
     env vars are fine, longer implementation detail belongs in the PR.

## Monthly digest (What's new)

What members read on `/changelog` is one digest a month, not the releases
(Playbook 4.7, FlyLabs Kit `changelog` 2.2): `NOVITA.md` (Italian) and
`NEWS.md` (English) at the repo root, newest first, written in the first days
of the next month with the `changelog-digest` skill
(`.claude/skills/changelog-digest`). Up to 3 highlights, 6 "also" lines and 6
fixes, bold title max 8 words, text max 20, no internal terms:
`lib/news.test.ts` lints both files and compares their shape. An item that only
whoever runs the group needs starts with `[admin]` (same tag in both files,
before the emoji): `newsFor` (`lib/news.ts`) hides it from members, and
admins and order referents see it with an "Admin" chip and a legend. Members
also do not get the "Technical details and versions" fold, and the Profile
dot and the Guide teaser count only the items they can see. This tag is a
WeGrocery extension of the kit's `changelog` module. The releases of
the period stay under "Technical details and versions" on the page, so keep
updating both CHANGELOGs as above. The Profile row "What's new" shows a dot
until the member opens the latest digest (`news_seen` cookie).

Between digests, the top of `NOVITA.md` / `NEWS.md` holds the month in
progress (FlyLabs Kit `changelog` 2.2): `## [in-corso] Dicembre 2026` /
`## [in-progress] December 2026`, an optional `Versioni:` line and one flat
list of items with the same writing rules and `[admin]` tags. Whoever cuts a
release with member-facing changes adds or updates its items there in the same
PR (released versions only, never `[Unreleased]`); `/changelog` shows it above
the latest digest as "Mese in corso", and it never lights the Profile dot. When
the monthly digest is written, the `changelog-digest` skill turns it into the
digest and removes the section. `lib/news.test.ts` lints it in both files.

When cutting a release, move the `[Unreleased]` block to a new
`## [x.y.z] - YYYY-MM-DD` heading in both files, with a plain hyphen (Italian
dates are written out: `20 luglio 2026`), add the matching link reference at
the bottom, and bump `package.json`. Verify the two files still parse in
parallel before merging. No em dash in a heading or in a new entry (Playbook
3.4): `lib/i18n/no-em-dash.test.ts` checks the headings and everything above
the first released version; an empty value in a table is a plain `-`.
