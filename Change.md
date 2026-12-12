# HEATSAFE — changes in this drop

## Sensor deployment scope — 12 December 2026

- Removed the fixed-location regional weather feed from the public view.
- The heat map now displays only deployed sensor nodes with surveyed WGS84 coordinates; it no longer uses a fixed campus marker or stale map center.
- Kept live telemetry, alerts, history, reports and sensor-derived analytics.

## School-color UI branding — 28 November 2026

- Restored the original shield, rising sun and wave artwork as the HEATSAFE icon in the sidebar, sign-in, public header, loading screen and app icons. The HEATSAFE wordmark is displayed as separate text beside the icon, and the app icon background is transparent outside the shield.
- Made the loading view a centered, animated logo lockup with a sunrise scan, rotating and pulsing gold orbit around the icon and wordmark, and radiating rings; reduced-motion preferences disable the effects.
- Added subtle heat-index background tints across the public dashboard and administrator workspace. Only current readings set a heat band; stale, offline or missing readings keep the neutral background.
- Added softly translucent, blurred glass surfaces to the main public and administrator cards so the adaptive backgrounds show through; alerts and data tables remain clear.
- Reframed public, sign-in, monitoring and offline copy for St. Mary's College of Tagum Inc.; removed city- and CDRRMO-focused operational wording from the UI.
- Initially centered the OpenStreetMap heat map on a supplied campus coordinate and added a separate school reference marker; the deployment now uses surveyed coordinates reported by each sensor.
- Kept the requested Royal Blue, White and Gold interface palette. This is the original HEATSAFE logo artwork, not the school's official logo. Heat-risk and device-status colors remain semantic.
- Verified the production build and mocked branding/public-dashboard browser checks across desktop and mobile layouts.

## Supabase/PostgreSQL stage 1 — 22 September 2026

- Added opt-in `HISTORY_STORAGE=postgres` for paired observations and forecasts, preserving MySQL and disabled modes. PostgreSQL queries use bound parameters, verified remote TLS, bounded connection/query limits, exact bigint identifiers, UTC timestamps and rollback on failed writes.
- Added a private `heatsafe` schema with guarded transactional initialization, migration checksum validation and removal of browser-role grants. Existing schemas are refused, not replaced. Added setup commands, an explicitly isolated live integration-test command, Docker assets and backend-only configuration examples.
- Generalized historical-report and backup warnings for either SQL provider. Recorded the user-confirmed adviser approval for PostgreSQL and documented the next stages in SUPABASE.md.
- Accounts, settings, audit/incident/outbox records and live state are still file-backed; sessions remain process-local. No live Supabase connection, import, account change or deployment was performed. This increment does not fix the missing Vercel authentication routes.
- Verification: production build and 83 automated tests passed, including 13 new PostgreSQL checks with mocked database calls. The existing browser suite passed 161 role/layout assertions with intercepted APIs. Schema plan succeeded; the live integration test was not run.

## Mobile web support — 21 September 2026

- Added mobile quick navigation, touch-friendly controls, safe-area spacing, explicit refresh and an offline connection notice while preserving all existing role restrictions and confirmations.
- Added a standalone web-app manifest, framed approved-logo icons, install controls/manual guidance in Settings, and a generic offline fallback. The worker caches only the generic notice and stylesheet, never authenticated monitoring responses or operations. No background push alerts or queued offline writes were added.
- Added public assets to the Docker build and documented HTTPS/phone reachability in MOBILE.md. Localhost binding, firewall, live configuration and hardware enrollment were not changed.
- Verification: production build, 70 automated tests, mobile/offline browser checks and 161 existing role/layout assertions passed. No real mobile OS installation, physical phone or sensor test was performed.

## Security hardening — 14 September 2026

- Added persistent per-account login and password-change limits alongside the existing IP limit. Failed/corrupt limiter storage blocks authentication rather than silently resetting limits. Empty installations no longer seed a documented default password.
- Added server-enforced 30-minute idle sessions with a 12-hour absolute limit; restart invalidates sessions. Only authenticated interaction renews the idle lease, not dashboard polling. Added a two-minute warning and safe automatic return to sign-in without issuing logout writes against other sessions.
- Production now requires unique, hash-stored sensor credentials scoped to node IDs on both ingestion endpoints. Shared keys remain development-only. This is a deployment configuration change: see SECURITY_HARDENING.md before switching to production.
- Added HTTP timeout/header limits, password-input bounds, generic update failures, and additional secret/limiter-file exclusions. Preserved live accounts, configuration and secrets; MFA and external deployment/backup controls remain pending.
- Verification: production build, 66 automated tests, session/login/loading/confirmation browser checks, and 161 role/layout smoke assertions passed. Browser APIs were mocked; the production dependency audit reported no known vulnerabilities, not a guarantee of security.

