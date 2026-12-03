# HEATSAFE public monitoring interface

The public viewer at `/` uses React, Tailwind CSS utilities, Motion and Chart.js.
The protected workspace at `/admin` is loaded separately. The existing Supabase
PostgreSQL / Vercel server architecture continues to serve readings through the
same-origin API; database credentials are never sent to the browser.

## Preview

Run `npm run dev` and open `http://127.0.0.1:5173`. Start the existing backend
separately with `npm start` to use live sensor observations. The dashboard has no
simulated demo mode; unavailable or stale sensor readings remain blank. A separate
regional weather context uses Open-Meteo estimates for Tagum City: air temperature,
relative humidity and apparent temperature. It refreshes every 15 minutes and does
not replace campus sensor readings or determine HEATSAFE risk levels.

The viewer checks for new readings at the saved sampling interval (30 seconds by
default). Sampling changes take effect after an updated device reports successfully.
Requests pause in hidden tabs, time out after 10 seconds, and retry automatically.
Freshness is evaluated every second against the server's
`observedAt` and `validUntil`; stale, future or disconnected readings are never
presented as current. This is API polling, not a direct Supabase Realtime subscription.

## History and privacy

`GET /api/public/history?location=0` accepts a zero-based index into the existing
public location list and returns at most 720 retained observations within seven
days. It publishes only observation time, temperature, humidity and heat index.
It rejects writes and malformed location parameters. IDs, credentials, coordinates,
battery, incident notes and administration data are excluded by explicit projection.
Unknown locations return an empty series.

Charts use actual observation times and five selectable windows: Live (15 minutes),
1 Hour, 6 Hours, 24 Hours and 7 Days. This is the rolling per-station history already
stored in the operational state, including Supabase-backed state in production.
It is not the private long-term archive: a seven-day selection does not guarantee
seven days of retention. This limitation appears below the charts. Missing values
stay missing. A table supplies exact readings without requiring chart interaction.

The existing shared heat classification is preserved, including extreme caution
at 33°C, danger at 42°C, and extreme danger at 52°C. At danger levels, an alert
appears above the readings with the current value and written category.

## Responsive design and verification

Desktop uses four metric cards and two charts per row. Tablet uses two metric
cards. Phones show heat index and risk first, with full-width charts, a collapsible
menu, bottom navigation, and contained table scrolling. Reduced-motion preferences
disable decorative animations, chart animation, and number interpolation.

Run `npm run build` and `npm test`. For the local Chrome fixture check, install
Playwright into `.tmp-ui-tools` as described in `UI_REQUIREMENTS.md`, run the Vite
server, then run `node scripts/public-dashboard-ui-check.cjs`.
The browser check covers six widths from 320 to 1440px, location/period selection,
history tables, mobile menu, stale/error/empty states, retry, danger alerts and the
weather context display. Screenshots are saved in the ignored `.tmp-ui-results`
directory.

Deployment and a real ESP32-to-Supabase connection still require the environment
configuration and verification described in `VERCEL.md` and `SUPABASE.md`.
