const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const safeError = message => Object.assign(new Error(message), { safeToDisplay: true });

function connectionOptions(env = process.env) {
  for (const key of ['POSTGRES_HOST', 'POSTGRES_DATABASE', 'POSTGRES_USER', 'POSTGRES_PASSWORD']) {
    if (!env[key]?.trim()) throw safeError(`${key} is required; use backend-only database credentials`);
  }
  const port = Number(env.POSTGRES_PORT || 5432);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw safeError('POSTGRES_PORT must be 1 to 65535');
  const local = ['localhost', '127.0.0.1', '::1'].includes(env.POSTGRES_HOST);
  let ca;
  if (env.POSTGRES_SSL_CA_PEM) {
    ca = env.POSTGRES_SSL_CA_PEM.replace(/\\n/g, '\n');
    if (!ca.includes('-----BEGIN CERTIFICATE-----')) throw safeError('POSTGRES_SSL_CA_PEM must contain a trusted PEM certificate');
  } else if (env.POSTGRES_SSL_CA) {
    try { ca = fs.readFileSync(env.POSTGRES_SSL_CA); }
    catch { throw safeError('POSTGRES_SSL_CA must point to a readable trusted certificate file'); }
  }
  return {
    host: env.POSTGRES_HOST, port, database: env.POSTGRES_DATABASE,
    user: env.POSTGRES_USER, password: env.POSTGRES_PASSWORD,
    // Explicit fields prevent URL sslmode parameters from replacing TLS checks.
    ssl: local && !ca ? false : { rejectUnauthorized: true, ...(ca ? { ca } : {}) },
    application_name: 'heatsafe', max: env.VERCEL === '1' ? 1 : 4, connectionTimeoutMillis: 5000,
    allowExitOnIdle: env.VERCEL === '1',
    idleTimeoutMillis: 5000, query_timeout: 15000,
    // Transaction poolers must not receive session-level startup parameters.
    // Operational transactions set their own LOCAL timeouts after BEGIN.
    ...(env.VERCEL === '1' || port === 6543 ? {} : { statement_timeout: 10000, idle_in_transaction_session_timeout: 15000 }),
  };
}

function schemaPlan(version = 1) {
  if (![1, 2].includes(version)) throw safeError('Unsupported schema version');
  const filename = version === 1 ? '001-history.sql' : '002-operations.sql';
  const sql = fs.readFileSync(path.join(__dirname, '../database/postgres', filename), 'utf8').replace(/\r\n/g, '\n');
  // Controlled migration: no routines or semicolons inside quoted values.
  const statements = sql.replace(/^\s*--.*$/gm, '').split(';').map(s => s.trim()).filter(Boolean);
  return { version, checksum: crypto.createHash('sha256').update(sql).digest('hex'), statements };
}

async function verifySchemaVersions(db, requireOperations = false) {
  const { rows } = await db.query('SELECT version, checksum FROM heatsafe.schema_version ORDER BY version');
  if (rows.length < (requireOperations ? 2 : 1) || rows.length > 2 || rows.some((row, i) =>
    Number(row.version) !== i + 1 || row.checksum !== schemaPlan(i + 1).checksum)) {
    throw safeError('PostgreSQL archive schema differs from the verified migration');
  }
  return rows.length;
}

async function upgradeOperations(db) {
  await db.query('BEGIN');
  try {
    const { rows: [lock] } = await db.query('SELECT pg_try_advisory_xact_lock(721004, 1) AS acquired');
    if (!lock?.acquired) throw safeError('Another HEATSAFE database operation is running');
    if (await verifySchemaVersions(db) !== 1) throw safeError('Operational schema is already initialized; nothing was overwritten');
    const plan = schemaPlan(2);
    for (const statement of plan.statements) await db.query(statement);
    const { rows: roles } = await db.query("SELECT rolname FROM pg_catalog.pg_roles WHERE rolname IN ('anon', 'authenticated')");
    for (const role of ['anon', 'authenticated']) {
      if (roles.some(row => row.rolname === role)) await db.query(`REVOKE ALL ON heatsafe.app_documents, heatsafe.operation_events FROM ${role}`);
    }
    await db.query('INSERT INTO heatsafe.schema_version (version, checksum) VALUES ($1, $2)', [plan.version, plan.checksum]);
    await db.query('COMMIT');
    return { schemaVersion: 2, runtimeSwitched: false, existingDataImported: false };
  } catch (error) { try { await db.query('ROLLBACK'); } catch {} throw error; }
}

async function inspectDatabase(db) {
  const { rows: [server] } = await db.query("SELECT current_setting('server_version_num')::integer AS version");
  if (!Number.isInteger(server?.version) || server.version < 140000) throw safeError('PostgreSQL 14 or newer is required');
  const { rows } = await db.query('SELECT nspname FROM pg_catalog.pg_namespace WHERE nspname = $1', ['heatsafe']);
  return { supportedEngine: true, schemaExists: rows.length > 0 };
}

// Supabase databases already contain auth/storage/public. Only create our own
// private schema, refusing even an empty existing heatsafe schema. DDL is atomic.
async function initializeEmptySchema(db) {
  await db.query('BEGIN');
  try {
    const { rows: [lock] } = await db.query('SELECT pg_try_advisory_xact_lock(721004, 1) AS acquired');
    if (!lock?.acquired) throw safeError('Another HEATSAFE schema setup is running');
    const current = await inspectDatabase(db);
    if (current.schemaExists) throw safeError('The heatsafe schema already exists; existing data was left untouched');
    const plan = schemaPlan();
    for (const statement of plan.statements) await db.query(statement);
    // Supabase may supply default grants. Revoke browser-facing role access,
    // without assuming those roles exist on ordinary PostgreSQL installations.
    const { rows: roles } = await db.query("SELECT rolname FROM pg_catalog.pg_roles WHERE rolname IN ('anon', 'authenticated')");
    for (const role of ['anon', 'authenticated']) {
      if (!roles.some(row => row.rolname === role)) continue;
      await db.query(`REVOKE ALL ON SCHEMA heatsafe FROM ${role}`);
      await db.query(`REVOKE ALL ON ALL TABLES IN SCHEMA heatsafe FROM ${role}`);
      await db.query(`REVOKE ALL ON ALL SEQUENCES IN SCHEMA heatsafe FROM ${role}`);
    }
    await db.query('INSERT INTO heatsafe.schema_version (version, checksum) VALUES ($1, $2)', [plan.version, plan.checksum]);
    await db.query('COMMIT');
    return { schemaVersion: plan.version, runtimeSwitched: false, existingDataImported: false };
  } catch (error) {
    try { await db.query('ROLLBACK'); } catch { /* Caller closes this connection. */ }
    throw error;
  }
}

module.exports = { connectionOptions, schemaPlan, inspectDatabase, initializeEmptySchema, upgradeOperations, verifySchemaVersions, safeError };
