# H0-W local acceptance fixture

Use Node 24, npm, PostgreSQL server binaries (`initdb` and `pg_ctl` on PATH or Homebrew PostgreSQL 17) and Chromium. Run as a regular user. From the repository root:

```sh
npm ci
npx --no-install playwright install chromium
npm run test:h0
```

Only the installation needs network access. The command starts a new private Unix-socket cluster and a temporary Next development server on IPv4 loopback. Missing binaries or missing browser fail the job. No application environment file is needed. The existing remote integration suite is separate.

The migration owner creates an empty database and applies the real migrations twice. A restricted application role serves each Neon HTTP request through local pg. The bridge handles the raw array responses, parameterized queries and transaction batches exercised here. It does not emulate Neon infrastructure. Browser tests use the published auth route and Better Auth email verification with synthetic addresses. The mailbox stores the confirmation link in memory. A fixture-only identity route checks the real session, account and section policy. No test route or sign-in shortcut is registered in the app.

The isolated Next tree copies only the sources required for auth. It replaces the email transport and configures Neon in that copy. Next's npm metadata lookup is simulated and its upgrade advisory lookup returns unavailable. This suite is not a dependency audit. Server workers inherit a network guard. Browser requests, redirects and workers are checked. Expected negative probes use separate logs. Any other recorded violation fails the run even if the request error was caught.

Reuse `database(t)`, `fixture(t, db)` and `guardPage` from the acceptance test. For a new flow, wire its outbound adapter to an in-memory provider before adding the route to the temporary tree. The provider tests cover delay, failure, duplicates and delivery order. Google OAuth, push, payments and full member pages are not exercised by these identity tests.