## Login frontend fixes — 14 September 2026

- Improved mobile spacing, readable input sizing, password-toggle touch targets and password-text clearance; retained the approved logo and added a local font fallback.
- Added empty-credential validation, focus guidance, duplicate-submit protection, accessible error associations and a sign-in page title. Editing credentials clears obsolete errors; passwords are never trimmed.
- Bounded login and session-check requests to 10 seconds, with actionable connection/service/rate-limit errors and retry. Existing post-login loading remains intact; backend authorization is unchanged.
- Verified production build, 58 automated tests and mocked login/loading browser checks. No real credentials or API writes were sent by browser checks.

## Post-login loading screen — 14 September 2026

- Added a branded loading screen after successful authentication while the first dashboard response loads, with a short 600ms minimum transition to avoid flashing. Routine polling does not hide or remount the dashboard.
- Added a 10-second timeout to state requests. Failed initial loading opens the dashboard with an explicit connection warning and automatic retries; no connected sensors is a valid empty state, not an endless loading condition.
- Added accessible status text, a responsive layout and reduced-motion support. The session-check screen uses the same component with distinct wording.
- Verified production build and 58 automated tests. Mocked browser checks cover invalid/successful login, slow loading, no sensors, background polling, failure/timeout recovery, expired sessions, two themes, mobile widths and reduced motion. No real login, sensor data or email was sent by these checks.

## Sensitive-action confirmations — 13 September 2026

- Added a shared, theme-aware modal confirmation dialog with action summaries, Cancel as the initial focus, Escape cancellation, keyboard focus containment/restoration, and duplicate-request protection.
- Confirm monitoring settings, notification preferences, recipient saves/removal, password changes, staff creation/access changes, backup downloads, test emails, incident resolution and logout. Recipient removal changes only the draft until Save recipients is also confirmed; no general sensor/history deletion feature was added.
- Notifications/recipient saves disable controls while in flight. Existing server-side authorization, validation, audit and session-revocation behavior is unchanged. Confirmation dialogs prevent accidental actions; they are not an authentication or authorization boundary.
- Verified the production build, 56 automated tests and mocked browser regressions for cancellation/no writes, one request per approval, keyboard behavior, narrow screens, both themes, error recovery and existing UI flows. No real test emails, account changes, backups or logout were issued by browser tests.

## Approved logo integration — 12 September 2026

- Applied the blue HEAT / white SAFE logo to the sign-in page and sidebar. The collapsed desktop sidebar frames the same artwork's shield; mobile retains the complete wordmark.
- Kept a navy backing in both themes for legibility. The shared BrandLogo component bundles the original PNG locally and preserves accessible branding/navigation names. No generated replacement or external image service is used at runtime.
- Built the production frontend and passed 56 automated software tests. The read-only branding browser check covers actual image decoding, login, keyboard navigation, expanded/collapsed sidebar widths, light/dark themes and 1440/390/320px layouts.

## Current-reading cards — 11 September 2026

- Extended freshness checks to every Live monitoring node card. Stale measurements are hidden, battery/solar show Unknown, and stale or unreported alarm commands cannot light the indicators. Last-received timestamps and saved records remain intact.
- Temperature and humidity now require a fresh, timestamped source node and a connected telemetry feed. Offline, expired, future-dated and missing readings show an explicit unavailable state instead of saved values.
- Temperature trends and humidity bars use only the displayed node's history, never mixed-node network samples. Disconnects hide both; missing history clears cached trends. Humidity bars use the actual 0–100% scale without invented minimum heights or null-to-zero conversion.
- Existing observations, site names and historical charts are preserved. No device telemetry or email was sent during verification.

## Online UI defaults and loading fixes — 10 September 2026

- Removed automatic sample readings, sites and alerts from server/client startup defaults in every environment. Existing persisted records and names are preserved.
- Added explicit server-settings loading state. Threshold controls wait for saved values, clean drafts follow later updates, and unsaved edits are not overwritten by polling. Sliders cover the supported backend ranges.
- Email settings have loading/error/retry states; recipient, notification and test-email controls cannot act before loading succeeds. The browser no longer assumes telemetry is online merely because an API request succeeds.
- Battery averages and low-battery counts use fresh, valid node readings only; no eligible readings show Unknown. Raw historical battery values remain available on node/report screens.
- Verified 55 automated tests, the production frontend build, 161 general browser assertions and 14 read-only settings/default-state browser assertions. No live telemetry or test email was sent.

