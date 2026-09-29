# HEATSAFE: Tagum City CDRRMO readiness review

Review date: 6 September 2026. Intended user: Tagum City CDRRMO, confirmed by the project owner.

Software-control update: 9 September 2026. See `OPERATIONS.md` for implemented workflows and `ACCEPTANCE_RECORD.md` for the still-unfilled approval/field evidence template. Automated checks: 38 passed; this is not a government acceptance score. Opt-in device maintenance notifications and sampling configuration/confirmation are now implemented in software; firmware compilation and field acceptance remain pending.

**Decision: not yet accepted for government operational deployment.** The project supports a supervised demonstration. No Tagum-approved requirements specification, procurement terms of reference, service-level targets, or acceptance record was supplied. This document is a proposed acceptance matrix, not a certification, legal opinion, or City Government endorsement. Do not infer government approval from software test percentages.

## Source basis and scope

- [Tagum City official directory](https://tagumcity.gov.ph/?page_id=633) identifies the local CDRRMO. It does not establish HEATSAFE-specific acceptance requirements.
- [Republic Act 10121, Supreme Court E-Library](https://elibrary.judiciary.gov.ph//thebookshelf//showdocs/2/21121), section 12, assigns local DRRM offices monitoring and early-warning responsibilities. HEATSAFE is a heat-monitoring component; it cannot alone satisfy the office's entire multi-hazard mandate.
- [PAGASA heat-index guidance, April 2026](https://pubfiles.pagasa.dost.gov.ph/climps/climateforum/special_lecture.pdf) gives reference categories: caution 27–32°C, extreme caution 33–41°C, danger 42–51°C, extreme danger 52°C and above. Default software display boundaries use 27, 33, 42, and 52; local alert overrides are separately configurable and require local approval. [PAGASA's operational page](https://www.pagasa.dost.gov.ph/weather/heat-index/) also distinguishes station sources and cautions about automated observations. Local sensor estimates must be identified as such.
- [NPC Circular 2023-06 announcement](https://privacy.gov.ph/npc-issues-circulars-to-strengthen-personal-data-protection-in-ph/) and [circular text, printed pages 47–55](https://privacy.gov.ph/wp-content/uploads/2024/05/2023-compendium-2.pdf) cover personal-data security, governance, and continuity. The circular supersedes 16-01. Tagum's DPO should assess accounts, recipient emails, logs, processing-system registration applicability, notices, storage, and providers. Do not assume that all environmental readings are personal data.

## Proposed acceptance matrix

These are engineering acceptance proposals for the office to adopt or amend. Specific roles, durations, latency thresholds, and storage choices below are not claimed to be statutory specifications.

| ID | Acceptance area | Current evidence | Remaining requirement and owner |
| --- | --- | --- | --- |
| T01 | Approved purpose and coverage | Local heat monitoring, forecasts, reports, sensor alarms | CDRRMO approves sites, coverage, intended decisions, staffing, operating hours, and exclusions; heat monitoring is not city-wide multi-hazard coverage. |
| T02 | Traceable field observations | Node ID, server receipt time, per-node forecast history, stale gating | CDRRMO/technical team records sensor serials, installation, radiation shielding, calibration/reference comparison, tolerances, maintenance and clock synchronization. Receipt time is not an independently authenticated device measurement time. |
| T03 | Geographic accuracy | Only explicit WGS84 coordinates are plotted; grid-demo positions are omitted | Survey each installation and validate its barangay/site association. No surveyed locations have been verified here. |
| T04 | Threshold and advisory interpretation | Display bands have explicit default boundaries; local alert thresholds remain adjustable | Duty officers approve thresholds and a written response procedure; reconcile with PAGASA/City Health advice. Dashboard recommendations do not constitute authority to suspend activities. |
| T05 | Forecast validity | Backend-only per-node forecast, expiry/outage checks, evaluation command | Collect chronological real sensor data and compare with later outcomes. Approve error and missed-event criteria before activation. Prediction alerts stay disabled. |
| T06 | Communications and escalation | Persistent incident acknowledgement/escalation/resolution, overdue deadlines, deduplication, bounded durable SMTP retries, partial-recipient handling and expiry; sensor LED/buzzer commands | Approve primary/backup channels, roster, deadlines, retry/expiry policy and response SOP; witness delivery/action. Escalation tracking does not automatically contact supervisors. SMTP acceptance is not human receipt; restart ambiguity can still produce duplicate mail. |
| T07 | Alarm behavior during failures | Offline labels; last-command wording | Field-test power, sensor, Wi-Fi, server, and TLS failure behavior. Current command display is not physical actuator feedback. Hardware compilation/flash tests were not performed in this review. |
| T08 | Staff accountability | Named administrator/operator/viewer API enforcement and UI, account disable/edit revocation, last-admin protection, copied-cookie logout revocation; tests passed | City ICT/CDRRMO approves and provisions actual staff accounts, reviews access and privileged authentication requirements. Built-in MFA/SSO is not implemented; agree required controls before production. |
| T09 | Audit evidence | Flushed local append-only hash-chained journal of actor/action/UTC time, administrative changes, export requests, incident actions and notification attempts; integrity tests passed | Approve retention, restricted storage and independent off-host custody. Local hash chaining is not an immutable archive; host admins can rewrite or truncate complete records. Export requests are not proof of download/print completion. |
| T10 | Reporting | CSV/Excel/PDF snapshot, node receipt time, generated time, source label, stale status, spreadsheet-formula protection | CDRRMO approves report template, preparer/reviewer/sign-off, reporting periods, archival retention, and access to exports. No approved city template was supplied. |
| T11 | Storage and continuity | Atomic JSON replacement, persistent DATA_DIR, readiness checks, AES-256-GCM downloads and opt-in scheduled backups, non-overwriting restore CLI; isolated restore/scheduler tests passed | City ICT configures production backup key/destination and schedule, approves retention/RPO/RTO, protects recovery keys and witnesses full isolated-service restoration. No off-host destination is provisioned here. Bounded 720-reading histories are not an approved archive. Single-process JSON/journal replay is not high availability or validated production capacity. |
| T12 | Privacy and hosting | API authentication; production secure-cookie configuration; least-privileged Supabase database role | DPO/ICT completes PIA and governance review, provider/hosting approval, access and incident procedures, encryption at rest, and retention/disposal controls. Verify HTTPS, Supabase grants, and schema exposure. Repository configuration is not deployment evidence. |
| T13 | Capacity, maintenance and security | Build and automated tests; request limits; production-package audit reported zero known advisories for the installed tree | Establish expected node count/update frequency and load-test shared limits and journal growth. Conduct an independent security assessment; an advisory scan is not a penetration test. Assign patching, incident response and certificate/key rotation owners. |
| T14 | Acceptance and handover | Readiness matrix, draft operating guide, unfilled acceptance/calibration/drill record and reproducible software checks | CDRRMO and City ICT witness a pilot, record defects, approve manuals/training, sign acceptance and authorize production use. No acceptance signatures exist in this workspace. |

## Changes made during this review

- Added staff roles/account management, durable incident workflow/audit journal, bounded persistent SMTP retry handling and encrypted backup/restore tooling. Activation requirements and limitations are in `OPERATIONS.md`; these controls do not substitute for witnessed deployment evidence.

- Removed invented map positioning. Telemetry may declare `coordinateSystem: "WGS84"` only with complete valid latitude/longitude. Legacy grid readings remain unlocated.
- Allowed real longitude values, including Tagum's longitude, in telemetry validation. Firmware starts with geographic location disabled until coordinates are configured from a survey.
- Report exports include generation and receipt timestamps and identify local calculated heat-index data. Preview uses Asia/Manila time; machine exports retain UTC. Offline records are explicitly historical.
- Protected CSV text fields against spreadsheet formulas; escaped labels inserted into Leaflet HTML.
- Removed unconditional streaming status; displayed reading age and last alarm command instead of claiming live physical actuator feedback.
- Corrected missing-reading and default heat-category display boundaries.

## Witnessed acceptance procedure

1. CDRRMO/ICT records the approved build, hosting environment, participating staff, sensor IDs/sites, thresholds, and agreed pass/fail limits. Use an isolated staging system for scripted tests; do not dispatch practice alerts to live recipients.
2. Verify each surveyed pin, receipt timestamp and sensor reading against site/reference records. Exercise values on both sides of the approved thresholds. Record expected vs actual classification and event timing.
3. Disconnect one node and then the network/server. Confirm stale data is unmistakable, forecasts are withheld, and field alarm behavior matches the approved failure procedure. Reconnect and verify recovery without using old history across the outage.
4. Exercise authorized and unauthorized roles, configuration changes, malicious/invalid device data, exports, logout and access revocation. Preserve audit evidence and verify that secrets and personal records remain protected.
5. Run a forecast observation pilot across representative conditions. Use `npm run evaluate:forecast` for a retrospective check; its default ±2°C tolerance is a reporting choice, not a CDRRMO-approved criterion. Record missed danger events and actual field provenance.
6. Witness primary/backup notification delivery and acknowledgement, and perform a timed backup restoration into a separate instance. Record actual recovery time and data loss against approved targets.
7. Obtain CDRRMO functional acceptance, City ICT technical acceptance and DPO privacy review, with unresolved defects and operating restrictions recorded. Only then authorize the agreed production scope.

## Inputs needed to close this review

Approved Tagum requirements/TOR, site inventory and surveys, alert SOP and recipients, named staff roles, hosting/data ownership decisions, retention and recovery targets, calibration evidence, and pilot/acceptance records. The team should fill T01–T14 with evidence links and named approvers. No government contact has been messaged and no production service has been deployed as part of this review.
