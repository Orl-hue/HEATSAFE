require('dotenv').config({ quiet: true });
const { connectionOptions, schemaPlan, inspectDatabase, initializeEmptySchema, upgradeOperations, safeError } = require('../lib/postgresSetup');

async function main() {
  const command = process.argv[2] || 'plan';
  if (!['plan', 'check', 'init', 'upgrade'].includes(command) || process.argv.length > 3) throw safeError('Usage: node scripts/postgres-setup.js [plan|check|init|upgrade]');
  if (command === 'plan') {
    console.log(JSON.stringify({ migrations: [1, 2].map(version => { const plan = schemaPlan(version); return { version, checksum: plan.checksum, statements: plan.statements.length }; }),
      notice: 'check is read-only; init creates stage 1 in a NEW private schema; upgrade adds empty stage 2 operational tables. Import and runtime activation are separate explicit steps.' }, null, 2));
    return;
  }
  const options = connectionOptions();
  const db = new (require('pg').Client)(options);
  try {
    await db.connect();
    const result = command === 'init' ? await initializeEmptySchema(db) : command === 'upgrade' ? await upgradeOperations(db) : { reachable: true, ...await inspectDatabase(db), runtimeSwitched: false };
    console.log(JSON.stringify(result, null, 2));
  } finally { await db.end(); }
}

main().catch(error => {
  console.error(error.safeToDisplay ? error.message : 'PostgreSQL setup failed. Check connection, TLS, schema and privileges privately; driver details are not logged.');
  process.exitCode = 1;
});
