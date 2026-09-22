const fs = require('node:fs');
const path = require('node:path');
const { verifyJournal } = require('./operations');
const { verifySchemaVersions, safeError } = require('./postgresSetup');
const { MAX_DOCUMENT_BYTES, MAX_JOURNAL_BYTES } = require('./postgresStore');

function validateSnapshot(documents, journal) {
  const object = value => value && typeof value === 'object' && !Array.isArray(value);
  if (!object(documents.state) || !Array.isArray(documents.state.nodes) || !object(documents.state.settings) ||
      !object(documents.config) || !object(documents.config.notifications) || !object(documents.config.recipients)) {
    throw safeError('Source state/config structure is invalid; no import was performed');
  }
  const users = documents.users?.users;
  if (!Array.isArray(users) || !users.length || new Set(users.map(u => u.username)).size !== users.length || users.some(u =>
    !object(u) || typeof u.username !== 'string' || !u.username ||
    !['administrator', 'operator', 'viewer'].includes(u.role) || !/^[a-f0-9]{32}$/i.test(u.salt) || !/^[a-f0-9]{128}$/i.test(u.hash) ||
    (u.active !== undefined && typeof u.active !== 'boolean') ||
    (u.sessionVersion !== undefined && (!Number.isSafeInteger(u.sessionVersion) || u.sessionVersion < 1))) ||
    !users.some(u => u.role === 'administrator' && u.active !== false)) {
    throw safeError('Source users must contain valid hashed credentials and an active administrator');
  }
  const limits = documents['auth-limits'];
  if (!Array.isArray(limits) || limits.length > 5000 || limits.some(e => !e || !/^[a-f0-9]{64}$/.test(e.key) ||
    !Number.isSafeInteger(e.count) || e.count < 1 || !Number.isFinite(e.resetAt))) throw safeError('Source authentication limits are invalid');
  if (Buffer.byteLength(JSON.stringify(documents)) > MAX_DOCUMENT_BYTES || Buffer.byteLength(journal) > MAX_JOURNAL_BYTES) {
    throw safeError('Source exceeds bounded operational snapshot limits; review retention before import');
  }
  try { verifyJournal(journal); } catch { throw safeError('Source journal integrity check failed; no import was performed'); }
  return { documents, records: journal.split('\n').filter(Boolean) };
}

function readSource(directory) {
  if (!directory || !path.isAbsolute(directory)) throw safeError('Supply an explicit absolute source directory');
  const files = ['state.json', 'config.json', 'users.json', 'auth-limits.json', 'operations.jsonl'];
  const fingerprints = new Map();
  const text = {};
  for (const name of files) {
    const file = path.join(directory, name);
    let stat;
    try { stat = fs.lstatSync(file, { bigint: true }); }
    catch (error) {
      if (error.code === 'ENOENT' && ['auth-limits.json', 'operations.jsonl'].includes(name)) {
        fingerprints.set(file, null); text[name] = name.endsWith('.jsonl') ? '' : '[]'; continue;
      }
      throw safeError('Required source files are missing or unreadable');
    }
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > BigInt(MAX_JOURNAL_BYTES)) throw safeError('Source must contain bounded regular files, not links');
    fingerprints.set(file, `${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`);
    text[name] = fs.readFileSync(file, 'utf8');
  }
  for (const [file, stamp] of fingerprints) {
    let after = null;
    try { const s = fs.lstatSync(file, { bigint: true }); after = `${s.size}:${s.mtimeNs}:${s.ctimeNs}`; }
    catch (error) { if (error.code !== 'ENOENT') throw safeError('Cannot verify source snapshot'); }
    if (after !== stamp) throw safeError('Source changed during reading; stop the old server first');
  }
  let documents;
  try { documents = Object.fromEntries(files.filter(name => name.endsWith('.json')).map(name => [name.slice(0, -5), JSON.parse(text[name])])); }
  catch { throw safeError('Source JSON is invalid'); }
  return validateSnapshot(documents, text['operations.jsonl']);
}

async function importSnapshot(db, snapshot) {
  validateSnapshot(snapshot.documents, snapshot.records.length ? `${snapshot.records.join('\n')}\n` : '');
  await db.query('BEGIN');
  try {
    const { rows: [lock] } = await db.query('SELECT pg_try_advisory_xact_lock(721004, 1) AS acquired');
    if (!lock.acquired) throw safeError('Another HEATSAFE database operation is running');
    await verifySchemaVersions(db, true);
    const { rows: [counts] } = await db.query('SELECT (SELECT COUNT(*) FROM heatsafe.app_documents)::text AS documents, (SELECT COUNT(*) FROM heatsafe.operation_events)::text AS events');
    if (counts.documents !== '0' || counts.events !== '0') throw safeError('Operational target is not empty; nothing was overwritten');
    for (const [key, value] of Object.entries(snapshot.documents)) {
      await db.query('INSERT INTO heatsafe.app_documents (key, value) VALUES ($1, $2::jsonb)', [key, JSON.stringify(value)]);
    }
    for (const record of snapshot.records) await db.query('INSERT INTO heatsafe.operation_events (sequence, record) VALUES ($1, $2)', [String(JSON.parse(record).sequence), record]);
    await db.query('COMMIT');
    return { imported: true, documents: 4, journalEvents: snapshot.records.length, sourceFilesModified: false, runtimeSwitched: false };
  } catch (error) { try { await db.query('ROLLBACK'); } catch {} throw error; }
}
module.exports = { validateSnapshot, readSource, importSnapshot };
