# Dependencies: toolchain and advisories

Part of [AGENTS.md](../../AGENTS.md). Read it before a dependency upgrade or a security advisory.

## Dev toolchain

- **TypeScript 7 runs `tsc`; TypeScript 6 serves the compiler API.** TS 7 ships
  without a JavaScript API, and typescript-eslint (peer `typescript <6.1`)
  needs one. `package.json` therefore has `"typescript": "npm:@typescript/typescript6"`
  (what `require("typescript")` resolves to: ESLint) next to
  `"@typescript/native": "npm:typescript@^7"` (provides the `tsc` binary: CI,
  `npx tsc --noEmit`, and `next build`, which uses the project-local `tsc` CLI).
  This is the side-by-side setup of the TS 7 announcement. Collapse it into a
  plain `typescript@^7` once typescript-eslint supports TS 7 (planned with the 7.1 API).
- **ESLint stays on 9** (`eslint-config-next` 16.3 and its canary bundle
  `eslint-plugin-react` / `-import` / `-jsx-a11y`, none of which support ESLint 10;
  `react/display-name` crashes). Tracked in #111.
- **`@types/node` 24** matches the Node major in CI, `SETUP.md` and Vercel's default.

## Dependencies and security advisories

Dependabot security updates are on, and `.github/dependabot.yml` schedules a
weekly grouped run. Advisories therefore arrive as pull requests with CI
attached, so nobody has to act on an email. A scheduled agent reviews them on
Friday mornings: it may squash-merge a green routine bump into `staging`, and
never merges or pushes to `main`, because that deploys straight to production.

When handling an advisory:

- **Judge reachability before severity.** Most advisories list preconditions in
  their "Am I affected?" section. Check them against the source. In July 2026
  four *critical* Auth.js advisories were all inert here: no magic-link
  provider, `getToken()` never called, one OAuth provider with no account
  linking, and every access check reads `session.user.email` rather than the
  truthiness of the auth object — so the fail-open bug denies instead. Say so
  in the changelog; "critical but not reachable" is the useful information.
- **Verify an override before adding one.** Forcing a transitive major can
  break its consumer: `brace-expansion` 5.x exports an object from its
  CommonJS entry while `minimatch` does `const expand = require(...)` and calls
  it as a function. `sharp` was a safe override while Next.js declared
  `^0.34.x`; Next.js 16.3 declares `^0.35.4` itself, so the override is gone
  (re-add it if a future release lags behind a `libvips` fix).
- **Confirm the fix landed** by comparing each alert's `first_patched_version`
  against the resolved tree, not by trusting the bump.
- **`better-auth` is pinned to an exact version on purpose** and sits in Dependabot's `ignore` list: sign-in upgrades are a deliberate decision, tested with `lib/auth/config.integration.test.ts`.
- If an alert is genuinely unreachable and has no safe fix, dismiss it with
  `not_used` and open a tracking issue naming the condition to revisit it.
