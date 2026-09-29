const { context, KEYS } = require('./appStorage');
const { connectionOptions, verifySchemaVersions } = require('./postgresSetup');
const { serialTasks } = require('./serialTasks');
const unavailable = () => Object.assign(new Error('Application database unavailable; no local fallback was used'), { statusCode: 503 });
const MAX_DOCUMENT_BYTES = 16 * 1024 * 1024;
const MAX_JOURNAL_BYTES = 25 * 1024 * 1024;

class PostgresStore {
  constructor(pool) {
    this.pool = pool;
    // Serialize mutable state/config references within a warm instance; the
    // transaction advisory lock serializes changes across Vercel instances.
    this.run = serialTasks(task => this.transact(task), 32);
  }
  async initialize() {
    try { await verifySchemaVersions(this.pool, true); }
    catch { throw unavailable(); }
  }
  async publicState() {
    // Anonymous reads need only the committed state document, never credentials
    // or the audit journal, and do not need to block an administrative writer.
    try {
      const { rows } = await this.pool.query("SELECT value->'nodes' AS nodes, value->'settings'->'samplingInterval' AS sampling_interval FROM heatsafe.app_documents WHERE key='state'");
      if (rows.length !== 1 || !Array.isArray(rows[0].nodes)) throw unavailable();
      return { nodes: rows[0].nodes, settings: { samplingInterval: rows[0].sampling_interval } };
    } catch { throw unavailable(); }
  }
  async transact(task) {
    let db, scope, failed = false;
    try {
      db = await this.pool.connect();
      await db.query('BEGIN');
      // Wait briefly for another invocation instead of losing concurrent updates.
      await db.query("SET LOCAL lock_timeout = '5s'");
      await db.query("SET LOCAL statement_timeout = '10s'");
      await db.query("SET LOCAL idle_in_transaction_session_timeout = '15s'");
      await db.query('SELECT pg_advisory_xact_lock(721004, 1)');
      const { rows: documents } = await db.query('SELECT key, value FROM heatsafe.app_documents ORDER BY key');
      if (documents.length !== KEYS.length || KEYS.some(key => !documents.some(row => row.key === key))) throw unavailable();
      const { rows: [size] } = await db.query('SELECT COALESCE(SUM(octet_length(record)), 0)::text AS bytes FROM heatsafe.operation_events');
      if (Number(size.bytes) > MAX_JOURNAL_BYTES) throw unavailable();
      const { rows: events } = await db.query('SELECT record FROM heatsafe.operation_events ORDER BY sequence');
      scope = { db, active: true, documents: Object.fromEntries(documents.map(row => [row.key, row.value])),
        dirty: new Set(), journal: events.map(row => row.record), appended: [], journalCache: null };
      if (Buffer.byteLength(JSON.stringify(scope.documents)) > MAX_DOCUMENT_BYTES) throw unavailable();
      // Verify before any mutation, including auth. Never reset a corrupt chain.
      require('./operations').verifyJournal(scope.journal.length ? `${scope.journal.join('\n')}\n` : '');
      const result = await context.run(scope, task);
      if (Buffer.byteLength(JSON.stringify(scope.documents)) > MAX_DOCUMENT_BYTES ||
          Number(size.bytes) + scope.appended.reduce((n, record) => n + Buffer.byteLength(record), 0) > MAX_JOURNAL_BYTES) throw unavailable();
      for (const key of scope.dirty) {
        const update = await db.query('UPDATE heatsafe.app_documents SET value=$2::jsonb, updated_at=CURRENT_TIMESTAMP WHERE key=$1', [key, JSON.stringify(scope.documents[key])]);
        if (update.rowCount !== 1) throw unavailable();
      }
      for (const record of scope.appended) {
        await db.query('INSERT INTO heatsafe.operation_events (sequence, record) VALUES ($1, $2)', [String(JSON.parse(record).sequence), record]);
      }
      await db.query('COMMIT');
      return result;
    } catch (error) {
      failed = true;
      if (db) { try { await db.query('ROLLBACK'); } catch { /* Discard this connection. */ } }
      // An intentionally aborted HTTP response contains no driver details.
      if (error.responseAborted === true) throw error;
      throw unavailable();
    } finally { if (scope) scope.active = false; db?.release(failed); }
  }
  async close() { await this.pool.end(); }
}
function createPostgresStore(env = process.env) {
  const pool = new (require('pg').Pool)(connectionOptions(env));
  if (env.VERCEL === '1') require('@vercel/functions').attachDatabasePool(pool);
  pool.on('error', () => console.error('Application database connection interrupted'));
  return new PostgresStore(pool);
}
module.exports = { PostgresStore, createPostgresStore, MAX_DOCUMENT_BYTES, MAX_JOURNAL_BYTES };
