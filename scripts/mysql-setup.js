require('dotenv').config({ quiet: true });
const { connectionOptions, schemaPlan, inspectDatabase, initializeEmptyDatabase } = require('../lib/mysqlSetup');

async function main() {
  const command = process.argv[2] || 'plan';
  if (!['plan', 'check', 'init'].includes(command) || process.argv.length > 3) {
    throw new Error('Usage: node scripts/mysql-setup.js [plan|check|init]');
  }
  if (command === 'plan') {
    const plan = schemaPlan();
    console.log(JSON.stringify({ version: plan.version, checksum: plan.checksum, statements: plan.statements.length,
      notice: 'Preparation only. check is read-only; init creates tables in an explicitly configured EMPTY database. Neither imports data nor switches runtime storage.' }, null, 2));
    return;
  }
  const options = connectionOptions();
  const connection = await require('mysql2/promise').createConnection(options);
  try {
    const result = command === 'init' ? await initializeEmptyDatabase(connection) : await inspectDatabase(connection);
    console.log(JSON.stringify(command === 'check' ? { reachable: true, supportedEngine: true, tableCount: result.tables.length, runtimeSwitched: false } : result, null, 2));
  } finally { await connection.end(); }
}

main().catch(error => {
  // Driver messages can contain account names, hosts or SQL values. Do not log them.
  console.error(error.code ? `Database operation failed (${String(error.code).replace(/[^A-Z0-9_]/g, '')}). Check connection, TLS and database privileges privately.` : error.message);
  process.exitCode = 1;
});
