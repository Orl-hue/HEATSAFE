// Plan by default. --run exports the private HEATSAFE schema without changing it.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { pipeline } = require('node:stream/promises');
const { connectionOptions } = require('../lib/postgresSetup');

function plan() {
  return { format: 'PostgreSQL custom archive', schema: 'heatsafe',
    includes: ['application documents and accounts', 'sessions and authentication limits', 'audit events', 'sensor nodes', 'sensor readings', 'issued forecasts', 'schema versions'],
    excludes: ['Supabase auth/storage schemas', 'Vault secrets and cron extensions'],
    requirements: 'pg_dump matching the database major version; direct or session connection; protected output location',
    restore: 'Use pg_restore --exit-on-error --single-transaction --no-owner --no-privileges against a separate empty database. Verify it before switching the application.' };
}
async function backup(filename, env = process.env) {
  if (!filename) throw new Error('Specify a new output file');
  const config = connectionOptions(env);
  if (config.port === 6543) throw new Error('Use a direct or session database connection for backup, not the transaction pooler');
  const outputPath = path.resolve(filename);
  // Reserve the destination before starting the process; never overwrite a backup.
  const descriptor = fs.openSync(outputPath, 'wx', 0o600);
  let caFile;
  let child;
  let output;
  try {
    if (config.ssl?.ca) {
      caFile = path.join(os.tmpdir(), `heatsafe-backup-ca-${crypto.randomUUID()}.pem`);
      fs.writeFileSync(caFile, config.ssl.ca, { flag: 'wx', mode: 0o600 });
    }
    child = spawn('pg_dump', ['--format=custom', '--schema=heatsafe', '--no-owner', '--no-privileges', '--no-password'], {
      shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
      env: { ...env, PGHOST: config.host, PGPORT: String(config.port), PGDATABASE: config.database,
        PGUSER: config.user, PGPASSWORD: config.password, PGCONNECT_TIMEOUT: '10',
        PGSSLMODE: config.ssl ? 'verify-full' : 'disable', PGSSLROOTCERT: caFile || env.POSTGRES_SSL_CA || env.PGSSLROOTCERT || '' },
    });
    const exited = new Promise((resolve, reject) => {
      child.once('error', () => reject(new Error('Cannot start pg_dump. Install the matching PostgreSQL client tools.')));
      child.once('exit', code => code === 0 ? resolve() : reject(new Error('Database export failed. Check database access, TLS and pg_dump version.')));
    });
    output = fs.createWriteStream(outputPath, { fd: descriptor, autoClose: true });
    await Promise.all([exited, pipeline(child.stdout, output)]);
    return { ok: true, file: outputPath, schema: 'heatsafe', historicalArchiveIncluded: true, restoreVerified: false };
  } catch (error) {
    child?.kill();
    if (output) {
      output.destroy();
      if (!output.closed) await new Promise(resolve => output.once('close', resolve));
    } else fs.closeSync(descriptor);
    try { fs.unlinkSync(outputPath); } catch { /* Only this newly reserved output is removed. */ }
    throw error;
  } finally { if (caFile) fs.unlinkSync(caFile); }
}
async function main() {
  const args = process.argv.slice(2);
  if (!args.length || args[0] === 'plan') { console.log(JSON.stringify(plan(), null, 2)); return; }
  if (args[0] !== '--run' || !args[1]) throw new Error('Use plan or --run <new-backup.dump> [environment-file]');
  if (args[2]) require('dotenv').config({ path: args[2], quiet: true });
  console.log(JSON.stringify(await backup(args[1]), null, 2));
}
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { plan, backup };
