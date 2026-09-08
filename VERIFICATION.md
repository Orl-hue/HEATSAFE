# System verification

Verified against the current local build on 2026-09-07.

## Results

| Measure | Result | Meaning |
| --- | --- | --- |
| Automated software checks | 26 passed / 26 run (100%) | The tested scenarios pass; this is not a system reliability or prediction-accuracy percentage. |
| Production frontend build | Passed | Vite can compile the current application. |
| Browser UI checks | 90 assertions passed | Chrome; 1440/390/320px; intercepted synthetic fixtures, role visibility and selected interactions. Not a full accessibility or live-system acceptance test. |
| Retrospective forecast accuracy | Not measurable yet | No per-node history or matching future observations were available. |
| Real hardware and alert delivery | Not measured in this run | The integration tests use isolated test data, with external notifications disabled. |
| Encrypted recovery | Isolated restore and scheduled-startup snapshot passed | Wrong keys/tampering/existing restore targets are rejected. Off-host storage and a witnessed full-service recovery drill remain pending. |
| Production dependency audit | `npm audit --omit=dev --json` reported 0 known vulnerabilities | Registry advisory result for this installed dependency tree; not a penetration test or guarantee of no vulnerabilities. |

The synthetic Random Forest's old R-squared score is not the success rate of this system. The operational forecast uses timestamped temperature/humidity trends and the heat-index equation. Prediction alerts remain disabled pending validation.

Tagum CDRRMO deployment acceptance remains open. See `TAGUM_CDRRMO_READINESS.md`. Additional checks cover explicit coordinates, category boundaries, report timestamps/provenance and CSV formula protection. Firmware location changes were reviewed but not compiled or field-tested.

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
