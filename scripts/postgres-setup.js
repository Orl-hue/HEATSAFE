require('dotenv').config({ quiet: true });
const { connectionOptions, schemaPlan, inspectDatabase, initializeEmptySchema, safeError } = require('../lib/postgresSetup');

async function main() {
  const command = process.argv[2] || 'plan';
  if (!['plan', 'check', 'init'].includes(command) || process.argv.length > 3) throw safeError('Usage: node scripts/postgres-setup.js [plan|check|init]');
  if (command === 'plan') {
    const plan = schemaPlan();
    console.log(JSON.stringify({ version: plan.version, checksum: plan.checksum, statements: plan.statements.length,
      notice: 'Stage 1 history only. check is read-only; init creates a NEW private heatsafe schema. Existing schemas are refused. No account migration or runtime switch.' }, null, 2));
    return;
  }
  const options = connectionOptions();
  const db = new (require('pg').Client)(options);
  try {
    await db.connect();
    const result = command === 'init' ? await initializeEmptySchema(db) : { reachable: true, ...await inspectDatabase(db), runtimeSwitched: false };
    console.log(JSON.stringify(result, null, 2));
  } finally { await db.end(); }
}

main().catch(error => {
  console.error(error.safeToDisplay ? error.message : 'PostgreSQL setup failed. Check connection, TLS, schema and privileges privately; driver details are not logged.');
  process.exitCode = 1;
});
