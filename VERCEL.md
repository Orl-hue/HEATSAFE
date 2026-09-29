# Vercel Hobby + Supabase Free

Prepared for a personal, non-commercial thesis/demo. The backend conversion is
implemented; actual database credentials, deployment and live verification are
still required. No cloud schema or local records are changed automatically.

## Architecture

Vercel serves the React build at `/` (public) and `/admin` (administrator login).
`api/index.js` serves `/api/*` on the same domain. Supabase stores accounts,
sessions, settings, rate limits, state, incidents, the email queue, audit journal,
readings and forecasts. Vercel rejects file storage instead of losing records.

## 1. Prepare the existing Supabase project

Use Supabase's **Connect** dialog to obtain the actual database host, port,
username, database and password privately. API URLs and API keys are not database
credentials. Use the **session pooler** (usually 5432) for setup, and the
**transaction pooler** (usually 6543) for the Vercel runtime. Copy the hostname
from the dashboard. Connections verify TLS; do not disable certificate checks.

Create a gitignored `.env.vercel.local` using `.env.example` as a field reference.
Set the setup database credentials plus ADMIN_USERNAME and a unique
ADMIN_PASSWORD of 12–128 characters. Leave Firebase and BACKUP_DIR unset. Keep
the existing local `.env` unchanged. Inspect the target first:

```powershell
node --env-file=.env.vercel.local scripts/postgres-setup.js check
```

For a project with no `heatsafe` schema:

```powershell
node --env-file=.env.vercel.local scripts/postgres-setup.js init
node --env-file=.env.vercel.local scripts/postgres-setup.js upgrade
```

If stage 1 already exists, run only `upgrade`. If both migrations exist, skip
both. Commands refuse existing objects; never delete a schema to resolve setup
errors. No migrations run automatically during deployment.

Choose one initialization path for **empty operational tables**:

- New demo, with one administrator and no invented readings:

  ```powershell
  node --env-file=.env.vercel.local scripts/postgres-bootstrap.js --apply
  ```

- Preserve the local installation: stop its backend, back up DATA_DIR, preview
  the import, then apply it:

  ```powershell
  node --env-file=.env.vercel.local scripts/postgres-import.js --source C:\absolute\path\to\data
  node --env-file=.env.vercel.local scripts/postgres-import.js --source C:\absolute\path\to\data --apply --server-stopped
  ```

Both paths refuse populated operational tables. Import preserves local files
and existing password hashes; it does not reconstruct relational history from
rolling charts. Changing ADMIN_PASSWORD never replaces an existing account.

Create a dedicated database login `heatsafe_runtime` with a unique password and
no administrative or RLS-bypass privileges. Grant it runtime access:

```sql
GRANT USAGE ON SCHEMA heatsafe TO heatsafe_runtime;
GRANT SELECT ON heatsafe.schema_version, heatsafe.risk_classifications TO heatsafe_runtime;
GRANT SELECT, INSERT, UPDATE ON heatsafe.sensor_nodes TO heatsafe_runtime;
GRANT SELECT, INSERT ON heatsafe.sensor_readings, heatsafe.predicted_heat_index TO heatsafe_runtime;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA heatsafe TO heatsafe_runtime;
GRANT SELECT, UPDATE ON heatsafe.app_documents TO heatsafe_runtime;
GRANT SELECT, INSERT ON heatsafe.operation_events TO heatsafe_runtime;
```

Use that role's transaction-pooler credentials in Vercel. Keep `heatsafe` out of
Supabase's exposed Data API schemas. Browser database access is unnecessary.

## 2. Configure the existing Vercel project

Connect this repository at its root. `vercel.json` selects Vite, `npm ci`,
`npm run build`, and output directory `dist`. Select Node.js 24.x (22.12+ also
works). The function region is `sin1`; align it with your Supabase region if
different. Vercel runs a function, not a persistent Docker/`npm start` process.

Set these **private server variables**, never prefixed with `VITE_`:

| Variable | Value |
| --- | --- |
| NODE_ENV | production |
| APP_STORAGE | postgres |
| HISTORY_STORAGE | postgres |
| POSTGRES_HOST / POSTGRES_PORT | Transaction pooler host and port |
| POSTGRES_DATABASE / POSTGRES_USER / POSTGRES_PASSWORD | Runtime-role connection values |
| ADMIN_USERNAME / ADMIN_PASSWORD | Initial administrator settings |
| SESSION_SECRET | Independent random secret, at least 32 characters |
| SENSOR_KEY_HASHES | JSON mapping each node ID to SHA-256 of its unique key |
| CRON_SECRET | Independent random secret, at least 32 characters |
| TRUST_PROXY | 1 on Vercel; the platform supplies the forwarding header |

