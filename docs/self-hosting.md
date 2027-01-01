# Run WeGrocery for your group

This guide takes a group from nothing to a working WeGrocery without
touching the code: one Vercel project, one Neon database, one email domain.
Everything else (online payments, Google sign-in, error reporting) can be
added later.

**How long it takes.** Set aside 2 to 4 hours if you have already used GitHub
and added DNS records to a domain (an estimate, not a timed run). The deploy
itself is a matter of minutes: the time goes into opening the accounts,
verifying the email domain, and entering members and products. If DNS records
are new to you, ask someone who manages your group's website or email to be
there for step 2.

The app tells you at every step what is still missing: admin → Impostazioni
→ *Configuration status*, or `npm run doctor` from a checkout with your
environment. It shows variable names and states, never a value.

## What you need

- A **GitHub** account (the deploy copies the code into a repository of yours).
- A **Vercel** account, on the plan that fits your group: see
  [Which Vercel plan](#which-vercel-plan) before you start.
- **A domain of your own, with access to its DNS records.** This is required,
  not optional: members sign in with a link sent by email, and Resend sends
  only from a domain you have verified. A Gmail address or the free
  `vercel.app` address will not do. A subdomain of a site you already have
  (`mail.riverside.example`) works.
- A **Resend** account ([resend.com](https://resend.com)), which sends those
  emails. Its free plan has a daily limit (100 emails when this was written),
  and WeGrocery stops ordinary notices before it (`MAIL_DAILY_CAP`, see
  [upgrading.md](upgrading.md)): invite a large group over a few days.
- The group's name, logo and colours (optional, see step 4).

The database is created for you on **Neon** during the deploy.

### Which Vercel plan

Vercel's free Hobby plan is only for "personal or non-commercial use"
([terms](https://vercel.com/legal/terms)), and its
[fair use guidelines](https://vercel.com/docs/limits/fair-use-guidelines)
count as commercial a site that earns money for anyone involved in making it,
or that asks its visitors for payments. This is how we read them, not legal
advice; Vercel decides, and the rules can change:

| Your group | Plan |
|---|---|
| Volunteers, paid in cash or by bank transfer outside the app, installed by a member for free | Hobby is probably fine |
| Volunteers, with card payments (Stripe) switched on | Unclear: ask Vercel support in writing first, or take Pro |
| A co-op or shop that sells, or an installation you pay someone for | Pro |

Pro is a monthly fee per seat: see [Vercel's pricing](https://vercel.com/pricing).
The app works the same on both.

## 1. Deploy

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fflylabs-ai%2Fwegrocery&project-name=wegrocery&repository-name=wegrocery&env=AUTH_SECRET%2CCRON_SECRET%2CBOOTSTRAP_ADMIN_EMAIL%2CRESEND_API_KEY%2CMAIL_FROM%2CMIGRATE_ON_BUILD&envDefaults=%7B%22MIGRATE_ON_BUILD%22%3A%22true%22%7D&envDescription=AUTH_SECRET%20and%20CRON_SECRET%3A%20two%20different%20values%2C%20run%20openssl%20rand%20-hex%2032%20twice.%20BOOTSTRAP_ADMIN_EMAIL%3A%20your%20address%2C%20it%20becomes%20the%20first%20admin.%20RESEND_API_KEY%20and%20MAIL_FROM%3A%20email%20from%20a%20domain%20verified%20on%20Resend.%20Keep%20MIGRATE_ON_BUILD%3Dtrue.&envLink=https%3A%2F%2Fgithub.com%2Fflylabs-ai%2Fwegrocery%2Fblob%2Fmain%2Fdocs%2Fself-hosting.md%232-the-variables-the-deploy-asks-for&stores=%5B%7B%22type%22%3A%22integration%22%2C%22protocol%22%3A%22storage%22%2C%22integrationSlug%22%3A%22neon%22%2C%22productSlug%22%3A%22neon%22%7D%5D)

The button walks you through:

1. **Git repository**: Vercel creates a copy of WeGrocery in your GitHub
   account. Name it as you like.
2. **Neon**: add the database it proposes: pick the region closest to your
   members, switch **Auth off** (WeGrocery has its own sign-in; Neon Auth
   would only add tables and variables you do not use) and keep the free
   plan, enough to start. It sets `DATABASE_URL` on the project for you.
3. **Environment variables**: the six in step 2 below. Verify the email domain
   first (end of step 2): it is the part that can take time.
4. **Deploy**. The build applies every migration to the empty database
   (`MIGRATE_ON_BUILD`), then the app goes live at
   `https://<project>.vercel.app`.

The app connects as the database owner. Once it runs, you can give it a
restricted role that cannot change the schema: see *Restricted database
role* in [upgrading.md](./upgrading.md).

Vercel may start a first build before your variables are saved. That build
runs without them and does not create the tables: when the project shows
them under Settings → Environment Variables, open Deployments → ⋯ →
**Redeploy** on the latest one. The redeploy applies the migrations.

## 2. The variables the deploy asks for

| Variable | What to put |
|---|---|
| `AUTH_SECRET` | A random key that signs the sessions. Generate it with `openssl rand -hex 32` and keep it: changing it signs everyone out. |
| `CRON_SECRET` | Another random key, made the same way (at least 32 characters, not the same as `AUTH_SECRET`). It lets the scheduled jobs run: planned cycles open by themselves and members are reminded of an order left unconfirmed. |
| `BOOTSTRAP_ADMIN_EMAIL` | Your email address. The first time you sign in with it you become the group's admin (step 3). |
| `RESEND_API_KEY` | An API key from Resend → API Keys, with permission to send. |
| `MAIL_FROM` | The sender of every email, on a domain verified on Resend, e.g. `Riverside GAS <noreply@riverside.example>`. |
| `MIGRATE_ON_BUILD` | Leave `true`: every production build applies the new migrations first, so an update is just a redeploy. Preview builds never migrate. |

To verify the domain on Resend: Resend → Domains → Add domain, then add the
DNS records it shows at your domain provider. It often takes minutes, but a DNS
change can take hours to be seen. Until the domain is verified no email
leaves, so nobody can sign in, you included.

No `openssl` on your computer? Any password manager can generate a random
password of 40 or more letters and digits: use one for each key.

## 3. Become the admin

1. Open the app and enter the address you put in `BOOTSTRAP_ADMIN_EMAIL`.
2. Open the link in the email: you are in, as admin.
3. Open admin → Impostazioni → *Configuration status*. *First admin* now says
   the variable is no longer needed: remove `BOOTSTRAP_ADMIN_EMAIL` from the
   Vercel project (Settings → Environment Variables). It is ignored anyway
   as soon as the group has an active admin.

Any other address that tries to sign in gets an email saying it is not a
member: members are added by an admin (step 5).

## 4. Your group's name, logo and colours

The simplest way is in the app: after your first sign-in, Admin offers a
**first-run setup** (also at `/admin/avvio`) that walks you through name,
logo, colours, contacts, payments and "Our group", then checks that email
and Stripe work. Everything stays editable in Admin → Impostazioni.

Language, currency and time zone are chosen once, in the environment. The
same identity can also be given as a starting point there (the app's
settings win over it). Add these in Vercel → Settings → Environment
Variables, then redeploy (Deployments → ⋯ → Redeploy): they are read when
the app is built.

- `NEXT_PUBLIC_BRAND_JSON`: the group's identity as one line of JSON. Start
  from [brand.example.json](brand.example.json); every field is optional and
  falls back to WeGrocery's.

  | Field | Meaning |
  |---|---|
  | `appName`, `shortName` | Full name, and the short one for the home screen icon |
  | `description`, `orgName` | Description for search engines; legal name in email signatures |
  | `locale` | `"en"`, `"it"`, `"es"` or `"fr"`: the language of the app, the guides and the emails (the in-app changelog is in English for `es` and `fr`) |
  | `currency` | ISO code, e.g. `"EUR"` |
  | `logoUrl` | The logo: `/logo.png` is WeGrocery's, or the absolute URL of yours (square works best) |
  | `headerShowName` | `false` when the logo already contains the name |
  | `flylabsSignature` | `false` hides "by flylabs.ai" at the foot of the app, on the sign-in page and in emails (on by default; admins can also switch it in Impostazioni) |
  | `supportEmail`, `techEmail` | Who members and admins write to |
  | `archiveCcEmail` | Copy of every supplier order email, or `null` |
  | `privacyUrl`, `termsUrl`, `membershipUrl` | Absolute links to the privacy notice, the terms of service and the membership page, or `null`. Admins can ask members to accept the privacy notice and terms on their next sign-in (Impostazioni > Gruppo) |
  | `minBalance` | Default credit limit (e.g. `-50`), or `null`; admins can change it in Impostazioni |
  | `bankTransfer` | `{ "holder": "...", "iban": "..." }` shown on the top-up page, or `null` |
  | `theme` | Hex colours: `primary`, `primaryLight`, `accent`, `accentLight`, `background`, `frame`. Without it, a group with its own `appName` gets the neutral orange and teal; the WeGrocery green is only for the WeGrocery name |

  The text colour on buttons is computed for readability. A field the app
  does not know (a typo), a colour that is hard to read or a value of the
  wrong type shows up in *Configuration status*. A brand that is not valid
  JSON stops the build, with the reason in the build log.
- `NEXT_PUBLIC_TIME_ZONE`: an IANA time zone, e.g. `Europe/Lisbon`, if the
  group is not on `Europe/Rome` time.
- `APP_BASE_URL`: the app's address for the links inside emails, e.g.
  `https://gas.riverside.example`, when you use your own domain (Vercel →
  Settings → Domains). Without it emails link to the `vercel.app` address.

## 5. Members

Admin → Soci: add each member with name, email and role (and, if they use
two addresses, the second one as alias), then *Invite*: they receive a
sign-in link.

## 6. Check

- Admin → Impostazioni → *Configuration status*: nothing required is
  *Missing*.
- `https://<your app>/api/health` answers `{"ok":true,...}` with the version.
  It only says that the app reaches its database, not that the tables are
  there: if it answers ok but signing in fails, look for the migrations in
  the build log and redeploy (end of step 1).

## Optional integrations

All of them can be added at any time: set the variables, redeploy, and check
*Configuration status*.

### Online payments (Stripe)

Members top up their balance (or pay each order, depending on the payment
mode chosen in Impostazioni) by card.

The simplest way needs no variables: an admin opens Admin → Impostazioni →
*Collegamento a Stripe* and pastes a restricted key of the group's own Stripe
account (Checkout Sessions write, PaymentIntents read, Refunds write, Webhook
Endpoints write). The app checks it, creates the webhook endpoint itself and
stores both secrets encrypted with a key derived from `AUTH_SECRET` (rotating
`AUTH_SECRET` means connecting again). It needs `APP_BASE_URL` (or Vercel's
production URL) so Stripe knows where to post.

Alternatively, whoever hosts the app sets the variables below; they take
priority, and the in-app card then only says Stripe is configured by the host.

1. Stripe → Developers → API keys: put the secret key in
   `STRIPE_SECRET_KEY`. Live keys (`sk_live_…`) work only on the production
   deployment, test keys (`sk_test_…`) everywhere else.
2. Stripe → Developers → Webhooks → Add endpoint:
   `https://<your app>/api/stripe/webhook`, with the events listed in
   *Configuration status* (`REQUIRED_STRIPE_EVENTS` in
   `lib/payments/config.ts`).
3. Put the endpoint's signing secret in `STRIPE_WEBHOOK_SECRET`.

### Sign in with Google

An extra to the email link. Google Cloud Console → APIs & Services →
Credentials → OAuth client of type *Web application*, with redirect URI
`https://<your app>/api/auth/callback/google`. Set `AUTH_GOOGLE_ID` and
`AUTH_GOOGLE_SECRET`.

### Error reporting (Sentry)

`SENTRY_DSN` of a Sentry project: server errors are reported without member
data. Vercel's Sentry integration works as is: it sets `NEXT_PUBLIC_SENTRY_DSN`,
which the app reads when `SENTRY_DSN` is not set. Skip its log drain (it would
forward every log line) and its SDK setup steps (the app already has them).

### Anonymous stats for an operator console

If you run several groups from an operator console (the maintainer uses the
FlyLabs Console, a separate private app), set `INSTANCE_STATS_SECRET` (`openssl rand -hex 32`) on each
installation and give the same value to the console: it then reads counts
only (members, cycles, orders, version, configuration states), never names,
addresses or amounts. Without the variable the endpoint answers 404.

### Planned cycles opening by themselves

`vercel.json` runs a Vercel Cron once a day (05:00 UTC) on
`/api/cron/open-cycles`: a planned cycle with firm dates opens on the morning
of its planned day and members are told, as when an admin taps "Open the
orders"; with no products it stays planned and is tried again the next morning.
It needs `CRON_SECRET`, which the deploy asks for (step 2). An installation
made before that sets it (`openssl rand -hex 32`) on the Production
environment and redeploys; without it the route answers 404 and admins open
planned cycles by hand. It works on the Hobby plan (Vercel then runs it at
some minute of that hour).

The same run completes the card cycles with nothing left to do: accounts
settled, every pickup marked, no refund pending, 7 days since the last pickup.

### Unconfirmed order reminders

After migration `0055_draft_reminders.sql`, the same `CRON_SECRET` also enables
`/api/cron/draft-reminders`. It has two daily entries in `vercel.json`, at
05:00 and 17:00 UTC. Members with a new order or changes still to confirm are
reminded once per cycle, while the deadline is between 1 and 30 hours away.
Both app and email channels are on by default for this category; members can
change them in Profile → Notifications. No email is sent without the usual
email configuration. Without `CRON_SECRET`, the route answers 404.

`crons` in `vercel.json` holds only daily entries (cycles, reminders and two
retries after the reminders), because the Hobby plan refuses the deploy when a
cron job runs more than once a day. The hourly push retry is under `schedules`
(see Web Push). Vercel supports multiple entries on the same route, and Hobby
allows up to 100 jobs per project; each may run at any minute of its hour. See the official
[cron configuration](https://vercel.com/docs/schedules/cron-jobs/manage-cron-jobs#reading-the-cron-schedule-header)
and [limits](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing).

### Web Push

Push requires the service worker, a VAPID key pair and contact, and a permitted
deployment. See [Web Push operations](./push.md) for the environment variables
and pilot controls. The draft reminder run books one push job per consenting
device of the account holder and sends it right away; `/api/cron/push-deliveries`
(hourly, plus 05:17 and 17:17 UTC after the reminders, same `CRON_SECRET`)
retries what is still pending. The hourly run is a
[Vercel Schedule](https://vercel.com/docs/schedules) (`schedules` in
`vercel.json`), which Hobby accepts up to every 15 minutes; if it does not run,
the two daily retries remain. There is nothing to remove from `vercel.json` on
either plan. Jobs stop one hour before the
order deadline, and rows older than 30 days are removed.

### Membership card check (WallyFor)

Specific to groups that manage their membership on WallyFor: with
`WALLYFOR_API_KEY` and `WALLYFOR_MERCHANT_ID` an active card is required to
sign in, and card holders join by themselves at their first sign-in.

## Staging and preview deployments

Only `main` (production) and `staging` (a preview) are deployed: `git.deploymentEnabled`
in `vercel.json` skips every other branch, because each kept deployment counts
toward the Hobby plan's Function Storage. Add a branch there to preview it. Outside production every
email is redirected to `EMAIL_REDIRECT_TO` (set it on the Preview
environment, never on Production): without it, emails are not sent there.
If previews share the production database, they see real data: the Neon
integration can give each preview its own database branch instead.

## Updating

New versions are published on
[github.com/flylabs-ai/wegrocery](https://github.com/flylabs-ai/wegrocery)
with notes in the CHANGELOG. Before updating, read
[upgrading.md](upgrading.md): it lists, per version, the migrations, new
variables and Stripe events.

The button copies the code into a new repository with a history of its own,
so the first update needs one extra step to link it to WeGrocery's. From a
clone of your repository:

```bash
git remote add upstream https://github.com/flylabs-ai/wegrocery.git
git fetch upstream
git merge -s ours --allow-unrelated-histories --no-edit upstream/main
git read-tree -u --reset upstream/main
git commit -m "Update WeGrocery"
git push
```

This replaces the code with the new version (the group's identity lives in
environment variables, not in the code) and links the two histories. Every
later update is just:

```bash
git pull --no-rebase --no-edit upstream main
git push
```

Keep `--no-rebase`: without it Git may stop with "Need to specify how to
reconcile divergent branches", because your repository has commits of its own
(the link above is one). If Git reports a conflict, you have changed a file
that the new version changes too: `git merge --abort` puts everything back.

The push triggers a production build, which applies the new migrations
first (`MIGRATE_ON_BUILD`). Take a backup before (Neon → Branches → create a
branch from production) if the release notes ask for one.

If Vercel marks the deploy of a push as **Blocked** (on the Hobby plan, when
the commit's author is not a member of the Vercel team), create a Deploy Hook
(Vercel → your project → Settings → Git → Deploy Hooks, branch `main`) and
save its URL as the `VERCEL_DEPLOY_HOOK` secret of your GitHub repository
(Settings → Secrets and variables → Actions): the `Vercel Deploy Hook`
workflow then starts the deploy after every push to `main`.

Prefer updating from GitHub's web interface? Fork the repository instead of
using the button, then import the fork in Vercel (Add New → Project), add
Neon from the project's Storage tab and set the variables of step 2 by hand:
*Sync fork* on GitHub then brings in each new version.

For your own off-site backups, `scripts/create-backup-role.mjs` creates a
database role that reads the data and cannot change it, sign-in tables
excluded. Steps: [agents/database.md](agents/database.md#backup--restore),
"The role for a backup".

## Developing

To run WeGrocery on your computer or contribute, see
[SETUP.md](../SETUP.md).
