# Review fixes and remaining activation

The app changes were deployed to https://heatsafe-livid.vercel.app on October 2,
2026. No live recipients, thresholds, telemetry, or firmware were changed by this
review. The server currently stores 42 °C danger,
52 °C extreme, 30-minute forecast horizon, and 30-second device sampling.

## Independent maintenance on Vercel Hobby

Vercel's daily cron remains a fallback. Supabase Cron can call the existing
authenticated maintenance endpoint every minute, even when the dashboard is
closed and the ESP32 stops reporting. The endpoint deduplicates checks across
instances and records a separate scheduler heartbeat. Settings shows this
heartbeat separately from request-driven checks; a heartbeat older than three
minutes is marked unconfirmed or overdue. Heartbeat freshness does not prove
email delivery; check delivery records separately.

After user approval, pg_cron and pg_net were installed, and the every-minute job
was activated on October 2, 2026 at 12:21 UTC. Its production authentication check
returned HTTP 200. The old Vercel CRON_SECRET was sensitive and unreadable; only
that scheduler token was rotated and its matching value stored in Supabase Vault.
No production secret export was performed. SMTP is not configured in the live
project, so email delivery remains unavailable until an email account is set up.
Automatic runs at 12:22 and 12:23 UTC both completed with HTTP 200 and no timeout.
The live state recorded the scheduler heartbeat at 12:23:01 UTC. Settings remained
42/52 °C, 30 minutes ahead, and 30-second sampling. The email dependency was also
patched; the production build reported zero known dependency vulnerabilities,
and all 92 automated tests passed.
Installation requires a database role that can
enable the extensions and create cron jobs; do not give browser users these rights.

PowerShell commands from the repository root:

```powershell
$env:MAINTENANCE_ORIGIN = 'https://heatsafe-livid.vercel.app'
node scripts/maintenance-scheduler.cjs plan
node scripts/maintenance-scheduler.cjs check
# After approval:
node scripts/maintenance-scheduler.cjs install
# Run after at least two scheduled minutes:
node scripts/maintenance-scheduler.cjs check
# Roll back activation without deleting history:
node scripts/maintenance-scheduler.cjs disable
```

The script reads database credentials from `.env.vercel.local` (or a filename passed
as the third argument). Installation uses CRON_SECRET if present, otherwise the
existing scheduler token from Vault. Tokens are parameterized into Vault and not embedded in
the cron command. Successful activation requires an active minute schedule, a
recent HTTP 200 response, and a recent scheduler heartbeat in Settings. A cron
SQL success alone only proves the HTTP request was queued. Confirm an actual
maintenance-email delivery only with the recipient's authorization. Check the
scheduler after any database pause/resume or token rotation; rerun install to
refresh a rotated token and URL. Scheduled invocations consume hosting resources.

References: [Vercel cron limits](https://vercel.com/docs/cron-jobs/usage-and-pricing),
[Supabase scheduled HTTP requests](https://supabase.com/docs/guides/functions/schedule-functions).

## Hardware verification when the ESP32 is available

No USB serial port was detected during this review. Physical operation remains
unverified; do not infer battery depletion or charging failure from the last 0%
report alone. The last database check received HS-01 telemetry on September 30,
2026 at 1:31 PM PHT; this is historical evidence, not a current measurement.

1. Connect the USB data cable, choose the detected port, and close other serial
   monitors. Capture startup and HTTP response logs at 115200 baud. Never share
   the Wi-Fi password or sensor API key.
2. Confirm a fresh real sensor report and the updated timestamp in Sensor nodes.
   Settings should show the saved sampling interval and the device-reported
   interval together. Verify the second successful report after changing sampling;
   the first response delivers the setting and a later report acknowledges it.
3. Test RGB LED GPIO4/25/18 and active buzzer GPIO19 with the prepared local bench sketch
   only while an observer can confirm both outputs. Do not inject fabricated heat
   readings into production. Restore the normal firmware after the test.
4. With power disconnected, inspect the battery divider and ground connections.
   Firmware assumes GPIO34 reads half the cell voltage (two equal resistors).
   Measure actual battery and divider voltages with a multimeter, then compare
   raw ADC and calibrated millivolt readings. Do not connect the cell directly to
   GPIO34. Adjust calibration only after measuring the actual circuit.
5. Confirm the charger's CHRG output is wired to GPIO27; firmware assumes active
   low. Compare readings with charging and non-charging conditions. CHRG inactive
   can mean a full battery as well as no input; it does not prove solar failure.
6. Turn the hotspot off and back on. Verify loss of freshness, reconnection, a new
   real report, restored sampling confirmation, and current alarm commands.
7. Record observed results and restore normal firmware. Firmware currently holds
   the last alarm command during communication failure; it does not provide
   autonomous offline heat detection.

## UI and history behavior

Admin pages have `/admin/<page>` URLs, refresh persistence and Back/Forward support.
Leaving edited Settings prompts before discarding changes. Theme preference uses
local browser storage; passwords and drafts are never stored there.

The public chart still uses at most 720 retained readings. Each selected period
now reports actual timestamp coverage and explicitly marks partial/unavailable
coverage. Full archive exports remain available through authenticated Reports.

The delivered logo is a 16 KB WebP. App icons are 35 KB and 206 KB PNGs. The original
approved artwork is preserved. `scripts/optimize-branding.cjs` regenerates delivery
assets using the existing local Playwright browser tools.