Vercel automatically supplies `VERCEL=1`. If a trusted CA is needed, set
POSTGRES_SSL_CA_PEM to multiline PEM or PEM containing literal `\n` escapes.
Generate each secret separately in your private terminal:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Follow [SECURITY_HARDENING.md](SECURITY_HARDENING.md) for device-key provisioning:
the ESP32 receives its original key, and SENSOR_KEY_HASHES contains only hashes.
Leave BACKUP_DIR, GOOGLE_APPLICATION_CREDENTIALS, FIREBASE_DATABASE_URL and the
development-only SENSOR_API_KEY unset. Set SMTP variables only when testing email
and configure approved recipients in Settings. Optional BACKUP_KEY enables small
encrypted operational exports; SQL history requires separate database backups.

Preview deployments should use a separate test database and no operational
devices/email recipients. Do not let experimental code mutate production data.
Missing credentials cause the API to fail closed. The free Supabase allowance
can accommodate one demo project plus one isolated test project.

Use the existing project's Git integration or sign in and link through the CLI:

```powershell
vercel login
vercel link
vercel deploy
```

Select the **existing** project when linking. Verify the preview before
`vercel deploy --prod`. `.vercelignore` excludes local records and secret files
from CLI uploads. No passwords or keys belong in Git or chat.

## 3. Verify the live deployment

1. `/api/ready` returns 200 with `{"ready":true}`.
2. `/` loads without login; `/api/public/dashboard` returns only public location
   readings. Empty storage displays an empty state, not fabricated values.
3. Private APIs reject anonymous requests. `/admin` accepts an active admin.
4. Save a setting and reload. Test logout, account disabling and password-change
   session revocation. PostgreSQL sessions survive function replacement until
   their 30-minute idle or 12-hour absolute expiry.
5. Send one authorized test node reading; verify the receipt, public display,
   history entry and sampling configuration. Use an identifiable test node.
6. Check maintenance in Vercel's cron dashboard. `/api/maintenance` returns 401
   without its bearer secret; do not put that secret in a URL.
7. Update ESP32 SERVER_BASE_URL to the final HTTPS domain and verify certificate
   trust and network time. Preview deployment protection may block devices; the
   final public page and sensor endpoint must be reachable without Vercel login.
   Application credentials still protect privileged actions.

## Free-plan behavior

Public pages refresh every 60 seconds, admin state every 30 seconds, and incident
lists every 60 seconds. Hidden pages pause polling. Public database reads exclude
rolling histories and account documents to reduce egress.

There is no perpetual server timer. Successful sensor requests and admin state
requests schedule maintenance using Vercel `waitUntil`. A database lease limits
it to once per minute and one queued email job per run. A daily Hobby cron is a
fallback. If all devices stop and no admin polls, offline detection/email can
wait until the daily job. Public freshness still marks old readings unavailable.
SMTP acceptance followed by a failed DB commit can cause a duplicate retry;
email transport is at least once, not a guaranteed delivery channel.

Concurrent updates are serialized by transaction locks. Busy/unavailable storage
returns 503 without acknowledging uncommitted data. This is intended for a small
thesis workload. A public page left open continuously makes about 43,200 API
calls per 30 days; a node reporting every minute adds another 43,200. Monitor
invocations, CPU, bandwidth and storage rather than assuming unlimited use.

Supabase Free currently has 500 MB database storage and pauses after one week of
inactivity. No automatic data deletion is enabled. Export and plan retention
before storage fills. Database backups must be kept outside Vercel's filesystem.
Large reports/backups exceed Vercel's response limit; narrow report filters or
use database export tools.

## Validation limits and references

`npm run check` builds the client and runs regression tests, including shared
sessions, rate limits, transactional serialization/rollback and API adaptation.
Cloud transaction tests use a test double: they do not verify the actual Supabase
connection, permissions, pooler or Vercel build. Run isolated live database tests
from [SUPABASE.md](SUPABASE.md), then perform the live checks above.

Official references checked 29 September 2026:
[Vercel Hobby](https://vercel.com/docs/plans/hobby),
[Node functions](https://vercel.com/docs/functions/runtimes/node-js),
[waitUntil/database pools](https://vercel.com/docs/functions/functions-api-reference/vercel-functions-package),
[Hobby cron limits](https://vercel.com/docs/cron-jobs/usage-and-pricing),
[Supabase connections](https://supabase.com/docs/guides/database/connecting-to-postgres),
[Supabase Free](https://supabase.com/pricing).
