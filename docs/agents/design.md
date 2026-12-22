# Design system

Part of [AGENTS.md](../../AGENTS.md). Read it before touching the interface.

## Design System: role tokens

Brand colours come from the brand JSON (`theme`), never from the code.
`lib/brand/roles.ts` derives the CSS variables, `app/layout.tsx` sets them on
`<html>`, and `app/globals.css` maps them to Tailwind 4 `@theme` colours.
Defaults below are the neutral palette (`DEFAULT_PALETTE`), used by a group
with its own name and no colours. WeGrocery's own colours (`WEGROCERY_THEME` in
`lib/brand/default.ts`: the logo's two greens) dress only a deploy that keeps
the WeGrocery name, so they can change without repainting any group
(`groupTheme`). The logo's terracotta stays in the logo: as `accent` it made a
positive balance and an open cycle look like errors.

Token names are the shadcn ones of Playbook 2.2, plus the roles shadcn lacks.
The convention: `X-foreground` is the text on an `X` fill, `X-text` is
coloured text on light surfaces, `X-bg` is a soft background.

| Class suffix | Default | Use |
|---|---|---|
| `background` | #faf8f5 (group) | App background |
| `frame` | #ddd8d0 (group) | Around the phone card from `sm` |
| `foreground` | #2d2b29 | Primary text |
| `card`, `card-foreground` | #ffffff / #2d2b29 | Cards; `popover`, `popover-foreground` are the same colours for sheets and dialogs |
| `primary` | #F5A623 (group) | Fills: CTA buttons, active dots, progress. Also borders |
| `primary-foreground` | computed | Text on a `bg-primary` fill (near-black or white, whichever reads better) |
| `primary-text` | computed (#8E6014) | Primary-coloured **text** and links on light surfaces |
| `primary-bg` | #FEF3DC (group) | Soft background (balance card) |
| `primary-mid` | primary at 30% | Borders on soft backgrounds |
| `accent`, `accent-foreground`, `accent-text`, `accent-bg` | #00A896 … (group) | Same roles for the group's second colour (open-cycle badge, top-ups). Not shadcn's grey hover `accent`: WeGrocery is white-label (Playbook 2.10) |
| `muted`, `secondary` | #f3f2f0 | A faint neutral fill |
| `muted-foreground` | computed (#6B6B6B) | Secondary text |
| `secondary-foreground` | #58595B | Secondary text, a step darker than `muted-foreground` |
| `neutral` | #ADADAD | Fills and disabled states only (dots, switch off), never text |
| `destructive` | #C53030 | Red text: negative balance, errors |
| `danger`, `danger-foreground`, `danger-bg` | #C53030 / white / #FEECEC | Destructive buttons and badges (fill with white text), soft red background |
| `warning`, `warning-foreground`, `warning-bg` | #B45309 / white / #fef5ea | Warning fill (toasts) with its text; warning text in light |
| `success`, `success-bg` | #2b7a3d / #e9f6ec | Success text and its soft background |
| `inverse`, `inverse-foreground` | #2d2b29 / white | Dark buttons and toasts (light in the dark theme) |
| `tint` | black (white in dark) | Faint fills over a card, with an opacity (`bg-tint/[0.04]`) |
| `border` | rgba(88,89,91,0.10) | Borders |
| `input` | computed (3:1) | Field borders (Playbook 2.4, WCAG 1.4.11): `Input`, `Textarea`, `NativeSelect` |
| `ring` | = `primary-text` | The focus outline |

Rules (enforced by `lib/brand/design-guard.test.ts`):
- Every text/background pair reaches WCAG AA (4.5:1). Computed tokens
  guarantee it for any palette; `brandContrastWarnings()` logs at startup
  when a palette cannot.
- Never `text-white` on `bg-primary` / `bg-accent`: use `text-primary-foreground` /
  `text-accent-foreground`. Keep the fill and its text colour on the same line.
- Coloured text is `text-primary-text` / `text-accent-text`, not `text-primary`
  (that is the fill colour; fine only on a dark background).
- No opacity modifier on a text token (`text-accent-text/80`): it undoes the
  computed contrast. Tints of a fill behind its own text go up to `/20`.
- Never `text-neutral`: use `text-muted-foreground`. The old WeGrocery names (`surface`, `muted` as text, `brand-*`, `on-*`, `*-soft`, `danger-text`) are refused.
- No palette names (`orange`, `teal`) and no hard-coded brand hex.
- Spacing (padding, margin, gap) uses the Tailwind scale (`p-4.5` is 18px), never `p-[18px]`: `design-guard.test.ts` refuses the pixel form.
- No text under 12px: `text-label` (12px) is the smallest size. On phones
  `input`, `select` and `textarea` are forced to 16px in `globals.css` (iOS
  zooms the page on smaller fields), so do not size fields below that.

Key patterns:
- **Admin header** (`components/admin/admin-nav.tsx`): every section has the same one, title, "Come si fa?" and at most one main action (`adminCreate` in `lib/admin/nav.ts`; `new=1` opens its form). A new section adds its action there, not a button of its own
- **Filled buttons** are `Button` or `buttonVariants`, never a hand-painted `<button>`; `design-guard.test.ts` lists the exceptions (chips, switches, steppers, avatar)
- **Figures and charts**: `StatTile` (neutral surface, lucide icon) and `BarSeries` (HTML bars, no distortion) in `components/ui/`; a fill colour never says good or bad
- **Cycle status colours** (`components/cycle-status-badge.tsx`, dots in `components/admin/cycle-list.tsx`): green open, amber in delivery or to pick up, neutral closed or completed, red only for a cancelled cycle
- **Home balance** (`components/home/home-balance.tsx`): one compact line at the bottom (card payments keep it near zero); a negative balance goes on top with `danger-bg` and a "Ricarica" button; "Dopo questi ordini avrai" only when the open orders take it below zero
- **Pill steppers** in order form: zero-state (single + btn) vs has-qty state (−/qty/+)
- **Installable app (PWA)**: `app/manifest.ts` (public: `proxy.ts` lets `manifest.webmanifest` and `.png` through) lists icons drawn at build time from `brand.logoUrl` by `app/icons/[file]/route.tsx` (sizes in `lib/pwa/icons.ts`; a logo that cannot be loaded becomes a letter, never a failed build). `components/install-prompt.tsx` sits last on Home, phones only (`lib/pwa/install-hint.ts`). The service worker is `public/sw.js`, registered only with `PWA_SW_ENABLED` (see `docs/push.md`).
- **Navigation**: items from `nav-items.ts`, filtered by `visibleNavItems` (members 4, admins 5 with Admin). `BottomNav` (with the header: logo, bell, avatar) on a phone, below `md`; from `md` `SideNav` replaces both: a rail (88 px, icon over label) on a tablet, a sidebar (248 px, icon beside label) from `lg`, with the logo on top and Notifiche and Profilo at the bottom. From `lg` the admin sections hang under Admin in the sidebar and the admin pill bar (`AdminNav`) hides; its views row stays (Playbook 2.8). An item's `also` paths keep it current on pages without an item (Ricarica → Home); the bell and the avatar carry `aria-current` on Notifiche and on Profilo/Famiglia
- **Notification bell**: in the phone header and at the bottom of the rail or sidebar, red badge with count, links to `/notifiche`
- **Gestures** (`components/ui/use-swipe.ts`, Pointer Events, no library): drag down on a `Sheet`'s handle or header closes it on phones (`swipeToClose={false}` on the cycle-close review), a confirm's drag is "Annulla"; off with reduced motion, never from the left edge. `components/app-refresh.tsx` refreshes the page after 5 minutes in the background and shows the offline line; tapping the current bottom-bar item scrolls up and refreshes. Neither ever runs on `/ordine` (`lib/ui/refresh.ts`)
- Shell: on a phone a card `max-w-[480px]`, centred on `bg-frame` from `sm`; from `md` no card, the side navigation plus the content filling the screen. Inside, `<AppShell layout="reading">` (the default) keeps a 640 px column (Guida, Profilo, Notifiche, Changelog, Ricarica); `layout="wide"` goes up to 1120 px (Home's two columns, Admin). Main's padding is `px-4` on a phone, `px-6` from `md` (the kit's shell): full-bleed bars (`category-bar.tsx`, `order-totals.tsx`) use the matching negative margin. Widths live in `shell-width.ts`, mirrored by `ShellSkeleton`
- Member pages: reading text is 14px, prices and notification bodies included (Inter, `tabular-nums`); titles (h1 to h3) are Geist; JetBrains Mono is only for uppercase labels of at most four words at 12px or more (`text-label`, `label-caps`); totals, prices, the one-time code and code-like values (IBAN, addresses: `break-all`) are Inter with `tabular-nums`. Fonts load with `next/font` in `app/layout.tsx`; `design-guard.test.ts` checks the fonts, the mono uses and the word count of the mono labels in both languages (Playbook 2.1)
- **Icons**: interface icons come from `lucide-react` (`NavIcon`, `UiIcon`, close `X`, more `Ellipsis`, edit `Pencil`), always `aria-hidden` with a label on the button; `design-guard.test.ts` refuses inline `<svg>` outside `movement-icon.tsx`, `@radix-ui`, and ✕ / ⋯ / ✎ as icons. Dialogs are `Sheet` and `ConfirmDialog` on Base UI (`@base-ui/react/dialog`): a Sheet ignores the Esc and taps that belong to a confirm opened over it (`isInConfirmDialog`)
- **Fields**: text-like inputs, textareas and selects are `Input`, `Textarea` and `NativeSelect` from `components/ui/` (shared `fieldBase` in `input.tsx`: `border-input` on `bg-card`, 14px, `min-h-(--control-h)`, `disabled:` and `aria-invalid:` on tokens), with `Label` for the caption. A field with its own look (a 44 px table cell, a compact 12px popover search, a round search with an icon) adds classes through `className`; a `NativeSelect` takes its layout (margin, `flex-1`) on `wrapperClassName`. `design-guard.test.ts` refuses raw `<input>` (other than checkbox, radio, file, hidden, colour, range), `<textarea>` and `<select>` outside `components/ui/`
- Small header controls (bell, avatar, "?") keep their look and get a 44 px touch area with the `hit-44` utility
- The header holds the bell and the Profile avatar (initials, `lib/profile/summary.ts`); the email, sign-out and personal settings are on `/profilo`, whose rows hide what the deploy has not switched on

## "by flylabs.ai"

**"by flylabs.ai"** (Playbook 2.11, FlyLabs Kit module `firma` 1.0): `components/by-flylabs.tsx` (with `by-flylabs-paths.ts`, copied from the kit as is) draws the signature in small plain text, only next to the version at the foot of the Profile and under the login card, never in the header nor on the main pages: the app carries the group's brand. It links WeGrocery's page on `https://www.flylabs.ai/<locale>` (no UTM; `FLYLABS_PRODUCT_SLUG` in `lib/brand/flylabs.ts`, which the emails read too). The colours are the flylabs.ai logo's, the same for every group: `--flylabs-ai` and `--flylabs-spark`, light in `app/globals.css`, dark in `lib/brand/roles.ts` (`DARK`). On by default (MIT licence); `brand.flylabsSignature: false` or the "by flylabs.ai" box in Impostazioni → Nome, logo e colori (a `group_identity` override) switches it off in the app and in the emails.
