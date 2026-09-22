const fs = require('node:fs');
const storage = require('./appStorage');
const path = require('node:path');
const crypto = require('node:crypto');
const { dataDirectory } = require('./runtimeConfig');
const { readJournal, verifyJournal } = require('./operations');
const FILES = ['state.json', 'config.json', 'users.json', 'operations.jsonl'];
const sha = text => crypto.createHash('sha256').update(text).digest('hex');

function backupKey(value = process.env.BACKUP_KEY) {
  if (typeof value !== 'string' || !/^[a-fA-F0-9]{64}$/.test(value)) throw new Error('BACKUP_KEY must be a separate random 32-byte key encoded as 64 hexadecimal characters');
  if ([process.env.SESSION_SECRET, process.env.SENSOR_API_KEY].includes(value)) throw new Error('Do not reuse session or sensor secrets as BACKUP_KEY');
  return Buffer.from(value, 'hex');
}

// No awaits: capture is coherent with the single Node process's synchronous writes.
function createBackup(state, config, key = backupKey()) {
  readJournal();
  const contents = {
    'state.json': JSON.stringify(state),
    'config.json': JSON.stringify(config),
    'users.json': storage.storageMode() === 'postgres' ? JSON.stringify(storage.readDocument('users')) : fs.readFileSync(path.join(dataDirectory(), 'users.json'), 'utf8'),
    'operations.jsonl': storage.storageMode() === 'postgres' ? readJournal().map(event => JSON.stringify(event) + '\n').join('') : fs.existsSync(path.join(dataDirectory(), 'operations.jsonl'))
      ? fs.readFileSync(path.join(dataDirectory(), 'operations.jsonl'), 'utf8') : '',
  };
  const snapshot = { version: 1, createdAt: new Date().toISOString(), files: FILES.map(name => ({ name, content: contents[name], sha256: sha(contents[name]) })) };
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from('HEATSAFE-backup-v1'));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(snapshot), 'utf8'), cipher.final()]);
  return { version: 1, algorithm: 'aes-256-gcm', iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ciphertext: ciphertext.toString('base64') };
}

function openBackup(envelope, key = backupKey()) {
  if (envelope.version !== 1 || envelope.algorithm !== 'aes-256-gcm') throw new Error('Unsupported backup format');
  const iv = Buffer.from(envelope.iv, 'base64');
  const tag = Buffer.from(envelope.tag, 'base64');
  if (iv.length !== 12 || tag.length !== 16) throw new Error('Invalid backup authentication parameters');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(Buffer.from('HEATSAFE-backup-v1'));
  decipher.setAuthTag(tag);
  const snapshot = JSON.parse(Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext, 'base64')), decipher.final()]).toString('utf8'));
  if (snapshot.version !== 1 || !Array.isArray(snapshot.files) || snapshot.files.length !== FILES.length ||
      new Set(snapshot.files.map(file => file.name)).size !== FILES.length) throw new Error('Invalid backup manifest');
  for (const file of snapshot.files) {
    if (!FILES.includes(file.name) || typeof file.content !== 'string' || sha(file.content) !== file.sha256) throw new Error('Invalid backup file or checksum');
    if (file.name === 'operations.jsonl') verifyJournal(file.content);
    if (file.name.endsWith('.json')) {
      const parsed = JSON.parse(file.content);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid backup JSON');
      if (file.name === 'users.json' && !Array.isArray(parsed.users)) throw new Error('Invalid backup users');
    }
  }
  return snapshot;
}

function restoreBackup(envelope, target, key = backupKey()) {
  const snapshot = openBackup(envelope, key);
  if (!target || !path.isAbsolute(target)) throw new Error('Restore requires an absolute, NEW directory path');
  const destination = path.resolve(target);
  if (fs.existsSync(destination)) throw new Error('Restore target must not exist; live data is never overwritten');
  // mkdir without recursive prevents accidental creation of broad/unreviewed path trees.
  fs.mkdirSync(destination, { mode: 0o700 });
  for (const file of snapshot.files) fs.writeFileSync(path.join(destination, file.name), file.content, { flag: 'wx', mode: 0o600 });
  readJournal(path.join(destination, 'operations.jsonl'));
  return { createdAt: snapshot.createdAt, directory: destination, files: FILES.length };
}

function writeScheduledBackup(state, config) {
  const folder = path.resolve(process.env.BACKUP_DIR);
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const file = path.join(folder, `heatsafe-${Date.now()}-${crypto.randomUUID()}.backup.json`);
  const payload = JSON.stringify(createBackup(state, config));
  fs.writeFileSync(`${file}.tmp`, payload, { flag: 'wx', mode: 0o600, flush: true });
  fs.renameSync(`${file}.tmp`, file);
  return file;
}
module.exports = { backupKey, createBackup, openBackup, restoreBackup, writeScheduledBackup };
