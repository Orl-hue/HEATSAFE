# HEATSAFE

HEATSAFE is a Node.js and React heat-index monitoring dashboard with authenticated administration, ESP32/BME280 telemetry ingestion, email alerts, local JSON persistence, and an optional server-side Firebase mirror.

Thesis alignment is in progress: see [the requirement matrix and remaining work](THESIS_ALIGNMENT.md). Opt-in [MySQL](MYSQL_HISTORY.md) and [Supabase/PostgreSQL storage](SUPABASE.md) are available but not activated by default. The [Vercel Hobby + Supabase Free guide](VERCEL.md) covers the prepared serverless adapter, database-backed sessions and deployment steps. Cloud credentials and live deployment verification are still required. The current forecast is a labeled trend baseline, not the thesis Random Forest model.

## Requirements

Phone support: see [mobile navigation, home-screen installation and connection requirements](MOBILE.md). Mobile monitoring still requires a reachable running server; no offline readings or background push alerts are provided.

- Node.js 22.12 or newer
- npm 10 or newer
- A persistent writable directory for file mode, or initialized PostgreSQL operational storage for Vercel
- HTTPS at the reverse proxy or hosting platform

## Local development

```powershell
npm ci
npm run build
npm start
```

Open `http://127.0.0.1:3000`. Development binds only to loopback. Before first startup with an empty data directory, configure `ADMIN_USERNAME` and an `ADMIN_PASSWORD` of 12–128 characters; there is no default password. Existing accounts are unchanged. Local bench tests can use an explicitly configured shared `SENSOR_API_KEY`; production requires a unique key for each node through `SENSOR_KEY_HASHES`. See [security setup and remaining release gates](SECURITY_HARDENING.md). Do not expose a development server through a tunnel or public proxy.

Run all checks with:

```powershell
npm run check
npm audit
```

## Production deployment

1. Copy `.env.example` to `.env` and replace every required placeholder. Generate secrets with:

   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

2. Keep `DATA_DIR` on a persistent disk. The included container uses `/var/lib/heatsafe` and a named Docker volume.
3. Build and start one application replica:

   ```powershell
   docker compose up --build -d
   ```

4. Terminate TLS at a trusted reverse proxy or managed hosting platform. Compose publishes HTTP only to `127.0.0.1:3000` for a host reverse proxy. A containerized proxy should use a private shared Docker network, not a public HTTP port. The production session cookie is HTTPS-only. Set `TRUST_PROXY=1` only when that trusted proxy replaces, rather than merely appends, the client forwarding header.
5. Configure the platform health check as `GET /api/ready`. `GET /api/health` is the liveness endpoint.

JSON file mode supports one application replica. Vercel requires PostgreSQL mode, with transactions serializing changes across function instances. Follow [VERCEL.md](VERCEL.md) for that deployment instead of the Docker commands above.

Do not deploy by uploading the whole working directory. In particular, never upload `.env`, `serviceAccountKey.json`, `data/users.json`, or other local state. The Docker build excludes them.

### Firebase (optional)

Firebase access now occurs only through the server-side Admin SDK; the browser does not connect directly to Realtime Database. Mount the service-account JSON as a platform secret, set `GOOGLE_APPLICATION_CREDENTIALS` and `FIREBASE_DATABASE_URL`, and deploy the private rules before enabling the mirror:

```powershell
firebase deploy --only database --project YOUR_PROJECT_ID
```

The included `database.rules.json` denies direct client reads and writes. Firebase Admin SDK requests continue to work with service-account credentials.

### Existing persistent data

`ADMIN_USERNAME` and `ADMIN_PASSWORD` seed only an empty data directory. If `users.json` already exists, use the current password and change it under **Settings → Account**. Do not assume changing `.env` replaces an existing password.

If the existing password is unavailable, set `ADMIN_USERNAME`, `ADMIN_PASSWORD`, and `DATA_DIR` for that deployment, then run `npm run reset-admin-password` once from the application host.

## Device authentication

Every production device must send its own unique random key (not its hash) through either:

```http
X-API-Key: your-random-sensor-key
```

or a Bearer authorization header. The server's `SENSOR_KEY_HASHES` maps that device's node ID to the SHA-256 hash of its key. A key cannot submit another node's readings. Remove/replace a node's hash and restart the server to revoke/rotate access. A shared `SENSOR_API_KEY` is accepted only in development when no registry is configured. The firmware uses `X-API-Key`.

