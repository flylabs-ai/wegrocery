# Web Push operations

## Enable by environment

Leave `PUSH_TRANSPORT` unset or set it to `simulated` on previews, staging
and demos. Set `PWA_SW_ENABLED=true` to register the service worker. Provision
a dedicated VAPID pair outside the repository with an approved Web Push
tool. Store `VAPID_PRIVATE_KEY` as a sensitive server-side variable, and set
`VAPID_PUBLIC_KEY` and `VAPID_SUBJECT` for the same deployment. The subject is
a contact address in `mailto:` or HTTPS form.

With the variables loaded in the operator's shell, run
`node scripts/vapid-check.mjs`. It reports coherence and the first eight hex
digits of the public-key hash. On Vercel, check the push state in
`/api/health` or the signed instance stats. The FlyLabs signature
contract also exposes daily totals in the Console's standard counters.

Live delivery requires the exact value `PUSH_TRANSPORT=live` and a
non-demo Vercel Production deployment, or an explicitly segregated HTTPS
origin configured in `PUSH_SEGREGATED_ORIGIN`. For a segregated
installation on Vercel, use the branch origin (`VERCEL_BRANCH_URL`, for
example `https://<project>-git-staging-<team>.vercel.app`), which stays the
same across deploys; the single deployment origin (`VERCEL_URL`) also matches.
For self-hosting, use the exact origin configured in `APP_BASE_URL`.
Keep the segregated instance's database and VAPID keys separate. Use only
synthetic or sanitized data. Outside non-demo Production, an exact origin
also requires a non-empty `PUSH_PILOT_MEMBER_IDS` list. Only a listed person's
devices are eligible. Without the list, delivery stays simulated.

## What is sent

Two kinds of push share one queue (`push_deliveries`):

- the account holder's draft reminder, booked by the reminder cron;
- the **Telefono** channel of the four notification groups (payments, order
  to confirm, cycles, pickup): each in-app notice is followed by a push to the
  devices of each person who left that group on for the phone
  (`push_consents`, one row per person and group; linking a device writes the
  missing rows as "on" once). The push is
  booked with the notice (`lib/push/notification-queue.ts`), sent after the
  response and retried by `/api/cron/push-deliveries`; it is dropped after 12
  hours or once the notice is read in the app. With push off, the retry answers
  `{"ok":true,"push":"off"}` without opening the database, so it does not wake it.

Phone notifications show what happened, the cycle and details like an amount
or pickup time where available. In Profile → Notifications, turn off **Show
notification details** to show only a generic alert on all of your devices.
The queue reads this personal choice when it checks a delivery. It is on by
default and stored separately from phone channel choices in `push_consents`.
Showing details never enables delivery. After a delivery adjustment commits,
booking checks App again before scheduling any phone notifications.

For both kinds, the person's **App** channel must be on at booking and when
the queue checks the job for delivery. The queue marks ineligible jobs as
skipped. Turning App back on restores the effect of the saved Phone choice
for future alerts.

"Invia una notifica di prova" in Profile → Notifications sends one test push
to the person's own devices, at most one a minute (`lib/push/test-send.ts`).

## Production pilot

Configure `PUSH_PILOT_MEMBER_IDS` separately in Production. Start with the test
account holders for Federico and Cesare. Enter their signed-in person IDs
as a comma-separated list in the hosting dashboard. Observe daily delivery
and failure totals for 7–14 days. With approval, remove the variable and
redeploy to end the restriction. An explicitly empty pilot list permits
no recipients.

## Diagnose delivery

Use daily UTC totals to compare simulated, accepted, expired, skipped,
failed and opened events. An acceptance means the provider accepted the
message. A 401 or 403 calls for a VAPID pair and contact check, then a check
that devices subscribed with the current public key.

On iOS or iPadOS, add the site to the Home Screen, open it from there, and
enable notifications from the app settings with a tap. Check system
notification permission, Focus settings, the installed origin, and whether
the service worker is registered. Disconnect and re-enable a stale device
after checking the configured key.

## Stop, rotate or roll back

Set `PUSH_TRANSPORT` to `simulated` and redeploy to stop live delivery.
Verify the new push state in health. To rotate VAPID keys, stop delivery,
set the replacement pair and contact, check coherence, and redeploy.
Ask pilot members to disconnect and re-enable devices so their browser
subscribes using the new public key. Confirm the replacement subscriptions
before restoring live delivery.

For a worker rollback, set `PWA_SW_ENABLED=false` and redeploy. The app
unregisters its worker when clients next load it. Restore the last known
working worker and set `PWA_SW_ENABLED=true` to register it again.

## Invites

Home offers the install in two steps, kept per browser in localStorage (no
server state): the install banner (from the second visit, also a row in the
"Order sent" sheet) and, from the installed app only, the phone alerts card
(`components/push-invite.tsx`, needs `VAPID_PUBLIC_KEY`). "Later" hides an
invite for 14 days and it returns at most twice, "No thanks" for good
(`lib/pwa/invite-schedule.ts`). `NEXT_PUBLIC_INVITE_MEMBERS=false` turns them off.

Both invites add to anonymous daily counters in `usage_events`
(`invite_install_*` and `invite_push_*`: `shown`, `accepted`, `later`,
`never`), listed in Admin → Statistics and sent to the FlyLabs Console as
30-day totals (`inviteInstallShown30d` ...). "Shown" is counted once per
device each time an invite is offered, not on every visit. Closing the
browser's permission request counts as "later". On iPhone Safari does not
report an install, so "accepted" there is the first Home visit of the app opened
from the icon, including installs made without the invite.

## Families

Notices of the four groups (payments, draft reminder, cycles, pickup) are
written once per person of the account's family (`getFamilyRecipients` in
`lib/notifications/dispatch.ts`), each with that person's own App, Email and
Phone choices; admin-only notices (unknown types) stay with the account
holder. The holder's draft-reminder push keeps its own booking
(`bookDraftReminderPushes`); a relative's rides on their notice. Before sending a reminder, both paths require an open cycle with more than an hour left, an outstanding draft for the holder and no pending order payment. A person who joined a family saves their own preferences and reads only
their own notices (`notificationOwners`).