## Full-build phase: historical archive and reporting — 10 September 2026

- Implemented explicit MySQL history mode: transactional node/reading/forecast writes, bounded serial ingestion, startup schema checks and archive-aware readiness. No silent fallback on a failed configured archive.
- Added authenticated, rate-limited historical queries with UTC range validation, parameterized SQL, exact BIGINT cursors and bounded pages. Added audited historical export metadata.
- Added Philippine-date historical reports with node/type filters, pagination and CSV/Excel/print exports. Partial results, missing storage and failed queries are explicit; old filter results cannot silently be exported as a new range.
- Added guarded isolated MySQL integration-test tooling. Live database integration is pending credentials; default mode and existing stores are unchanged. Auth/operations remain file-backed and full migration is unfinished.
- Documented activation and limitations in MYSQL_HISTORY.md, including separate SQL recovery and the absence of exactly-once device ingestion. No real test email, production schema write or device command was issued by the new tests.

## Thesis alignment, first increment — 9 September 2026

- Shared fixed PAGASA classification across telemetry, forecasts, UI and exports, separately from configurable actuator/incident thresholds.
- Removed out-of-scope pressure from firmware acquisition and monitoring screens; kept legacy records and device-health diagnostics. Corrected rooftop-only screen descriptions without renaming recorded sites.
- Added matched-target R² to baseline evaluation, including undefined and negative-score handling. Prediction alerts remain disabled; no real-data RF performance is claimed.
- Prepared a MySQL relational schema and empty-database setup safeguards. No database was initialized or imported, and runtime remains JSON/journal-backed. XAMPP's installed MariaDB is not an approved MySQL replacement.
- Added `THESIS_ALIGNMENT.md` with paper-page traceability, completed work, remaining migration/forecast/report work and field/adviser dependencies.

## Remaining software gaps, first implementation — 9 September 2026

- Added opt-in offline-node and low-battery maintenance emails, durable episode deduplication, battery recovery hysteresis and cancellation of pending notices after recovery. Legacy preferences cannot silently enable the new workflow.
- Recheck current recipients/preferences between asynchronous SMTP attempts. No real test mail was sent or production preferences enabled.
- Added versioned device sampling configuration, bounded validation, firmware acknowledgement via telemetry, pending/confirmed/offline UI and transition-aware freshness. Compile/flash/physical timing verification remains pending.
- Long-term archive/period reporting, formal accessibility assessment and multi-instance transactional storage remain outside this first implementation. See OPERATIONS.md and VERIFICATION.md for behavior and verification.

## Security and reliability hardening — 9 September 2026

- Unified strict telemetry parsing; rejected conflicting aliases and numeric coercion; removed cross-node defaults for missing optional fields.
- Corrected disconnected cached-node status across monitoring and exports, and unknown-value handling in battery/pressure/solar displays and historical charts.
- Restricted development and Compose HTTP exposure to loopback; removed fallback sensor authentication and bounded rate-limit storage.
- Cached verified journal events and incrementally rebuilt incident/outbox state while retaining checks on detected external changes.
- Updated email/spreadsheet libraries and targeted vulnerable transitive dependencies, with offline compatibility regressions.
- Added independent firmware indicator timing, strict response validation, hold-last-command fault behavior and HTTPS-by-default. Firmware compilation and physical acceptance remain pending.
- Removed the misleading NOW marker from historical charts. Verified 34 automated tests, 111 mocked browser assertions, frontend build and fresh full/production dependency audits. These are software checks, not government acceptance or real-world reliability percentages. See VERIFICATION.md.

## Operational UI — 7 September 2026

- Added responsive navigation, keyboard-operable controls, page focus/title updates, consistent PHT/data-freshness context and explicit acceptance-pending/source labels.
- Reworked incident UI around real workflow counts, overdue-first ordering, active/resolved filtering, notes, loading/errors and resolution confirmation.
- Styled account forms, distinguished create/edit, protected edit usernames, added confirmation/cancel, and made audit details expandable in contained tables.
- Corrected historical/source wording, role visibility, report controls, settings labels and unavailable notification switches. Improved light/dark styling, reduced-motion support and small-screen layout.
- Browser fixture checks: 90 assertions across desktop/phone layouts and three roles. Software tests: 26 passing. See `UI_REQUIREMENTS.md` for scope and remaining accessibility/city acceptance work.

