# Tagum CDRRMO HEATSAFE operating guide (draft for approval)

This guide documents implemented software, not an approved Tagum response policy. The office must approve the duty roster, thresholds, acknowledgement deadline, backup channels, retention and recovery objectives before operational reliance. See `TAGUM_CDRRMO_READINESS.md` and `ACCEPTANCE_RECORD.md`.

## Staff access

Sign in using the existing administrator account, then open **Administration**. Create one approved account per person. Do not use shared duty passwords. New account passwords require 12–128 characters; deliver credentials through an approved private channel, never in incident notes. Staff change their own password under Settings / Account security.

| Role | Permissions enforced by API |
| --- | --- |
| Viewer | View monitoring data and incident history; request CSV/Excel/print reports; change own password |
| Operator | Viewer permissions plus acknowledge, record escalation and resolve incidents |
| Administrator | Operator permissions plus system settings, notification recipients/test email, staff access, audit history and encrypted backups |

Only administrators see recipient lists, notification email logs, the complete audit journal and backups. Operators see names and notes needed for incident handover. Administrators cannot disable/demote the last active administrator. Editing a user's role/status/password revokes that user's existing sessions. Logout revokes **all sessions for that account**, including copied cookies. Password changes require signing in again. Review access at each staffing change; disable leavers promptly.

The host-admin password reset command is a recovery operation: stop the application first, run with the correct `DATA_DIR`, then restart. It is audited, but a host administrator can still modify local files. City ICT must separately approve privileged authentication, including whether MFA/SSO or an access gateway is required; built-in MFA is not implemented.

## Duty shift and alert procedure

1. Confirm duty-officer and backup contacts from the approved roster. Check host readiness, API connectivity, sensor age, clock synchronization and expected node coverage. An HTTP 200 readiness response is a technical check, not evidence of safe weather, hardware operation or government acceptance.
2. Open **Alerts / Duty officer incident queue**. A new incident is recorded on a configured danger/extreme threshold crossing. Repeated readings do not create repeated incidents. A danger-to-extreme increase resets acknowledgement. A below-danger reading marks the observed episode cleared; it does not automatically close the duty record. A later danger episode opens a new record.
3. Review current observations and available authoritative advisories. Acknowledge with a concise action note. Default acknowledgement deadline is five minutes (`ALERT_ACK_MINUTES`, allowed 1–1440); this is an engineering default, **not a city-approved service level**.
4. When acknowledgement is overdue or contact fails, use the approved backup channel and duty supervisor. **Record escalation** records the person's report of contact/action; pressing it does not contact anyone. No SMS, emergency dispatch or automatic supervisor-contact service is implemented.
5. Resolve only after acknowledgement and a below-danger observation, recording the reason and checks performed. The software does not certify the current site safe or authorize suspension/resumption of activities. Loss of telemetry never counts as recovery. At shift handover, review all open/acknowledged/overdue incidents and outstanding contact attempts.

Notes should contain operational actions, not medical histories, passwords, unnecessary personal data or unverified diagnoses. Times in the incident screen are PHT; audit timestamps are UTC. Older six-entry observation lists are not a full incident archive. The new journal cannot reconstruct old events that were never recorded.

## Email behavior and limitations

Configure approved SMTP settings and recipients before enabling threshold mail. Transport requires verified TLS (465 implicit TLS, otherwise STARTTLS) and bounded connection/socket timeouts. Automatic threshold messages are journaled in a persistent outbox, checked every 30 seconds, retried up to three dispatch attempts with one-/two-minute waits, and expired after ten minutes. These are engineering defaults pending city review. Accepted recipients are excluded from subsequent partial-failure retries. Disabled notification preferences or removed recipients prevent subsequent dispatch to them.

