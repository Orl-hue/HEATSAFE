// Supabase cron setup. Default is a read-only plan; install is explicit.
// Credentials stay in the environment/Vault, never in cron text or output.
const fs = require('node:fs');
const { Client } = require('pg');
const { connectionOptions } = require('../lib/postgresSetup');
const JOB = 'heatsafe-maintenance';
function plan(origin) {
  const url = new URL(origin);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error('Use an HTTPS site origin without a path, query or credentials');
  return { job: JOB, schedule: '* * * * *', endpoint: `${url.origin}/api/maintenance`,
    effect: 'Check device health and deliver queued emails to saved enabled recipients, including while the dashboard is closed.' };
}
const command = "SELECT heatsafe.invoke_maintenance()";
async function install(db, origin, token, active = true) {
  const setup = plan(origin);
  if (typeof token !== 'string' || token.length < 32) throw new Error('CRON_SECRET must contain at least 32 characters');
  await db.query('BEGIN');
  try {
    await db.query('CREATE EXTENSION IF NOT EXISTS pg_cron');
    await db.query('CREATE EXTENSION IF NOT EXISTS pg_net');
    await db.query('CREATE EXTENSION IF NOT EXISTS supabase_vault');
    const existing = await db.query('SELECT command FROM cron.job WHERE jobname=$1', [JOB]);
    if (existing.rows.some(row => row.command !== command)) throw new Error('A different job already uses this name');
    for (const [name, value] of [['heatsafe_maintenance_url', setup.endpoint], ['heatsafe_maintenance_token', token]]) {
      const found = await db.query('SELECT id FROM vault.secrets WHERE name=$1', [name]);
      if (found.rows.length) await db.query('SELECT vault.update_secret($1::uuid, $2::text)', [found.rows[0].id, value]);
      else await db.query('SELECT vault.create_secret($1::text, $2::text)', [value, name]);
    }
    await db.query(`CREATE TABLE IF NOT EXISTS heatsafe.maintenance_dispatch (
      singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton), request_id bigint NOT NULL, requested_at timestamptz NOT NULL)`);
    await db.query(`CREATE OR REPLACE FUNCTION heatsafe.invoke_maintenance() RETURNS void
      LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $body$
      DECLARE target text; token text; request bigint;
      BEGIN
        SELECT decrypted_secret INTO STRICT target FROM vault.decrypted_secrets WHERE name='heatsafe_maintenance_url';
        SELECT decrypted_secret INTO STRICT token FROM vault.decrypted_secrets WHERE name='heatsafe_maintenance_token';
        SELECT net.http_get(url := target, headers := jsonb_build_object('Authorization', 'Bearer ' || token), timeout_milliseconds := 60000) INTO request;
        INSERT INTO heatsafe.maintenance_dispatch(singleton, request_id, requested_at) VALUES (true, request, now())
          ON CONFLICT (singleton) DO UPDATE SET request_id=excluded.request_id, requested_at=excluded.requested_at;
      END $body$`);
    await db.query('REVOKE ALL ON FUNCTION heatsafe.invoke_maintenance() FROM PUBLIC');
    await db.query('REVOKE ALL ON heatsafe.maintenance_dispatch FROM PUBLIC');
    const roles = await db.query("SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated')");
    for (const { rolname } of roles.rows) {
      await db.query(`REVOKE ALL ON FUNCTION heatsafe.invoke_maintenance() FROM ${rolname}`);
      await db.query(`REVOKE ALL ON heatsafe.maintenance_dispatch FROM ${rolname}`);
    }
    await db.query('SELECT cron.schedule($1::text, $2::text, $3::text)', [JOB, setup.schedule, command]);
    if (!active) await db.query('SELECT cron.alter_job(jobid, active := false) FROM cron.job WHERE jobname=$1', [JOB]);
    await db.query('COMMIT');
    return { ...setup, installed: true, active };
  } catch (error) { await db.query('ROLLBACK'); throw error; }
}
async function check(db) {
  const { rows } = await db.query("SELECT name, installed_version IS NOT NULL AS installed FROM pg_available_extensions WHERE name IN ('pg_cron','pg_net','supabase_vault')");
  const result = { extensions: rows, job: null };
  if (!rows.some(row => row.name === 'pg_cron' && row.installed)) return result;
  result.job = (await db.query('SELECT jobname, schedule, active FROM cron.job WHERE jobname=$1', [JOB])).rows[0] || null;
  if (result.job) {
    result.lastRun = (await db.query('SELECT status, start_time, end_time FROM cron.job_run_details WHERE jobid=(SELECT jobid FROM cron.job WHERE jobname=$1) ORDER BY start_time DESC LIMIT 1', [JOB])).rows[0] || null;
    if ((await db.query("SELECT to_regclass('heatsafe.maintenance_dispatch') AS relation")).rows[0].relation) {
      result.lastHttp = (await db.query('SELECT d.requested_at, r.status_code, r.timed_out FROM heatsafe.maintenance_dispatch d LEFT JOIN net._http_response r ON r.id=d.request_id WHERE d.singleton=true')).rows[0] || null;
    }
  }
  return result;
}
async function main() {
  const action = process.argv[2] || 'plan';
  if (!['plan', 'check', 'prepare', 'install', 'disable'].includes(action)) throw new Error('Use plan, check, prepare, install or disable');
  const filename = process.argv[3] || '.env.vercel.local';
  const env = { ...process.env, ...require('dotenv').parse(fs.readFileSync(filename)) };
  const origin = process.env.MAINTENANCE_ORIGIN || env.MAINTENANCE_ORIGIN;
  if (action === 'plan') { console.log(JSON.stringify(plan(origin), null, 2)); return; }
  const db = new Client(connectionOptions(env));
  try {
    await db.connect();
    if (action === 'install' || action === 'prepare') {
      const token = env.CRON_SECRET || (await db.query("SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='heatsafe_maintenance_token'")).rows[0]?.decrypted_secret;
      console.log(JSON.stringify(await install(db, origin, token, action === 'install'), null, 2));
    }
    else if (action === 'disable') {
      await db.query('SELECT cron.alter_job(jobid, active := false) FROM cron.job WHERE jobname=$1 AND command=$2', [JOB, command]);
      console.log('HEATSAFE scheduled maintenance disabled.');
    } else console.log(JSON.stringify(await check(db), null, 2));
  } finally { await db.end(); }
}
if (require.main === module) main().catch(() => { console.error('Scheduler operation failed. Check the environment file, HTTPS origin, database permissions and extension availability. Credentials were not printed.'); process.exitCode = 1; });
module.exports = { plan, install, check };
