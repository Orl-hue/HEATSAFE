# Thesis alignment and remaining acceptance work

Baseline: the supplied **Heatsafe (2).pdf**, 82 PDF pages, July 2026 proposal. Page references below are PDF page positions. This document records implementation evidence, not thesis results or Tagum City approval. Updated 10 September 2026.

## Approved database direction — 22 September 2026

The user confirmed adviser approval to use Supabase/PostgreSQL. Firebase and
MySQL runtime integrations have been removed. Update the formal thesis database
description and diagrams through the adviser process; the original PDF has not
been edited here.

Supabase/PostgreSQL mode stores application documents, accounts, settings,
operational workflows, sessions, audit records, observations and forecasts in
the private `heatsafe` schema. Configure both `APP_STORAGE=postgres` and
`HISTORY_STORAGE=postgres` for Vercel. Local JSON mode remains for development
and tests. See [SUPABASE.md](SUPABASE.md). Live database credentials, schema
initialization and deployment verification remain separate acceptance steps.

## Historical reports

Authenticated staff can query `/api/history` for readings or forecasts from the
Supabase/PostgreSQL archive. Date ranges are bounded to 31 days and pages to 500
rows; queries use bound parameters and a pagination cursor with a fixed maximum
record ID. UTC receipt/issue times and missing measurement timestamps are
explicit. Historical access and export requests are audited. No retention
deletion or retroactive sample fabrication was added.

Reports now offers a historical view with Philippine-date filters, optional node selection, pagination, and CSV/Excel/print exports. The browser holds at most 5,000 rows. Exported files label partial results and include range/source/model information; changing filters invalidates the previous result. Empty data, disabled storage and query failure are distinct. Archived forecasts remain unvalidated trend-baseline records, not approved warnings.

PostgreSQL ingestion commits readings and available forecasts transactionally.
The local JSON adapter remains separate and is used only in local development
and tests. Historical backfill, full SQL backup/recovery, real RF training and
physical acceptance remain outstanding. A device retry after a lost response
can create a second receipt record; device-generated durable event IDs and
deduplication are still required before claiming exactly-once ingestion.

## First alignment increment

- A shared fixed classification function now serves ingestion, public state, forecast output, frontend labels and report exports. Bands: caution [27,33), extreme caution [33,42), danger [42,52), extreme danger [52,infinity). Below 27 and unavailable are separate states, not additional hazard bands. No additional rounding is performed by the classifier.
- `riskCategory` carries the fixed band. Legacy `cat` remains the configurable operational alarm/incident severity to avoid silently changing established device commands. Settings and map text explain the distinction. Stale nodes retain the band of their **last** reading plus offline status; unavailable forecasts have no current risk band.
- Pressure is no longer read, required or sent by the firmware, or displayed on monitoring screens. Optional legacy backend pressure fields remain accepted and preserved for compatibility, not used by HI or forecasting. Historical records and actual site names were not rewritten. Battery, charging and signal remain device-health diagnostics; charging status is not solar-radiation sensing.
- Forecast evaluation now reports R² using matched future observations, alongside MAE/RMSE. R² is null with fewer than two matches or constant targets; negative R² is preserved. This still evaluates the **trend baseline**, not a trained thesis RF model.
- Supabase/PostgreSQL schema setup and guarded migration scripts are prepared. Live credentials, initialization and production verification remain pending.

## Traceability and remaining work

| Thesis requirement | Current evidence / remaining work |
| --- | --- |
| ESP32/BME280 temperature and humidity (pp. 6–13, 62–65) | Implemented telemetry path; pressure dependency removed. Firmware compilation, calibration, flashing and physical tests still required. |
| Selected public areas in Tagum (pp. 11–13, 69) | UI no longer describes all sites as rooftops. Actual location inventory, installation permission and representative exposure remain field tasks. No site or coordinate is invented. |
| Supabase/PostgreSQL storage (pp. 11–13, 63) | Transactional application storage and observation/forecast archive implemented. Live integration, production import/bootstrap and SQL recovery remain pending. |
| Historical readings and predicted HI records (pp. 62–64) | Opt-in archive and protected date/node-range reporting implemented. Not activated locally. Existing rolling history is not backfilled, and dashboard charts still use the rolling cache. |
| RF trained using historical PAGASA plus real-time data (pp. 6–9, 64) | **Not met.** Runtime uses a time-aware trend baseline. Synthetic same-time RF metrics do not qualify. Need authentic timestamped data, station/time-zone/provenance checks and future-target training with chronological validation. |
| Four PAGASA predicted risk bands (pp. 6–9, 64–65) | Shared band logic and forecast UI added, but prediction source is still the baseline. Fixed bands do not turn a local calculation into an official PAGASA bulletin. |
| Predicted-condition email, LED and buzzer warnings (pp. 64–65) | Observed-condition commands/email exist. Prediction alerts deliberately remain disabled. Need a validated RF, source-specific expiry/recovery/deduplication tests and an approved controlled end-to-end test. A received manual email proves only that manual delivery path. |
| Authorized dashboard, sensor health, logs, users, settings and reports (pp. 59–63) | Existing role-protected functions retained. Snapshot and historical range exports include fixed bands; live database verification and complete operational acceptance remain pending. |
| MAE, RMSE, R² (pp. 6–9) | Evaluation code includes all three for the baseline. No eligible local history at this check; metrics are unavailable. RF evaluation on held-out authentic data remains required. |
| ISO 25010 and user evaluation (pp. 6–9, 59–60, 72–80) | Requires adviser clarification: objectives list eight characteristics, later evaluation selects four; nonfunctional list also differs. Plan for 3 technical experts and 30 intended users, SUS and the approved instrument. No responses, signatures, scores or completed testing are fabricated. |

The supplied version specifies email, not an additional SMS implementation. Wind, rainfall, pressure, solar-radiation measurements and WBGT are excluded from the model scope. The system supplements official advisories and does not diagnose illness. A forecast horizon is not fixed explicitly by the supplied requirements; the existing 30-minute engineering default needs adviser approval.

## Safe Supabase activation

Follow [SUPABASE.md](SUPABASE.md) to inspect the target, initialize the private
schema, bootstrap/import operational records and provision a least-privileged
runtime role. Do not configure production credentials until a separate test
project has passed connection, permission, backup and restore checks.

## Verification boundaries

Automated tests cover band boundaries, cross-layer agreement, configurable alarm separation, pressure-free telemetry, forecast expiry, R² edge cases and PostgreSQL behavior using fake connections. A schema plan and frontend build are not proof of a live Supabase connection. No real database integration, physical sensor/actuator test, PAGASA training run or participant evaluation was completed in this increment. Normal tests isolate their data and disable real email; browser checks intercept all API requests.