The queue resumes after restart. It provides at-least-once attempts: a crash between SMTP acceptance and recording its result can cause a duplicate. SMTP acceptance is **not inbox delivery, human acknowledgement or proof of action**. A late warning may describe older conditions; always check current readings. Manual Settings test emails are explicitly requested, single-attempt tests, not queued retries. Do not test against operational recipients without a coordinated drill.

Review failures and use backup communications immediately when appropriate. Prediction notifications remain disabled until separately validated. Physical LED/buzzer feedback and failure behavior require field tests.

### Device maintenance notifications (opt-in)

Administrators can enable **Low battery maintenance emails** and **Offline node maintenance emails** in Settings after approving recipients and response procedures. New keys `deviceLowBatteryAlerts` and `deviceOfflineAlerts` default to false; the old, previously nonfunctional `lowBatteryAlerts` flag does not activate them. No recipient or live setting was enabled during implementation.

The server checks device health on ingestion and every 30 seconds while running. Battery episodes begin at 20% or below and clear only above 25% on fresh valid readings, preventing repeated warnings around the boundary. Missing battery/contact is not recovery. Offline episodes use the dashboard freshness rule: at least three minutes or three times the longer of requested and last device-reported sampling intervals. These engineering defaults require operational approval. Only nodes already known to the server are monitored; this is not an approved site inventory or detection of devices that never reported.

Transitions are recorded as `device.health.changed` in the durable journal. One email job per active episode is queued when that option and approved recipients are enabled. Enabling during an existing episode can queue its first notice. Completed/cancelled/expired jobs are not repeatedly requeued for the same episode; a real recovery and recurrence opens a new one. Jobs retain the existing three-attempt/ten-minute expiry policy. Pending notices are cancelled when contact/battery recovers, the episode is superseded, the node disappears, preferences are disabled, or recipients are removed. Battery notices require a fresh valid battery reading at dispatch. A notice already accepted or in flight cannot be recalled. Restart deduplication does not eliminate the existing SMTP crash-window duplicate risk.

Maintenance notices are not heat-risk assessments, human acknowledgements, or automatic supervisor contact. They do not resolve heat incidents. The server cannot email when its own host/network is down: external monitoring and backup channels remain necessary.

### Sampling changes

Settings requests are delivered through `deviceConfig: { protocolVersion: 1, samplingIntervalSeconds }` in successful `/api/sensors` and `/api/firebase` responses. The updated firmware validates integer bounds (5–3600 seconds), applies the interval, and reports the applied value on its next POST. Sensor nodes distinguishes requested, confirmed and last-known/offline values. A malformed sampling configuration retains the previous interval without suppressing an otherwise valid alarm command. Older servers without this field retain the firmware boot/current interval. Reboots start at 60 seconds until resynchronization. Compile/flash and witness the exchange and actual timing before field use; a device self-report is not an independent timing measurement.

## Audit and reports

`DATA_DIR/operations.jsonl` is an append-only, hash-chained local journal of incident lifecycle, account/session actions, threshold/notification changes, export requests, email attempts and backups. Appends flush to disk. Broken chains/incomplete records cause integrity checks to fail; do not delete or silently reset the journal. Protect the volume, preserve a forensic copy and investigate/recover with ICT.

This is not an immutable or independently signed archive. A host administrator can rewrite the chain or truncate complete trailing records without local detection. Retain protected off-host backups and independently managed access/logging. No automatic retention deletion is enabled: approve retention/disposal before production and monitor disk usage. The journal is verified at first access and on detected file metadata changes, then cached with incremental incident/outbox projections for own appends. Full history still occupies memory; listing incidents/jobs remains proportional to record count. This is a small single-process pilot design, not concurrency-safe shared storage: benchmark expected load and migrate to a transactional indexed store before scaling.

Administration shows the newest 100 events, with older-page loading. Browser report buttons record authenticated export **requests** before download/print. These records do not prove completion and cannot prevent browser screenshots, copied data, or printing outside those controls. Snapshot exports are not a period archive. Approve templates, preparer/reviewer identities and retention separately.

