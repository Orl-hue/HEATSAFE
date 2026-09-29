# Supabase / PostgreSQL migration

Updated 30 September 2026. Supabase/PostgreSQL is the only SQL backend. Update
the submitted thesis database description and diagrams through the normal adviser
process; the original PDF has not been edited by this implementation.

## Status: Supabase/PostgreSQL is the only SQL backend

Implemented: an opt-in PostgreSQL observation/forecast archive, transactional
operational storage, authenticated history queries, schema validation and readiness checks.
Firebase and MySQL integrations have been removed. Local JSON mode remains for
development and tests; production deployments use Supabase/PostgreSQL. The default
history archive is still `HISTORY_STORAGE=disabled`. No live records are imported,
deleted or fabricated. The user has now supplied a Supabase project API URL;
database credentials are not configured or verified, and no connection or remote
schema change has been attempted by this implementation.

With `APP_STORAGE=postgres`, accounts, settings, auth throttles, incidents,
audit journal, email outbox, live state and sessions use PostgreSQL. File mode
remains the local default. Migration 2 and an explicit bootstrap/import populate
operational storage. The Vercel API adapter serves login and session endpoints;
see [VERCEL.md](VERCEL.md) for setup, limitations and remaining live checks.

## React/Vite settings versus database credentials

HEATSAFE is a React/Vite client with a Node.js backend, not Next.js. The requested
`@supabase/supabase-js` and `@supabase/ssr` dependencies are installed, but no
Supabase Auth or browser Data API client has been activated. `@supabase/ssr` is
for server-side rendering/cookie integration; it is not needed by the current
client-rendered frontend.

The dashboard's `NEXT_PUBLIC_SUPABASE_*` instructions target Next.js. A future
Vite Supabase client would instead read:

```dotenv
VITE_SUPABASE_URL=https://your-project-reference.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
```

These names are examples for a future client, **not settings consumed by the
current implementation**. A publishable key is intended for browser use but
does not authenticate a staff member or replace database credentials. Never use
a database password, secret key or service-role key in `VITE_*` variables. Do
not expose the private heatsafe archive schema to make a browser example work.

For the implemented PostgreSQL archive, use the backend-only `POSTGRES_*` fields
below. Installing SDKs or renaming frontend variables does not configure the
Vercel API or its database. Follow the [Supabase React guide](https://supabase.com/docs/guides/getting-started/quickstarts/reactjs)
only for the intended framework, without replacing HEATSAFE with its sample app.

## Create a project when ready

1. Create a Supabase account and a **Free** project. Choose a suitable region and
   save the database password in your password manager. Do not paste it in chat,
   screenshots, Git or frontend environment variables.
2. Open **Connect**. For a persistent Node backend on IPv4, use **Session pooler**.
   Direct connections require IPv6 or the provider's IPv4 option. Copy the actual
   host, port, database and username from the dashboard; do not guess them.
3. Put the following fields in the backend's secret environment (local `.env`
   for a local test). These are database credentials, **not** Supabase project
   API keys. No Supabase secret/service-role key is needed by this adapter.

   ```dotenv
   HISTORY_STORAGE=disabled
   POSTGRES_HOST=
   POSTGRES_PORT=5432
   POSTGRES_DATABASE=postgres
   POSTGRES_USER=
   POSTGRES_PASSWORD=
   POSTGRES_SSL_CA=
   ```

   Supply the values privately. Remote TLS certificate/hostname checks are
   mandatory. `POSTGRES_SSL_CA` optionally points to a trusted certificate file
   obtained from Supabase; mount that file on the backend if the default trust
   store is insufficient. Never disable certificate verification. Do not prefix
   these variables with `VITE_` or put them in the firmware.
4. Review the schema without connecting: `npm run postgres:plan`.
5. With a temporary migration account, run `npm run postgres:check` (read-only).
   Check the intended project privately before executing `npm run postgres:init`.
   Init creates only a new **heatsafe** schema. It refuses any existing heatsafe
   schema and never modifies Supabase's auth, storage or public schemas. DDL and
   the checksum are committed together or rolled back together. There is no
   automatic destructive reset or silent upgrade.
