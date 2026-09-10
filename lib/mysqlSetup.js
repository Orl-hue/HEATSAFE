const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function connectionOptions(env = process.env) {
  for (const key of ['MYSQL_HOST', 'MYSQL_DATABASE', 'MYSQL_USER', 'MYSQL_PASSWORD']) {
    if (!env[key]?.trim()) throw new Error(`${key} is required; configure a dedicated database account`);
  }
  const port = Number(env.MYSQL_PORT || 3306);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('MYSQL_PORT must be 1 to 65535');
  const local = ['localhost', '127.0.0.1', '::1'].includes(env.MYSQL_HOST);
  if (!local && !env.MYSQL_SSL_CA) throw new Error('Remote MySQL requires MYSQL_SSL_CA with a trusted CA certificate');
  return {
    host: env.MYSQL_HOST, port, database: env.MYSQL_DATABASE,
    user: env.MYSQL_USER, password: env.MYSQL_PASSWORD,
    timezone: 'Z', dateStrings: true, supportBigNumbers: true, bigNumberStrings: true,
    multipleStatements: false, connectTimeout: 5000, charset: 'utf8mb4',
    ...(env.MYSQL_SSL_CA ? { ssl: { ca: fs.readFileSync(env.MYSQL_SSL_CA), rejectUnauthorized: true } } : {}),
  };
}

function supportedVersion(version) {
  if (/mariadb/i.test(version)) return false;
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (!match) return false;
  const [, major, minor, patch] = match.map(Number);
  return major > 8 || (major === 8 && (minor > 0 || patch >= 16));
}

function schemaPlan() {
  const sql = fs.readFileSync(path.join(__dirname, '../database/mysql/001-thesis.sql'), 'utf8').replace(/\r\n/g, '\n');
  // This controlled migration contains no routines or semicolons in strings.
  const statements = sql.replace(/^\s*--.*$/gm, '').split(';').map(s => s.trim()).filter(Boolean);
  return { version: 1, checksum: crypto.createHash('sha256').update(sql).digest('hex'), statements };
}

async function inspectDatabase(connection) {
  const [[server]] = await connection.query('SELECT VERSION() AS version, DATABASE() AS selectedDatabase');
  if (!supportedVersion(server.version)) throw new Error('This schema requires MySQL 8.0.16+; MariaDB compatibility is not validated');
  const [tables] = await connection.query('SHOW TABLES');
  return { server, tables: tables.map(row => Object.values(row)[0]) };
}

// Initial setup only, never a runtime migration or JSON data import. Refuses
// non-empty targets, including incomplete DDL: MySQL DDL cannot be rolled back.
async function initializeEmptyDatabase(connection, plan = schemaPlan()) {
  const [[lock]] = await connection.execute("SELECT GET_LOCK(CONCAT('heatsafe-schema:', DATABASE()), 0) AS acquired");
  if (Number(lock.acquired) !== 1) throw new Error('Another schema setup is running');
  try {
    const current = await inspectDatabase(connection);
    if (current.tables.length) throw new Error('Target database must be empty. Existing data or partial setup was left untouched');
    for (const statement of plan.statements) await connection.query(statement);
    // Record completion last, because preceding DDL commits independently.
    await connection.query('CREATE TABLE heatsafe_schema_version (version INT PRIMARY KEY, checksum CHAR(64) NOT NULL, applied_at DATETIME(3) NOT NULL) ENGINE=InnoDB');
    await connection.execute('INSERT INTO heatsafe_schema_version (version, checksum, applied_at) VALUES (?, ?, UTC_TIMESTAMP(3))', [plan.version, plan.checksum]);
    return { schemaVersion: plan.version, runtimeSwitched: false, existingDataImported: false };
  } finally {
    await connection.query("SELECT RELEASE_LOCK(CONCAT('heatsafe-schema:', DATABASE()))");
  }
}

module.exports = { connectionOptions, supportedVersion, schemaPlan, inspectDatabase, initializeEmptyDatabase };
