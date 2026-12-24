# Status: where the work stands

What is released, what waits on `staging` and what is planned. Any agent (Claude Code, Codex or another) reads it before starting and updates it in the PR that changes the picture: a release, a migration applied somewhere, a plan approved or dropped. It is a snapshot, not a history: what each version contains is in `CHANGELOG.md` and the release PRs, so replace lines here instead of adding a section per release.

Last updated: 2026-12-24.

## Versions and migrations

| Installation | Version | Migrations applied |
|---|---|---|
| Production (`main`) | 1.69.0 (2026-12-23) | up to `0062` |
| Public demos, English and Italian (`main`) | 1.69.0 | up to `0062` |
| Example brand installation | 1.69.0 | up to `0062` (migrates on build) |
| Staging (`staging`) | 1.69.0 | up to `0062` |

FlyLabs Kit 0.40 (Playbook 10.1), profile `white-label`. See `flylabs-kit.json` for current versions, local adaptations and test evidence.

Web Push is live in production and off on the demo and the example brand ([push.md](push.md)).

## On staging, not released

- What a supplier receives, "Totals only", "First names only" (`lib/suppliers/short-names.ts`) or "By member" (`suppliers.order_sheet`, migrations `0063` and `0065`): existing suppliers keep the sheet by member.
- Products paid by weight (`expected_weight_kg`, migration `0064`, `lib/products/weight.ts`): the switch, the expected weight and what members read.
- Weighings of a closed cycle (`components/admin/weighings.tsx`, `lib/admin/delivery.ts`): kg per member, one review and one write, undo, nightly check `weighed_line_cost`. The kg also come from a file: the kg sheet of the distinta (`lib/csv/distinta-builder.ts`), or any list or table of the supplier read by `lib/csv/weights-file.ts`, which only fills the fields. Wallet cycles, and card cycles until the accounts are settled.

## Just released, to check

- 1.69.0: the first nightly run of `closed_cycle_amount` in production is green.
- 1.68.0: "Export all data" opens in Microsoft Excel and the email reaches the admins; `scripts/create-backup-role.mjs` has not been run on a real Neon project yet.
- 1.67.1: the nightly UI check stays green on the demo with the 44 px rule.

## Checks to know about

Kit 0.35 and Guardia 1.0. Run `node --test .github/kit/test-check.mjs` and `node .github/kit/check.mjs` from the repository root. Enabled rules fail CI, including missing policy and integrity failures. The existing design guard remains mandatory. For a reproduced false positive only, change that ID to `warn` in `kit-ci.json` in a reviewed PR with evidence, then observe three relevant PRs before restoring `error`.

Verify the six inputs against a reviewed local Kit commit with `node .github/kit/provenance.mjs "$KIT_DIR" "$KIT_SHA"` (full SHA). For updates use a dedicated PR, align only reviewed files, run with `--print` to a temporary file, inspect and replace the lock, verify again and test both apps. Revert the whole update to roll back.

Compute budget: the `compute-budget` CI job checks schedules and polling before a release ([Neon compute](2026-12-17-neon-compute.md)).

### Local acceptance checks (H0-W)

See [test/h0](../test/h0/README.md) for the disposable PostgreSQL and browser fixture. Run `npm run test:h0` after installing its prerequisites. No application deployment settings or database migrations are required for this change.

## Planned and in progress

- Launch phase 2, "safe fleet": executable spec in `docs/2026-11-09-launch-phase2-fleet.md`. Work packages in order: WP0 (done 2026-11-11), WP1 to WP3 (invariants, backups and restore tests in the private repo `flylabs-ai/wegrocery-backups`, data export: replaced by the plan the maintainer approved on 2026-12-23, in his private notes; first the read-only role, then the export), WP4 (shared sender), WP5 (subdomains), WP6 (rollouts). One PR per work package to `staging`. Choices marked **[default]** stand unless the maintainer changes them; steps marked **Maintainer** (transfers, private repo, secrets, keys, domain) are done by him, so stop and ask when one blocks you.
- Possible next steps, undecided: comments from members on the calendar and Home; moving more pieces (planned cycles) into the FlyLabs Kit.

## Known open items

- [Refund retries and order balance reconciliation](progress/2026-12-16-refund-retry.md): released, the notes stay until the remaining manual checks are done.
- Issue #383: Dependabot advisories that do not affect the app (tracking).
- Issue #111: ESLint 10, blocked upstream by `eslint-config-next`.

## Where the rest of the context lives

Rules and reference: `AGENTS.md` and `docs/agents/`. The repository is public, so specs with group details, business plans and the maintainer's to-do list are kept in the maintainer's private notes (see "Context outside the repository" in `AGENTS.md`). An agent without access to them works from this repository and asks the maintainer for anything else.
