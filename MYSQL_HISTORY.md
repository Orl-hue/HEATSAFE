# MySQL history: implementation and activation

Updated 10 September 2026. This phase stores new observations and issued forecasts in MySQL. It does **not** move staff accounts, settings, incidents, outbox or the live-state cache out of JSON/journal files. Existing local records are preserved; no backfill or automatic deletion is performed.

## Local prerequisites

The detected XAMPP executable is MariaDB 10.4.32, not the MySQL engine targeted by the thesis. Do not point the new archive at an arbitrary XAMPP database or reuse a root account. Obtain a dedicated MySQL 8.0.16+ instance and password-protected accounts privately. Do not send database passwords or sensor keys in chat.

`HISTORY_STORAGE=disabled` is the default. `mysql` requires all `MYSQL_HOST`, `MYSQL_DATABASE`, `MYSQL_USER`, `MYSQL_PASSWORD` fields, a valid optional `MYSQL_PORT`, and a trusted `MYSQL_SSL_CA` for non-loopback connections. No runtime schema creation or silent fallback is allowed. Unknown storage-mode spellings fail startup.

## Isolated database verification first

Provision a fresh empty database named `heatsafe_test_<unique_suffix>` with an account authorized only for that test database. Set `TEST_MYSQL_HOST`, `TEST_MYSQL_DATABASE`, `TEST_MYSQL_USER`, `TEST_MYSQL_PASSWORD`, and optional `TEST_MYSQL_PORT` / `TEST_MYSQL_SSL_CA` privately. These names never fall back to the normal MySQL settings.

```powershell
npm run test:mysql
npm run test:mysql -- --run
```

The first command explains prerequisites without connecting. The explicit `--run` initializes the empty test schema, saves a synthetic reading/forecast, tests constraint rollback and query/reconnect persistence. Existing tables cause refusal; no tables or rows are deleted. The resulting isolated database is retained for inspection. This test does not start the application, send email, command hardware, or use production stores. It has **not been run against a real database in this build** because test credentials were not available.

## Enable on the intended installation

1. Arrange protected MySQL backups and a witnessed restore test. The application's encrypted backup download and scheduler **do not include MySQL**; the Administration page warns about this limitation.
2. Configure an explicitly designated empty application database and a temporary migration account. Inspect `npm run mysql:plan`, run `npm run mysql:check`, then `npm run mysql:init` against that empty target. Setup refuses nonempty or partial targets. DDL is not automatically rolled back or deleted after failure.
3. Switch to a separate runtime account with only the required SELECT/INSERT/UPDATE privileges for archive tables, SELECT on `heatsafe_schema_version` and classification data; no CREATE/DROP/DELETE/GRANT privileges. Keep database access private. SQL version checks compare a normalized-LF migration checksum so new initialization works consistently across Windows/Linux. Old initialization checksums must be reviewed explicitly, not bypassed by editing the version table.
4. Set `HISTORY_STORAGE=mysql`, configure unique device keys and their server-side `SENSOR_KEY_HASHES` registry as described in SECURITY_HARDENING.md, build and restart. The shared `SENSOR_API_KEY` is development-only. Startup must reject an unavailable/mismatched schema. `/api/ready` must report 503 while the enabled archive is unreachable.
5. Verify actual device readings, query Reports → Historical records, restart and confirm persistence. Test a controlled database outage on the isolated test deployment: ingestion must fail without changing the operational state. Normal device retries are not proof of exactly-once processing.
6. Record the activation timestamp. Periods before it have no archive unless a separately verified importer is built and run. Do not label the remaining JSON-backed parts as fully migrated.

## Query and export behavior

`GET /api/history` requires a staff session and is rate-limited. Parameters: `kind=readings|forecasts`, optional `nodeId`, UTC ISO `from` (inclusive) and `to` (exclusive), `limit` 1–500, optional returned `cursor`. Ranges are at most 31 days. Duplicate/unknown parameters, malformed dates/IDs/cursors, and cursors reused with changed filters are rejected. Times are UTC in API/downloads; UI date selection and preview use Philippine time.

Pagination is by timestamp plus exact BIGINT ID, with a fixed maximum ID across pages. Do not run a concurrent backfill or another application writer while paging this deployment. The cursor is query-bound, not an authorization credential; every page still checks the staff session. The browser stops at 5,000 loaded records and explicitly marks partial exports. Narrow a query to obtain a complete report. Query failure never silently substitutes rolling in-memory history.

Readings store server receipt time, paired temperature/humidity/calculated HI, band and optional device diagnostics; device measurement time remains null because the current firmware does not authenticate such a timestamp. Forecasts store source-reading ID, issue/target time, horizon, value, band, method/version and `unvalidated` status. They do not enable prediction alerts.

## Reliability limits and remaining work

The reading and forecast share one database transaction, but subsequent file-backed incidents/outbox/cache do not. Commit acknowledgement loss can leave a committed archive record despite a rejected HTTP request; retries may create another receipt record. No automatic retry or deletion is attempted by the repository. Full transactional operational migration and durable device event IDs are later requirements.

Review database durability settings, disk capacity, access grants, key custody, retention policy and SQL recovery before operational use. Unit/browser checks with mocks cannot certify these properties. Runtime pooling follows [MySQL2 connection guidance](https://sidorares.github.io/node-mysql2/docs/examples/connections/create-pool); database transactions follow [MySQL commit/rollback semantics](https://dev.mysql.com/doc/refman/8.4/en/commit.html).
