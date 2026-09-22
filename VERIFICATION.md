# System verification

## September 22 Supabase/PostgreSQL stage 1

Production build and **83 automated tests passed**. Thirteen new checks cover
explicit credentials, verified remote TLS, opt-in provider selection, private
schema planning, guarded/transactional initialization, schema checksum checks,
paired reading/forecast writes, rollback/error redaction, bigint-safe pagination,
UTC/null/boolean mapping and Docker asset inclusion. Database calls in these
tests are mocked; no live PostgreSQL server or Supabase project was contacted.
The existing Chrome UI smoke suite passed **161 assertions** across three roles
and desktop/390px/320px layouts against a loopback-only static preview. All API
responses were mocked and external requests blocked; no real monitoring backend,
email delivery, account updates or telemetry writes were started for that check.

`npm run postgres:plan` succeeded without connecting. `npm run test:postgres`
without `--run` printed the isolated test prerequisites; this is **not** a passing
live integration test. No live migration, import, database backup/restore,
container build, Vercel deployment or physical-device test was performed.
Dependency installation reported zero known vulnerabilities. This does not
establish complete security or thesis acceptance. File-backed operational
storage and process-local sessions remain; see SUPABASE.md before deployment.

## September 21 mobile web verification

Production build and **70 automated tests passed**. The new mobile browser suite passed quick navigation, administrator/viewer visibility, touch targets, 320/390/720px layouts in both themes, 16px password inputs, refresh success/failure, network notices, install cancellation/acceptance UI, manifest/icon decoding, actual service-worker offline navigation and reconnection. Chromium reported no technical installability errors other than its private-test-profile restriction. Browser install events were simulated; no real OS install, physical phone or live sensor test was performed.

Worker unit tests verify that only the generic offline notice and stylesheet are cached, API/mutation/external requests bypass the worker, only its own old caches are cleaned, and server error responses remain visible. The existing three-role UI smoke suite also passed **161 assertions**. Browser APIs were mocked and external requests blocked; no real mail, settings or telemetry writes were sent. The running local server returned readiness 200 and served manifest, worker and offline assets with the expected content types. Remote phone access still requires an approved reachable HTTPS deployment; the local bind was not changed.

## September 14 security hardening

Final production build and **66 automated tests passed**. The session, login, loading and confirmation browser suites passed; the broader three-role UI smoke suite passed **161 assertions**. Production dependency audit reported **zero known vulnerabilities** at review time. This does not cover unknown vulnerabilities, host/container scanning or live penetration testing.

The security pass adds isolated checks for durable/reloaded/corrupt/full authentication limit storage, server-enforced idle/absolute expiry, node-bound credentials and revocation, malformed/reused credential registries, explicit initial passwords, production configuration and HTTP enforcement on both ingestion routes. The HTTP fixture also checks activity authentication/origin rejection, password-change throttling and fail-closed login storage. No live credentials or telemetry are used.

Mocked Chrome checks cover idle expiry despite dashboard polling, user-interaction renewal, rejection of synthetic activity, failed-renewal expiry, server-401 sign-out and mobile warning layout. Existing login, loading and confirmation checks were rerun. All browser APIs are intercepted and external requests blocked. Deployment activation still requires restarting the actual backend; production migration, MFA, off-host recovery and independent security assessment remain release gates in SECURITY_HARDENING.md. A passing test suite is not a security score or government acceptance.

## September 14 login frontend fixes

Production build and 58 automated tests passed. `node scripts/login-ui-check.cjs` covers empty-field validation and focus, password visibility, unmodified password whitespace, duplicate-submit prevention, failed credentials, rate limiting, server/network errors, malformed responses, 10-second login/session-check timeouts, retry and successful dashboard entry. Responsive checks cover both themes at desktop, 390px, 320px and short landscape sizes, 44px password controls, reserved password-text space and reduced motion. Existing loading-screen browser checks also passed. All browser APIs are mocked and external requests blocked; no actual credentials, emails or account changes are sent. These checks do not establish government acceptance or real sensor reliability.

## September 14 post-login loading verification

Production build and 58 automated tests passed. `node scripts/loading-ui-check.cjs` verifies a branded loading state only after successful login (and on session restoration), waits for initial monitoring data, handles an empty sensor list, preserves the active page during background polling, exits on failed or timed-out state requests, recovers automatically, and returns to sign-in on an expired session. Light/dark themes, 1440/390/320px widths and reduced motion were checked with mocked APIs. The state request timeout is 10 seconds; the initial transition has a 600ms minimum, not fabricated percentage progress. Existing settings/loading regression checks passed after adapting them to the startup gate. No real credentials or writes were sent by browser tests.

## September 13 confirmation-dialog verification

