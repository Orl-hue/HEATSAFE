# Create the HEATSAFE database and administrator

This guide matches the existing application. Its login uses a username/password,
Node.js scrypt password hashes, and HTTP-only session cookies. Supabase provides
PostgreSQL storage. Users created in Supabase's **Authentication > Users** page
cannot sign into this implementation; adopting Supabase Auth is a separate code
migration. Do not manually insert a plaintext or bcrypt password into HEATSAFE.

## 1. Create the tables in SQL Editor

For a new installation, open `database/postgres/supabase-setup.sql`, copy the
**entire file**, paste it into **Supabase > SQL Editor**, and click **Run** as the
database owner. This creates these tables in the private `heatsafe` schema:

- `schema_version`: exact migration checksums required by application startup.
- `risk_classifications`: the heat-index bands used by the application.
- `sensor_nodes`: station metadata.
- `sensor_readings`: observed environmental readings.
- `predicted_heat_index`: forecast records.
- `app_documents`: application state, configuration, accounts and rate limits.
- `operation_events`: audit records, incident events, sessions and email queue.

The SQL runs in a transaction and refuses to overwrite an existing schema. If
you see **schema heatsafe already exists**, stop; do not delete the schema or
rerun individual fragments. Inspect existing versions instead:

```sql
SELECT version, checksum FROM heatsafe.schema_version ORDER BY version;
SELECT key FROM heatsafe.app_documents ORDER BY key;
```

The expected version numbers are 1 and 2. An installation with only version 1
needs the existing `postgres-setup.js upgrade` workflow in `VERCEL.md`.

The setup SQL intentionally does not insert an administrator or invent readings.
It does not change Supabase's managed `auth` tables. Keep the `heatsafe` schema
out of the exposed Data API schemas; the Node backend connects directly.

## 2. Create a compatible administrator

In the gitignored `.env.vercel.local` file, fill these privately. Use database
connection values from **Supabase > Connect**, not a publishable/service-role API
key. Use an owner/setup connection for this one-time bootstrap.

```dotenv
POSTGRES_HOST=copy-the-pooler-host-from-supabase
POSTGRES_PORT=6543
POSTGRES_DATABASE=postgres
POSTGRES_USER=copy-the-full-pooler-username
POSTGRES_PASSWORD=your-database-password
ADMIN_USERNAME=your-chosen-admin-username
ADMIN_PASSWORD=your-chosen-unique-admin-password
```

The database password and administrator password have different purposes.
Administrator usernames must be 3–64 letters, digits, dots, underscores or hyphens.
Use a unique administrator password of 12–128 characters. Quote values containing
`#` in the dotenv file so they are not interpreted as comments.

From the HEATSAFE folder in PowerShell, run:

```powershell
node --env-file=.env.vercel.local scripts/postgres-bootstrap.js --apply
```

This inserts all four required operational documents and a hashed administrator
account. It refuses populated operational tables. It creates a new empty cloud
installation; existing local telemetry/accounts are not copied. To migrate those,
use the separate import procedure in `VERCEL.md` instead of bootstrap.

Verify in SQL Editor without exposing account details:

```sql
SELECT key FROM heatsafe.app_documents ORDER BY key;
-- Expected: auth-limits, config, state, users

SELECT count(*) AS active_administrators
FROM heatsafe.app_documents AS document
CROSS JOIN LATERAL jsonb_array_elements(document.value->'users') AS account
WHERE document.key = 'users'
  AND account->>'role' = 'administrator'
  AND coalesce((account->>'active')::boolean, true);
-- Expected: at least 1
```

## 3. Configure Vercel production

The production project was inspected and had no environment variables. Creating
tables alone cannot fix that. Under **Project > Settings > Environment Variables**,
add the following for **Production**, then redeploy:

| Variable | Required value |
| --- | --- |
| `NODE_ENV` | `production` |
| `APP_STORAGE` | `postgres` |
| `HISTORY_STORAGE` | `postgres` |
| `POSTGRES_HOST` | Supabase transaction-pooler host |
| `POSTGRES_PORT` | `6543`, or the exact transaction-pooler port provided |
| `POSTGRES_DATABASE` | `postgres`, or the database name provided |
| `POSTGRES_USER` | Full runtime-role pooler username |
| `POSTGRES_PASSWORD` | Runtime database-role password |
| `ADMIN_USERNAME` | The administrator username used for bootstrap |
| `ADMIN_PASSWORD` | The administrator password used for bootstrap |
| `SESSION_SECRET` | An independent randomly generated secret, at least 32 characters |
| `CRON_SECRET` | Another independent randomly generated secret, at least 32 characters |
| `SENSOR_KEY_HASHES` | JSON mapping node IDs to their unique key's lowercase SHA-256 hash |
| `TRUST_PROXY` | `1` |

Create the limited `heatsafe_runtime` database role and apply the runtime grants
listed in `VERCEL.md` before using its credentials in production. Bootstrap uses
the setup/owner connection; production uses the runtime connection.

Generate each session/cron secret separately in your private terminal:

```powershell
node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))"
```

To prepare one device key (repeat for each device and change the ID to match its
firmware), run privately:

```powershell
node -e "const c=require('node:crypto');const key=c.randomBytes(32).toString('hex');console.log('ESP32 SENSOR_API_KEY: '+key);console.log('Vercel SENSOR_KEY_HASHES: '+JSON.stringify({'HS-01':c.createHash('sha256').update(key).digest('hex')}))"
```

Only the original device key goes into that ESP32's firmware. The JSON of hashes
goes into Vercel. For multiple nodes, combine their entries into one JSON object.
Keep generated keys private. Vercel automatically supplies `VERCEL=1`; don't set
`DATA_DIR` or `BACKUP_DIR`. If not using email yet, omit all SMTP variables.

## 4. Redeploy and verify

After configuring the database and environment, redeploy the latest source.

1. `https://heatsafe-livid.vercel.app/api/ready` should return HTTP 200.
2. `/api/me` should return HTTP 200 with `authenticated: false` before login.
3. Open `/admin` and sign in with the administrator from step 2.

The mobile metadata and install-banner messages are unrelated to the 503s.
Their local source fixes also require a new deployment to appear on the live site.

Official connection reference:
https://supabase.com/docs/guides/database/connecting-to-postgres