For the multi-node simulator, use only an isolated local-development instance with a dedicated shared test key; never send simulations to production:

```powershell
$env:SENSOR_API_KEY = 'the-same-key-used-by-the-server'
npm run simulate
```

## ESP32 firmware

The sketch is at `Firmware/heatsafe_node.ino`. Install the Adafruit BME280 Library and ArduinoJson, then set:

- `WIFI_SSID`
- `WIFI_PASSWORD`
- `SERVER_BASE_URL`
- `SENSOR_API_KEY`
- a unique `NODE_ID` and node location

The firmware defaults to HTTPS, a configured root CA, and synchronized network time. HTTP requires explicit `ALLOW_INSECURE_HTTP_FOR_BENCH_TEST` opt-in and is only for isolated bench tests. The independent indicator task retains the last valid server alarm command during network failures; when no heat LED command is active, a slow LED blink indicates communication/sensor failure. This is an engineering default pending city approval, not autonomous offline heat detection. Compile, flash and test hardware wiring, alarm timing during outages, battery calibration, certificate/time failures and recovery before relying on it.

Updated firmware starts at 60 seconds and receives a versioned `deviceConfig` in each successful sensor response. Sampling changes apply after that response (integer 5–3600 seconds). Its next telemetry POST reports `samplingIntervalSeconds`, displayed in Sensor nodes as confirmed/pending/unconfirmed. Older firmware must be reflashed; offline devices cannot receive changes. The interval is not persisted across reboot. Freshness uses the longer of requested and last reported cadence while a change is pending. This protocol is software-tested; physical execution remains unverified.

## Operational notes

For the proposed Tagum City CDRRMO rollout, see [the readiness and acceptance matrix](TAGUM_CDRRMO_READINESS.md). Government acceptance is still pending; this repository is not a certified or endorsed government early-warning system.

Map locations must be surveyed WGS84 coordinates. Send `coordinateSystem: "WGS84"` with valid `lat` and `lng`; old 0–100 demo grid values are intentionally not plotted. In the firmware, set the surveyed coordinates and enable `NODE_LOCATION_CONFIGURED` only after checking the site.

- `/` opens the public dashboard without login. Its read-only `/api/public/dashboard` endpoint publishes only location names, observation times, freshness, temperature, humidity and heat index. Internal device details, alerts, reports, settings, accounts and audit records remain private.
- `/admin` opens administrator sign-in and the full management dashboard. Only active administrator accounts can log in, access private APIs or make changes. Existing viewer/operator accounts and sessions no longer grant access; no accounts are automatically promoted. Administrators can explicitly promote an existing account or disable it from Administration.
- `/api/sensors` and `/api/firebase` writes require a key authorized for the submitted node ID and are rate-limited.
- Telemetry ranges and node identifiers are validated server-side; danger categories are computed by the server.
- Session cookies are signed, HTTP-only, `SameSite=Strict`, and `Secure` in production.
- Password changes, role/status changes and logout invalidate previously issued sessions for that user.
- Administrator sessions expire after 30 minutes without interaction or 12 hours total. File-mode sessions also expire on restart; PostgreSQL sessions survive function restarts. Polling does not renew sessions. The public dashboard needs no session.
- Login has IP throttling plus persistent per-account throttling; password changes have their own persistent limit. Keep `DATA_DIR/auth-limits.json` private and persistent. Do not reset it to evade a lockout; wait for the 15-minute window.
- State/config/user writes use atomic file replacement.

See [the operating guide](OPERATIONS.md) for Administration, incident acknowledgement/escalation, SMTP retry behavior, encrypted backup configuration and safe restore commands. Use [the acceptance record](ACCEPTANCE_RECORD.md) for the city-witnessed field tests and approvals. The new local operations journal is independent of the Firebase mirror and included in backups; protect its volume and off-host copies. Automatic backups are inactive until a separate `BACKUP_KEY` and approved `BACKUP_DIR` are configured.

Reverse proxies must preserve the original browser `Host` header for same-origin checks. Vite's development proxy is configured accordingly. Do not use multiple application workers or concurrent offline account-management scripts with one `DATA_DIR`.
