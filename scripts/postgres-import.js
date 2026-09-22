require('dotenv').config({ quiet: true });
const { connectionOptions, safeError } = require('../lib/postgresSetup');
const { readSource, importSnapshot } = require('../lib/postgresImport');
async function main() {
  const args = process.argv.slice(2);
  if (args.length === 0) {
    console.log('Not run. Stop the old backend and back up its DATA_DIR first. Preview with npm run postgres:import -- --source ABSOLUTE_DIRECTORY. To import into EMPTY operational tables, append --apply --server-stopped. Source files are never modified.');
    return;
  }
  const apply = args.length === 4 && args[2] === '--apply' && args[3] === '--server-stopped';
  if (args[0] !== '--source' || (!apply && args.length !== 2)) throw safeError('Usage: postgres-import.js --source ABSOLUTE_DIRECTORY [--apply --server-stopped]');
  const snapshot = readSource(args[1]);
  if (!apply) {
    console.log(JSON.stringify({ validated: true, documents: 4, journalEvents: snapshot.records.length, users: snapshot.documents.users.users.length, databaseContacted: false, sourceFilesModified: false }));
    return;
  }
  const db = new (require('pg').Client)(connectionOptions());
  try { await db.connect(); console.log(JSON.stringify(await importSnapshot(db, snapshot))); }
  finally { await db.end(); }
}
main().catch(error => { console.error(error.safeToDisplay ? error.message : 'Import failed; inspect the configured database and source privately. No local fallback was used.'); process.exitCode = 1; });
