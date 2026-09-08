require('dotenv').config();
const fs = require('node:fs');
const { openBackup, restoreBackup } = require('../lib/backup');
try {
  const [command, source, target] = process.argv.slice(2);
  if (!['verify', 'restore'].includes(command) || !source || (command === 'restore' && !target)) {
    throw new Error('Usage: node scripts/backup.js verify <backup> | restore <backup> <absolute-new-directory>');
  }
  const envelope = JSON.parse(fs.readFileSync(source, 'utf8'));
  const result = command === 'restore' ? restoreBackup(envelope, target) : openBackup(envelope);
  console.log(JSON.stringify({ ok: true, createdAt: result.createdAt, directory: result.directory, files: command === 'restore' ? result.files : result.files.length }));
} catch (error) {
  console.error(`Backup operation failed: ${error.message}`);
  process.exitCode = 1;
}
