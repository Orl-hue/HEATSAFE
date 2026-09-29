require('dotenv').config({ quiet: true });
const { connectionOptions, safeError } = require('../lib/postgresSetup');
const { newInstallation } = require('../lib/postgresBootstrap');
const { importSnapshot } = require('../lib/postgresImport');

async function main() {
  if (process.argv.length === 2) {
    console.log('Not run. After postgres:init and postgres:upgrade, set ADMIN_USERNAME/ADMIN_PASSWORD privately and run npm run postgres:bootstrap -- --apply. This creates a NEW empty installation and refuses populated operational tables. To preserve existing local records, use postgres:import instead.');
    return;
  }
  if (process.argv.length !== 3 || process.argv[2] !== '--apply') throw safeError('Usage: postgres-bootstrap.js [--apply]');
  const snapshot = newInstallation();
  const db = new (require('pg').Client)(connectionOptions());
  try { await db.connect(); console.log(JSON.stringify(await importSnapshot(db, snapshot))); }
  finally { await db.end(); }
}
main().catch(error => { console.error(error.safeToDisplay ? error.message : 'Bootstrap failed; check database configuration privately. No existing records were overwritten.'); process.exitCode = 1; });
