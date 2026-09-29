# HEATSAFE operational UI requirements

Updated 9 September 2026. Baseline: proposed Tagum City CDRRMO workflows in `TAGUM_CDRRMO_READINESS.md`, not a supplied city-approved UI specification. This implementation is not a government endorsement or a WCAG conformance certification.

The supplied thesis now takes precedence for project scope; see [THESIS_ALIGNMENT.md](THESIS_ALIGNMENT.md). Fixed PAGASA-band labels are separate from configurable alarm thresholds; forecasts and exported snapshots include the band. Pressure displays and rooftop-only descriptions were removed. The forecast screen explicitly identifies the current trend baseline as not the thesis Random Forest model.

## Implemented and checked

September 10 defaults correction: settings show loading/error states instead of presenting editable defaults as saved values. New server state follows clean forms without overwriting unsaved edits. Fresh-only battery summaries identify their scope and show Unknown when no fresh battery value exists. Neither client nor server startup seeds demonstration observations; existing historical records remain intact.

September 10: Reports now includes a historical view with Philippine-date/type/node filters, bounded pages, CSV/Excel/print actions, partial-result labels, and separate empty/unconfigured/error states. It uses the protected Supabase/PostgreSQL archive endpoint rather than substituting rolling history. Browser tests cover the new workflow with intercepted fixtures; live database operation and full accessibility acceptance remain pending.

| UI requirement | Implementation / verification |
| --- | --- |
| Consistent office context | Every authenticated screen identifies the proposed Tagum CDRRMO workflow, acceptance-pending status and local/non-PAGASA source. No city seal or approval claim is invented. |
| Unmistakable data freshness | Shared online/offline context and receipt time; API disconnect marks cached nodes/export rows offline; optional measurements remain unknown; historical chart endpoint says LATEST, never NOW, and labels recorded minute data. |
| Traceable observation | Dashboard source follows the most recently received node rather than the first listed node. PHT timestamps use Asia/Manila regardless of browser locale. Invalid timestamps are not fabricated. |
| Task-focused incident response | Actual incident counts; default active queue; overdue/extreme priority; status/search filters; acknowledgement/escalation notes; explicit resolution prerequisites and confirmation. |
| Role clarity | Current account and role in header; administration hidden for lower roles; viewers see read-only incident history; non-administrators are not shown an empty private email log as if no mail exists. API enforcement remains unchanged. |
| Staff administration | Styled create/edit form; edit username is locked; cancel edit; required initial password; access-change confirmation; busy/error feedback; table regions and expandable audit details. |
| Keyboard operation | Native navigation/header/report buttons; skip link and main landmark; page-title and focus updates; native labeled switches; labeled settings inputs; visible focus treatment. |
| Responsive layout | Desktop sidebar, horizontally scrollable labeled navigation on phones, wrapping header/chart tabs, stacked forms, contained data tables. No page-level horizontal overflow in the checked screens at 1440px, 390px or 320px. |
| Accessible status and styling | Text accompanies risk colors; improved muted text and dark-theme badge colors; notification announcements; reduced-motion CSS; styled light/dark controls and system-font fallbacks. |
| Honest interaction feedback | Loading is distinct from empty incident history; failed incident updates warn that records may be outdated; export/backup errors remain visible; SMTP acceptance is not relabeled as human delivery. |
| Report access | CSV/Excel/print cards are keyboard-operable buttons; snapshot preview is a contained table; print excludes shell/context controls. |

Accessibility improvements are informed by the [W3C WCAG 2.2 quick reference](https://www.w3.org/WAI/WCAG22/quickref/), particularly keyboard access, focus visibility, labeling, status messages, reflow and non-color cues. These changes are targeted improvements, not an assertion that every success criterion has been audited.

## Reproducible verification

`npm test`: 38 tests passed, including incident sorting/filtering/counts, explicit Philippine-time formatting/source selection, missing-value handling, disconnected export status and requested/confirmed/historical device sampling labels.

`npm run build`: production frontend compiles successfully.

Browser check (requires a locally installed Chrome and a running HEATSAFE static server):

```powershell
npm install --prefix .tmp-ui-tools --no-package-lock --no-audit --no-fund playwright
node scripts/ui-smoke.cjs
```

The script intercepts all API requests with synthetic fixtures and blocks non-local requests. It never writes real staff accounts, telemetry or notifications. It checks the administrator's ten screens at three widths plus viewer/operator screens, acknowledgement controls, resolved filtering, keyboard navigation, light-theme switching, polling disconnect/recovery, missing optional values, historical canvas labels, opt-in maintenance preferences and device sampling confirmation. The recorded run passed **119 assertions** with no uncaught page errors. Screenshots are in `.tmp-ui-results` (ignored temporary files).

Browser fixture tests verify presentation and interaction, not live end-to-end integration, notification delivery or actual government acceptance. Backend authorization is tested separately in the API suite.

## Still requires review

- CDRRMO-approved UI/report template, required branding/language, duty-officer user acceptance and training sign-off.
- Formal accessibility evaluation, screen-reader testing, full contrast audit, 200%/400% zoom checks and testing on intended field devices/browsers. Map/chart alternatives and all legacy page controls need review before claiming full WCAG conformance.
- City-approved operational deadlines, response text and privileged authentication policy; real sensor/forecast/notification validation remains separate from UI quality.

Use `ACCEPTANCE_RECORD.md` to record observed outcomes and approvers. Passing UI checks cannot supply missing institutional approvals.