## Operational controls — 7 September 2026

- Implemented named administrator/operator/viewer accounts with API enforcement, disable/role-change revocation, last-administrator protection and copied-cookie revocation on logout.
- Added Administration UI, durable incident acknowledgement/escalation/resolution, recurring-event detection and overdue acknowledgement display.
- Added flushed, hash-chained local audit history, audited report requests and administrative actions; secrets are excluded from audit details.
- Added persistent bounded SMTP retries, partial-recipient handling, warning expiry, mandatory transport TLS and honest SMTP-acceptance labels.
- Added AES-256-GCM backup downloads, opt-in in-process scheduling and non-overwriting restore/verification commands. No production key or off-host destination has been configured.
- Added `OPERATIONS.md` and `ACCEPTANCE_RECORD.md`. Updated acceptance matrix and verification: 24 automated tests pass. Real forecast success rate, field reliability and government acceptance remain unmeasured/pending.

## Tagum City CDRRMO review

- Added `TAGUM_CDRRMO_READINESS.md` with public-source references, proposed acceptance tests, and explicit operational/organizational blockers.
- Removed fictional map positions, added explicit WGS84 coordinate validation, and made firmware location configuration opt-in after a site survey.
- Added report timestamps/provenance and CSV formula protection, and corrected offline/live wording and default category labels.
- Government approval, calibration, field reliability, privacy governance and witnessed recovery remain acceptance work; local audit/recovery controls are now implemented as described above. Passing software tests do not establish compliance.

## Forecast verification improvements

- Added invalid-reading, duplicate-timestamp, outage-recovery, forecast-expiry, and changed-horizon protection.
- Fixed threshold-save feedback and suppressed forecasts when the browser loses its telemetry connection.
- Corrected forecast-chart time spacing and labeled history coverage separately from prediction confidence.
- Added `npm run evaluate:forecast` for chronological per-node backtesting and expanded software checks to 15 passing tests. See `VERIFICATION.md` for the measured results and limits.

## Deployment hardening (current)

- Added Docker and Compose deployment files, a production environment template, readiness/liveness checks, graceful shutdown, persistent `DATA_DIR` support, atomic JSON writes, and a required Node runtime version.
- Removed direct browser access to Firebase. The included Realtime Database rules deny client reads and writes; Firebase mirroring uses only the server-side Admin SDK.
- Protected telemetry ingestion with `SENSOR_API_KEY`, rate limiting, a 64 KB request limit, strict sensor validation, and server-owned alert classification. Sensor reads now require an admin session.
- Replaced in-memory sessions with signed, restart-safe cookies. Production cookies are HTTPS-only and password changes revoke existing sessions. Login attempts are rate-limited.
- Added security headers, immutable caching for hashed assets, correct missing-asset responses, and fail-fast production configuration validation.
- Fixed case-sensitive Linux imports and reduced the ESP32 response from the full application state to a compact alarm payload that fits its JSON buffer.
- Added automated validation, authentication, and HTTP integration tests. See `README.md` for the deployment procedure.
- Replaced the unsafe mixed-node/synthetic AI output with one backend-owned safety forecast: timestamp-aware per-node trends forecast temperature and humidity, then the NWS heat-index equation calculates the result. Stale and insufficient data now fail closed, prediction alerts remain disabled pending real-world validation, and the UI shows source/method/window metadata instead of illustrative feature importance.

The older notes below describe the preceding capstone feature drop. Where they conflict with the section above or `README.md`, the current deployment behavior takes precedence.

This package is meant to be merged into your existing repo (paths match
your real project layout: `lib/`, `routes/`, `validation/`,
`client/src/...`). Files not listed below (Dashboard.jsx, HeatMap.jsx,
Analytics.jsx, AIPrediction.jsx, Reports.jsx, chart components, etc.)
are unchanged — only copy over the files listed here.

SMS was intentionally **not** implemented — email already covers the
"automated notification" requirement, so notifications and their log stay
on that channel.

## New files

| File | What it does |
|---|---|
| `lib/auth.js` | Session-based admin login. Single seeded account (`ADMIN_USERNAME`/`ADMIN_PASSWORD` env vars, defaults to `admin`/`heatsafe123` with a console warning), scrypt password hashing, in-memory sessions via httpOnly cookie. |
| `client/src/hooks/useAuth.jsx` | React context wrapping login/logout/session-check. |
| `client/src/pages/Login.jsx` | Login screen shown when not authenticated. |
| `firmware/heatsafe_node/heatsafe_node.ino` | ESP32 + BME280 firmware. Reads sensor + battery + solar status, POSTs to `/api/sensors`, drives LED/buzzer from the server's response. |
| `firmware/heatsafe_node/README.md` | Wiring table, library list, and the documented deviations from the hardware doc (no deep sleep, POSTs to the Node backend instead of straight to Firebase). |

