# HEATSAFE mobile access

HEATSAFE now offers a responsive mobile web/PWA experience. It is the same authenticated system and backend, not a separate Android/iOS application or app-store release.

## Features

- At widths up to 720px: fixed bottom shortcuts for Home, Live, Alerts and Settings. All pages brings the full navigation into view and focuses the current page. Administrator-only pages remain role-filtered and API-authorized.
- Touch targets, 16px mobile input text, display-cutout/safe-area padding and space for bottom navigation. Existing confirmation dialogs and session timeouts remain in effect.
- Refresh monitoring data fetches the current server state without changing settings. A successful refresh does not mean a sensor is online; inspect receipt time and sensor status.
- Settings → HEATSAFE on your phone offers installation when the browser exposes an install prompt, or manual home-screen guidance otherwise. Cancellation does not prevent ordinary browser use. Icons frame the existing approved shield, without replacing the logo.
- A device-offline notice and a generic connection-failure page. Browser connection detection is not a server-health or sensor-health guarantee.

## Connect a real phone

1. Deploy the existing application to an approved, phone-reachable HTTPS address or have ICT provide a trusted private HTTPS route. The current development server binds only to `127.0.0.1`; neither a phone's localhost address nor simply sharing Wi-Fi makes it reachable. This change does not open firewall ports, change server binding, buy hosting, or create a tunnel.
2. Build with `npm run build`, start the backend, and open its HTTPS URL on the phone. For public deployment complete the production configuration in SECURITY_HARDENING.md first.
3. Sign in with your named account. Open Settings and choose Install HEATSAFE if offered. Otherwise use the browser's Install app/Add to Home Screen option; Safari normally exposes Add to Home Screen through Share. Browser/version support varies. No real OS installation or physical iPhone test has been performed in this pass.
4. Verify fresh readings with the actual ESP32 before relying on the phone for monitoring. Sensor enrollment, firmware upload and internet connectivity are separate work.

## Offline and alerts: deliberate limits

The service worker caches only `/offline.html` and `/offline.css`. These are a generic notice without readings or account data. It does not cache API responses, dashboard HTML, map tiles, sensor records, or user operations. Navigation is network-first; an actual server error response is not hidden by the offline notice. Reconnection returns through normal authentication. No queued mutations, background telemetry or push-notification permission requests are implemented.

When the app is closed or suspended it is not a continuously running alarm receiver. Existing server-side email alerts remain separate; they depend on the server, configured recipients and working SMTP. An installed mobile app does not make a stopped desktop server available or replace CDRRMO emergency communication procedures.

On devices shared between personnel, log out and use individual accounts. Installation does not bypass the 30-minute inactivity/12-hour absolute session limits. No permanent-login option was added.

## Build, verification and updates

Vite copies `public/` into `dist/`, and generates self-contained SVG app icons from the approved logo. Docker's build stage now copies `public/` too. Keep the source assets for rebuilding; deploy the newly built `dist/` through the existing backend. Existing MIME handling supports JSON manifests, SVG icons and JS workers; no backend restart is required solely to serve these rebuilt files.

The offline worker registers only in production frontend builds on secure contexts (HTTPS or browser-recognized localhost). It updates normally without forcibly reloading an operator's unsaved work. Its only persistent cache is the generic notice. A worker waiting on old tabs can activate after those tabs close.

`npm run check` includes unit checks for the manifest, Docker assets and offline-worker privacy boundaries. `node scripts/mobile-ui-check.cjs` uses Chrome mobile emulation and mocked APIs for roles, touch targets, themes, refresh/error/offline handling, installation UI, manifest/icons, actual offline-worker fallback and reconnect. Installation prompts are simulated, not accepted at the OS level. Existing UI smoke tests remain applicable.

References: [MDN installable web apps](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable), [manifest icons](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference/icons), and [secure-context service-worker registration](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerContainer/register).