## Protected backups

Set a separate random `BACKUP_KEY` (32 random bytes encoded as 64 hexadecimal characters). Generate it with an approved secret manager or Node `crypto.randomBytes(32).toString('hex')` on the deployment host. Protect the key and keep an independently controlled recovery copy; **losing it makes backups unrecoverable**. Never store the only key copy beside the backups or commit it. No production key has been generated by this task.

An administrator can download an encrypted recovery snapshot in Administration. **This file-based backup does not include the optional MySQL historical archive.** Arrange and test separate SQL backups before enabling archival; see [MYSQL_HISTORY.md](MYSQL_HISTORY.md). To enable automatic file-based backups, also configure:

```dotenv
BACKUP_DIR=/mounted-protected-backups/heatsafe
BACKUP_INTERVAL_HOURS=24
```

Use a protected mounted destination, preferably off-host, writable only by the service account. For Docker, explicitly mount this destination in addition to the data volume; do not keep the only copy inside the container. On Windows use a dedicated absolute path and restrictive NTFS ACLs; POSIX mode flags alone do not establish Windows access control. City ICT must approve the actual destination and schedule. No external destination or operating-system schedule has been provisioned here.

While the single server process runs, the scheduler creates a backup on startup and at the configured interval (1–168 hours). A scheduled-backup failure makes `/api/ready` return 503 until a later successful scheduled backup or a successful backup after restart. Configure external monitoring of this endpoint and logs; the application cannot alert when its own host is down. No automatic deletion is performed. Monitor free space and implement the approved retention policy outside the running application.

Snapshots contain coherent copies of in-memory state/config, users and the operations journal (including incident history and email outbox). They use AES-256-GCM authenticated encryption and SHA-256 manifest checksums. See the [Node crypto documentation](https://nodejs.org/api/crypto.html#class-cipher) for the encryption primitives. Backups **exclude** `.env`, TLS certificates, Firebase credentials, application binaries and independently stored field records. Preserve those through an approved separate recovery procedure. Only one app process may write a `DATA_DIR`; do not run offline account scripts against a live process.

## Verify and restore drill

On an isolated host with the backup key supplied securely:

```powershell
npm run backup:verify -- C:\ApprovedBackups\heatsafe.backup.json
npm run backup:restore -- C:\ApprovedBackups\heatsafe.backup.json C:\RecoveryDrills\heatsafe-new
```

These are example paths; replace them with approved absolute locations. The destination's parent must already exist; the destination itself **must not exist**. The command refuses to overwrite any existing directory, validates decryption/checksums/journal, and restores only four allowlisted files. It does not change the active `DATA_DIR`, start a server, delete data or contact services. A failed filesystem write may leave a partial new directory: preserve/investigate it and choose a different new directory for retry.

For a full witnessed drill:

1. Record backup timestamp, build/runtime version, checksum, approved RPO/RTO and start time. Verify the backup, then restore into a new restricted directory.
2. Start the **same application build** on an isolated test port/network using that directory. Explicitly blank Firebase credentials/database URL and SMTP host/user/password so restored outbox messages cannot reach real recipients or be replaced by a remote Firebase mirror. Use fresh test session/device secrets and disable scheduled backup unless using a dedicated test destination. Never simply start the restored `.env` against production providers.
3. Verify account login/roles, node history, incident notes/statuses, audit chain and settings. Passwords are not printed by the verification command. Compare the last restored timestamps and record actual data loss/recovery duration; a successful decryption alone is not an end-to-end recovery drill.
4. Keep records and witness signatures. A production cutover requires a separately approved outage/rollback plan, reconciled remote mirror, secret restoration/rotation and controlled notification resumption. Never overwrite active data as a shortcut.

Automated tests cover isolated encrypted restore, tamper/wrong-key rejection and an enabled scheduler's startup backup. Site recovery duration, off-host storage, key custody and government-witnessed restoration remain unverified.