## Modified files

| File | What changed |
|---|---|
| `validation/validation.js` | Added `validateLoginPayload`, `validateAccountPayload`. |
| `lib/telemetry.js` | `normalizeTelemetryPayload` now sets `node.led` / `node.buzzer` booleans from the current danger/extreme thresholds — this is what the firmware reads back to drive its indicators. |
| `routes/apiRouter.js` | Added `POST /api/login`, `POST /api/logout`, `GET /api/me`, `POST /api/account/password`. `GET/POST /api/state`, `GET/POST /api/settings`, `POST /api/test-email` now require a valid session (401 otherwise). `POST /api/sensors` / `/api/firebase` stay open — devices can't interactively log in. Test-email now reports through `recordNotification`. |
| `server.js` | Calls `ensureSeedUser()` on boot. Added `notificationLog` to state (bounded to last 50) and a `recordNotification()` helper, called both from the automatic threshold-alert email and from test-email. Passes `recordNotification` into the router. |
| `client/src/lib/api.js` | Added `login`, `logout`, `fetchMe`, `changePassword`. All fetches now send `credentials: 'include'` and throw a distinguishable `AuthError` on 401. |
| `client/src/hooks/useHeatsafeState.jsx` | Hydrates `notificationLog`. On `AuthError` from refresh/push, calls `logout()` so an expired session bounces back to the login screen instead of just showing "offline" forever. |
| `client/src/App.jsx` | Wrapped in `AuthProvider`; renders `Login` until authenticated, `Shell` after. |
| `client/src/components/Navbar.jsx` | Profile menu now shows the real logged-in username and calls the real `logout()` (previously just a toast saying auth wasn't wired up). Removed the placeholder "Profile" menu item since there's no profile page. |
| `client/src/pages/Alerts.jsx` | Added an "Email notification log" table — sent/failed status with the real failure reason, recipients, and timestamp for every dispatch attempt. This is what replaces the proposal's "SMS Notification Logs" module. |
| `client/src/pages/Live.jsx` | Each node card shows a "Local alarm" indicator mirroring its real LED/buzzer state. |
| `client/src/pages/Nodes.jsx` | Added a "Local alarm" column to the node table. |
| `client/src/pages/Settings.jsx` | Added an "Account" card: shows the signed-in username, lets the admin change their password (current + new + confirm, min 8 characters). |
| `.gitignore` | Added `data/users.json` (contains salted password hashes — never commit it, same as `state.json`/`config.json`). |
| `.env.example` | Documented `ADMIN_USERNAME` / `ADMIN_PASSWORD`. |

## Setup after merging

1. No new npm dependencies — `lib/auth.js` only uses Node's built-in `crypto`.
2. Set `ADMIN_USERNAME` / `ADMIN_PASSWORD` in your real `.env` before first
   boot in any environment other than local testing. If left unset, the
   server seeds `admin`/`heatsafe123` and prints a loud warning — log in
   once and change it from **Settings → Account**.
3. `data/users.json` is created automatically on first boot. Don't commit
   it (already covered in `.gitignore`).
4. For the firmware: open `firmware/heatsafe_node/heatsafe_node.ino` in
   Arduino IDE, install the two required libraries (see its README), edit
   the Wi-Fi credentials / server URL / `NODE_ID` at the top, flash.

## Verified before packaging

Ran the actual server (`node server.js`) and curled the real endpoints:
- `POST /api/login` with wrong password → `401`
- `POST /api/login` with correct seeded password → `200` + session cookie
- `GET /api/state` with no cookie → `401`; with cookie → `200`
- `POST /api/logout` → subsequent `GET /api/state` → `401` again
- `POST /api/sensors` with `temperature: 40, humidity: 80` (no auth needed)
  → correctly classified `extreme`, returned `led: true, buzzer: true` on
  the node, and produced a `notificationLog` entry recording the (expected,
  since SMTP isn't configured in this environment) failed alert-email
  attempt with its real reason.

Not yet tested against real hardware — this validates the software side of
the loop (ingest → classify → indicator flags → log) but not I2C wiring,
ADC battery reading calibration, or actual Wi-Fi/HTTP behavior on a real
ESP32.