Production build and 56 automated tests passed. `node scripts/confirmation-ui-check.cjs` verifies Cancel/Escape and safe Enter defaults, keyboard focus containment/restoration, two themes at 1440/390/320px, monitoring settings, notification preferences, recipient draft removal and saves, password changes without displaying passwords, staff creation/disabling, backup downloads, incident resolution and logout. It checks no request before approval or after cancellation, one write for duplicate approval clicks, failed-save recovery and failed-logout retry. All browser APIs are intercepted; no real mail, account mutation, logout or backup occurs. Existing settings/current-reading checks also pass. These are accidental-action safeguards, not an additional server-side authentication factor.

Verified against the current local build on 2026-09-13; historical and external-service limitations below retain their original scope.

## Results

| Measure | Result | Meaning |
| --- | --- | --- |
| Automated software checks | 56 passed / 56 run | Includes empty startup defaults, fresh-only battery summaries and current-metric receipt freshness alongside earlier tests. MySQL connections in the unit tests are mocked; not a system reliability or prediction-accuracy percentage. |
| Production frontend build | Passed | Vite can compile the current application. |
| Browser UI checks | 161 assertions passed | Chrome; 1440/390/320px; three staff roles; includes historical filtering, pagination, partial CSV download, changed-filter invalidation, forecast metadata and disabled-archive feedback in addition to earlier workflows. Intercepted fixtures, not full accessibility or live database acceptance. |
| Retrospective forecast accuracy | Not measurable yet | No per-node history or matching future observations were available. |
| Real hardware and alert delivery | Not measured in this run | The integration tests use isolated test data, with external notifications disabled. |
| Encrypted recovery | Isolated restore and scheduled-startup snapshot passed | Wrong keys/tampering/existing restore targets are rejected. Off-host storage and a witnessed full-service recovery drill remain pending. |
| Production dependency audit | Fresh online `npm audit --omit=dev --json` reported 0 after targeted updates | Earlier results missed advisories. Publisher advisories were also checked; registry scans are not security clearance. |
| Full dependency audit | Fresh online `npm audit --json` reported 0 | Includes build tooling; browserslist, nanoid and postcss were updated within existing allowed ranges and the frontend rebuilt. |

The synthetic Random Forest's old R-squared score is not the success rate of this system. The operational forecast uses timestamped temperature/humidity trends and the heat-index equation. Prediction alerts remain disabled pending validation.

Additional read-only browser regression: `node scripts/settings-ui-check.cjs` passed 57 assertions. It reproduces delayed state loading, verifies saved 45°C/120-second values, checks disabled email controls and retry after failed loading, protects unsaved edits during polling, accepts a 600-second saved interval, excludes offline battery data and rejects missing telemetry status as proof of connectivity. Current-reading checks cover source-node values and history, hiding stale values/trends/bars, reconnecting without cached history, valid zero humidity, missing readings and an expired receipt incorrectly marked online. Live monitoring checks cover stale/missing measurements, unknown battery/solar state, neutral alarm dots, recovery, independent offline neighbors and expired receipts despite online API status. All API writes and external requests are blocked. Existing local data/site names were not cleared or renamed.

Thesis increment: `npm run mysql:plan` succeeded; `npm run mysql:check` correctly stopped before connecting because `MYSQL_HOST` and the remaining credentials are unconfigured. Local XAMPP contains MariaDB 10.4.32, not the targeted MySQL engine. No SQL initialization, runtime migration or real MySQL integration test was performed. See [THESIS_ALIGNMENT.md](THESIS_ALIGNMENT.md). Current retrospective evaluation has zero eligible node histories/matched forecasts: MAE, RMSE, R² and success rate are null. Installing the MySQL driver reported zero dependency vulnerabilities.

Tagum CDRRMO deployment acceptance remains open. See `TAGUM_CDRRMO_READINESS.md`. Additional checks cover explicit coordinates, category boundaries, report timestamps/provenance and CSV formula protection. Firmware changes (including the independent indicator task, response validation, TLS/time checks and hold-last-command behavior) have NOT been compiled, flashed or field-tested; Arduino CLI is not installed. These do not establish autonomous offline heat detection.

## September 10 historical archive verification

`npm run build` and the automated suites passed. `npm run mysql:plan` reads the prepared schema without opening a database. `npm run test:mysql` without `--run` only prints prerequisites; it is **not a passing live MySQL integration test**. No test database credentials were configured, so actual schema execution/rollback/persistence, database backup/restore and archive-enabled startup were not verified against a real engine. The running installation remains in disabled-archive mode. `MYSQL_HISTORY.md` records activation gates and the mixed-storage/receipt-retry limitations.

## September 9 hardening verification (previous phase)

- Added software coverage for opt-in device maintenance notices, durable episode deduplication after module reload, offline and battery recovery cancellation, battery hysteresis, missing-data handling and preference changes during a prior mocked send. No real SMTP messages were sent.
- Sensor APIs return versioned sampling configuration and accept bounded integer device-reported intervals. HTTP tests exercise requested vs reported cadence; unit tests protect freshness during pending interval reductions and distinguish confirmed/unconfirmed/offline UI. Firmware compilation/flash/timing tests remain pending.