6. Create a separate least-privileged database login named `heatsafe_runtime`
   using your database administration workflow, with a unique secret and no
   superuser, role-creation, database-creation or RLS-bypass privileges. A database
   administrator can grant its archive access after successful initialization:

   ```sql
   GRANT USAGE ON SCHEMA heatsafe TO heatsafe_runtime;
   GRANT SELECT ON heatsafe.schema_version, heatsafe.risk_classifications
     TO heatsafe_runtime;
   GRANT SELECT, INSERT, UPDATE ON heatsafe.sensor_nodes TO heatsafe_runtime;
   GRANT SELECT, INSERT ON heatsafe.sensor_readings, heatsafe.predicted_heat_index
     TO heatsafe_runtime;
   GRANT USAGE ON ALL SEQUENCES IN SCHEMA heatsafe TO heatsafe_runtime;
   ```

   Switch the backend connection to that role. For Supabase session pooling,
   the username includes the project reference; follow the dashboard/provider
   connection instructions for custom roles. Do not run routine application
   traffic with the project administrator's database credentials.
7. **Keep this schema out of Supabase's exposed Data API schemas.** Access is
   through the authenticated HEATSAFE backend, not directly from browsers.
   Initialization revokes PUBLIC and existing anon/authenticated role access.
   Adding direct browser access later requires a separately reviewed RLS design;
   do not grant anonymous access to solve connection errors.

## Isolated integration test before activation

Use a **different test project/database** with no heatsafe schema. Configure only
`TEST_POSTGRES_HOST`, `TEST_POSTGRES_PORT`, `TEST_POSTGRES_DATABASE`,
`TEST_POSTGRES_USER`, `TEST_POSTGRES_PASSWORD`, and optional
`TEST_POSTGRES_SSL_CA`. The test never falls back to normal POSTGRES credentials.
Set `TEST_POSTGRES_CONFIRM=isolated-test-project` after checking that target.

```powershell
npm run test:postgres
npm run test:postgres -- --run
```

The first command only prints prerequisites. The explicit `--run` creates the
test schema, stores synthetic observations/forecasts, checks constraint rollback,
queries and reconnect persistence. Fixtures are retained for inspection; a
repeat run refuses the existing schema. No live email, device commands, account
updates or operational application writes are performed. A successful unit test
is not proof this live integration test has passed.

After separate integration and backup/restore verification, set
`HISTORY_STORAGE=postgres` on the intended **persistent-storage** installation,
restart, and check `/api/ready`, a real authorized device receipt and Reports >
Historical records. The application's existing encrypted file backup does **not**
include this database. Use a separately protected PostgreSQL backup and test its
restore. If credentials, TLS, schema or the configured archive are unavailable,
startup/ingestion must fail rather than silently revert to local history.

## Remaining live deployment work

- Follow [VERCEL.md](VERCEL.md) to initialize migration 2, bootstrap or import
  the operational records, and configure the runtime database role privately.
- Verify the actual pooler connection, TLS, privileges and backup/restore path.
  Supabase Auth is not substituted: existing administrator authorization,
  password hashing and session revocation are preserved.
- Deploy the prepared Vercel function and check login, public access, sensor
  receipts, session persistence, settings and the protected maintenance route.
- Test request-driven email/outage behavior. Vercel Hobby's daily cron cannot
  replace continuous monitoring when sensors and administrator polling stop.
- Plan retention before free storage fills. No automatic record deletion is
  introduced. Operational state and archives share a transaction in PostgreSQL
  mode; device retries after an ambiguous receipt can still create duplicates.

## Provider references and thesis limitations

The [Supabase Free plan](https://supabase.com/pricing) currently includes 500 MB
database storage, pauses after one week of inactivity and excludes automatic
backups. Track limits and arrange your own protected exports; this is a thesis
test deployment, not guaranteed emergency-service availability.

Connection choices follow [Supabase's connection guide](https://supabase.com/docs/guides/database/connecting-to-postgres).
API isolation follows [Supabase's API security guidance](https://supabase.com/docs/guides/api/securing-your-api).
The adapter uses [node-postgres TLS](https://node-postgres.com/features/ssl) and
[same-client transactions](https://node-postgres.com/features/transactions).
