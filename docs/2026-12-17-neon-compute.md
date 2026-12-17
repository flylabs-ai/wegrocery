# Neon compute budget, 2026-12-17

## First experiment

Move hourly push recovery from :17 to :02 UTC to share an existing hourly wake window. Keep 05:17 and 17:17 because reminders run on the hour and transient failures wait five minutes. This adds two calls per day. Notification dispatch still runs immediately via after(). Four or six hour polling would leave fewer attempts within the 12 hour notification lifetime and could miss draft jobs that expire one hour before close. A local pending flag cannot reliably coordinate serverless instances.

Estimate savings as displaced isolated windows times five minutes times minimum CU divided by 60, less extensions of shared windows. Recheck after monitor changes. Compare claimed, retry, left and expired jobs, reminder latency and wake counts against the previous week. Restore the former hourly schedule if delivery degrades or wake time grows.

## Next options in priority order

1. For a frequent monitor consider a static liveness route with no database access. The anonymous root redirects without SQL but following it loads group branding and settings. Keep database readiness and push totals uncached for deploy checks and daily probes. Moving the monitor alone could leave the hourly retry as the wake source. Evaluate both together.
2. Opening, morning reminders and daily health already share 05:00 UTC. Moving the 03:00 backup saves at most one isolated idle tail at minimum capacity. Preserve backup isolation unless restore timing and load permit a change.
3. Profile slow sessions and aggregate SQL counts before tuning. Home loads six core data helpers plus balance, identity, session and at least two calls per open cycle. Batch repeated reads first. Foreground refresh already waits five minutes and skips order edits. Preserve freshness. Launch counters require active membership. Deferring a write alone still wakes compute. The shared client uses Neon HTTP. Check transaction duration during sustained use before blaming idle connections.
4. Only trial a 0.5 CU ceiling if measured CU exceeds the runtime floor materially. Require owner approval, peak latency and timeout checks and a rollback to the prior limit.
5. Separate staging only if its sustained share threatens the budget and independent Free eligibility is confirmed. Moving paid compute alone saves no runtime and complicates fixtures, preview credentials and migrations. Keep demo, example and restore tests independent. Verify CI target separately. Keep the ledger and invariants together.

## Weekly review

Every week fetch hourly compute_unit_seconds for all branches in UTC, including temporary branches. Archive totals before the 168 hour horizon, backfill gaps with daily data and reconcile with project totals. Divide seconds by 3600. Exclude incomplete days and flag missing buckets. Pair successful start and suspend operations per endpoint, clip to day boundaries and compare with aggregate runtime logs within a few seconds. Separate overlapping traffic from avoidable idle tails. Compare CU-hours with active hours times minimum CU to detect scaling.

After four complete representative weeks including order peaks, require a mean below 3 CU-hours per day, aim below 2. Require the projected 31 days plus a 10% buffer to fit 100 CU-hours, check storage and recovery limits and seek owner approval before any plan change. Recheck weekly after a downgrade using operation durations and quota counters if consumption metrics become unavailable.
