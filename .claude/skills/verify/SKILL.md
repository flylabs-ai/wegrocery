---
name: verify
description: Use before opening or updating a PR that changes anything a member or an admin sees or does in the WeGrocery web app (pages, components, actions, sign-in, orders, payments), and whenever asked to verify, run, open or screenshot the app. Works from a fresh clone, with no secrets.
---

# Live check of WeGrocery

`npm run verify` starts the real app on `http://localhost:3000` with a throwaway Postgres and the demo's invented data, opens it in a browser and stops everything. It reads no env file and never reaches Neon, staging or production. Calls to other hosts are refused and listed at the end.

## First time
`npm ci`. It needs Postgres (17 or 18; 16 is enough for this check) and Chromium. Claude's cloud containers have both; on a Mac, `brew install postgresql@17` and `npx playwright install chromium`.

## What to run

| You changed | Command |
|---|---|
| How a page looks | `npm run verify -- /ordine "/admin?tab=cassa"` (`/admin*` opens as the admin, the rest as a member) |
| A member page as an admin sees it | `npm run verify -- --as=admin /profilo` |
| A behaviour (save, order, close, refund) | a short Playwright script, then `npm run verify -- --run "node /tmp/check.mjs"`; the app's address is in `UI_CHECK_URL` |
| Only server code no page shows | not this skill: `npm test`, and `npm run test:int` on a test database |

With no arguments it opens the main member and admin pages. `--serve` keeps the app open to try it by hand.

## What to do with the result
1. Exit 0 means no failed response, script error or sideways scrolling at the widths it checks, light and dark. It does not mean the page is right: **open the screenshots** in the folder printed at the end and look at the part you changed.
2. For a bug fix, the check must fail on the old code and pass on the new one.
3. On a failure read `server.log` (path printed). Do not rerun hoping for green: a check that passes only sometimes is a defect of the check, to be fixed.
4. In the PR, under "How it was tested", write the command, the outcome and what you could not try.

## What it does not cover
Say so in the PR when the change touches one of these: Safari and iPhone, Stripe, Google sign-in, real emails and push notifications, speed. They are tried on staging after the merge.
