# Reliability fixes and operational follow-up

The frontend rejects obsolete monitoring responses, bounds operational requests,
locks snapshot exports while they run, and expires private sessions on a 401.
Chart times use PHT, admin charts provide readable data tables, Status appears in
every public navigation menu, and long public periods disclose rolling-history
limits beside the charts. Leaving edited pages uses the themed save/discard dialog.
Browser-controlled tab closing and refreshing retain the native browser warning.

No email tests or deliveries are part of this work. Prediction alerts remain
disabled pending real forecast validation.

Verification: production build, 27 selected automated tests, the mocked
reliability browser suite and 329 public dashboard assertions passed. The
selected checks exclude email tests. The reliability suite blocks email and
maintenance endpoints and all external requests; database backup tests replace
`pg_dump` with a fixture and never connect to a database.

## Independent maintenance

The minute scheduler is implemented in `scripts/maintenance-scheduler.cjs`.
Vercel's daily cron is only a fallback. Use `npm run maintenance:plan` with the
operator's environment file to inspect the target. `npm run maintenance:prepare`
installs the job **inactive**, without making HTTP requests or sending messages.
Preparing an existing job also disables it. Both commands accept the environment
file as the next argument after `--`.

Activating the job with the explicit `install` command remains an operational
step: it can process saved email jobs. It was not activated or tested here.

## Complete PostgreSQL backup

`npm run backup:postgres` prints a plan without reading credentials or connecting.
With the matching PostgreSQL client tools installed, an operator can run:

```powershell
npm run backup:postgres -- --run C:\protected-backups\heatsafe.dump .env.vercel.local
```

The tool exports the entire private `heatsafe` schema, including operational
documents, sessions, audit, readings and forecasts. It uses verified remote TLS,
passes credentials through the child process environment, and refuses to
overwrite an existing backup. Use the direct or session connection, not port
6543's transaction pooler. Protect the output: the database archive is not
encrypted by this tool. The UI's encrypted operational download remains separate.

Restore into an isolated empty database using `pg_restore --exit-on-error
--single-transaction --no-owner --no-privileges`, then check schema versions,
record counts, account/session handling and the application's archive queries.
Supabase Vault/cron extensions and secrets are separate recovery prerequisites.
No live database dump or restore has been performed here.