- Telemetry aliases and nested containers share one extractor across validation, normalization and response lookup. Conflicts, numeric strings, booleans and arrays are rejected. Missing optional readings remain null instead of borrowing another node's values.
- Cached UI nodes and export rows become offline on API failure; observation values/timestamps are preserved as history. Missing pressure/battery/solar remains unknown and chart helpers do not convert null to zero.
- Historical charts mark their endpoint LATEST, not NOW, and label recorded minute data explicitly. Browser checks capture canvas labels to guard against regression.
- Development binds to `127.0.0.1`; Compose publishes raw HTTP only to host loopback. Missing sensor keys reject ingestion, including the old documented fallback. The login limiter has a bounded identity map without evicting active limits.
- A regression test performed 30 audit appends with incident/outbox reads and observed zero full journal reads. External incomplete writes still fail both reads and appends. This is not a throughput benchmark; memory growth and single-process limitations remain.
- Nodemailer 10.0.1 passes offline MIME composition; SheetJS 0.20.3 passes spreadsheet export/round-trip and text-vs-formula checks. Scoped UUID 11.1.1 overrides for gaxios 6.7.1 and teeny-request 9.0.0 preserve their CommonJS `v4()` use; brace-expansion was updated within its existing allowed range. Revisit overrides when upstream clients update. No live SMTP/Firebase compatibility drill was performed.

Publisher references: [Nodemailer](https://nodemailer.com/), [SheetJS official distribution](https://docs.sheetjs.com/docs/getting-started/installation/nodejs/), [UUID patched release](https://github.com/uuidjs/uuid/releases/tag/v11.1.1), [brace-expansion advisory](https://github.com/advisories/GHSA-rgw5-rvv9-x895), [ESP-IDF task documentation](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/system/freertos_idf.html).

Local activation remains development-only. The sensor key and protected backup key/destination are unconfigured. No production HTTPS host, approved city procedures, witnessed recovery/contact drill, or calibrated hardware acceptance has been provisioned. Health/readiness HTTP success does not close these gates.

## Improvements verified

- Backend owns predictions; both forecast displays consume the same response.
- Node histories remain separate; dashboard settings cannot overwrite them or supply a fabricated forecast.
- Invalid and duplicate observations cannot satisfy history requirements.
- Forecast collection starts again after a reporting gap; expired, obsolete-version, and changed-horizon predictions are unavailable.
- Saving thresholds no longer reads a missing connection field in the browser.
- Lost telemetry/API connection suppresses displayed predictions.
- Logout revokes all sessions for the named account and clears the cookie; copied pre-logout cookies are rejected.
- Forecast chart uses actual elapsed time rather than equal spacing for unequal intervals.
- No made-up confidence percentage or feature-importance display.
- Named administrator/operator/viewer accounts enforce API permissions; disabling or editing an account revokes its sessions; the last active administrator is protected.
- Durable incident replay preserves acknowledgements/escalations/resolutions. Repeated observations are deduplicated; increased severity resets acknowledgement; offline readings cannot record recovery.
- Journal integrity checks reject edits and incomplete writes. This is local integrity detection, not an immutable independently witnessed archive.
- Export requests and administrative actions are audited without recording submitted passwords. Cross-origin administrative writes are refused.
- Encrypted backups include all four stores; restoration uses a new absolute directory without overwriting existing data.
- The durable email outbox retries failures, excludes already accepted recipients, limits attempts, and expires delayed warnings. Tests use a fake transport, not real recipients. SMTP acceptance remains distinct from delivery.

No real staff accounts, production backup key/destination, external schedule, public deployment, Firebase rule deployment or coordinated notification drill was provisioned by these changes. See `OPERATIONS.md` for activation and `ACCEPTANCE_RECORD.md` for outstanding evidence. Browser fixture tests now cover responsive UI and selected interactions (see `UI_REQUIREMENTS.md`); physical hardware and live end-to-end acceptance remain untested.

## Measuring forecast performance

Run `npm run evaluate:forecast` after collecting per-node observations. An optional state-file path can be supplied with `npm run evaluate:forecast -- path/to/state.json`.

The evaluation performs chronological replay. Each forecast only receives readings available at its issue time, and its result is compared with a later observation from that same node near the target time. Issues are spaced by the configured horizon to reduce overlapping cases. Unmatched forecasts are counted separately and are not scored as successes.

The reporting definition of success is absolute heat-index error within 2 degrees C. This is a chosen reporting tolerance, not an approved safety criterion. The output also includes MAE, RMSE, a persistence baseline, danger-event recall, false alarms, and sample counts. With no eligible comparisons, rates are null rather than 0% or 100%.

Recorded data must be confirmed to come from real sensors before describing backtest results as real-world performance. Collect observations across multiple days, nodes, and weather conditions, including danger events. Forecast accuracy, hardware reliability, notification delivery, and uptime require separate evidence; they cannot be combined into one justified success percentage from these tests.
