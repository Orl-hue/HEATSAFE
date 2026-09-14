const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');

test('container build includes the approved logo before compiling the frontend', () => {
  const dockerfile = fs.readFileSync(path.join(root, 'Dockerfile'), 'utf8');
  const logo = 'assets/branding/heatsafe-logo-concept-v2.png';
  assert.ok(fs.existsSync(path.join(root, logo)));
  const copyAt = dockerfile.indexOf(`COPY ${logo} ./assets/branding/heatsafe-logo-concept-v2.png`);
  assert.ok(copyAt >= 0 && copyAt < dockerfile.indexOf('RUN npm run build'));
});

test('container upload excludes local secrets, runtime records and temporary backups', () => {
  const ignored = fs.readFileSync(path.join(root, '.dockerignore'), 'utf8').split(/\r?\n/);
  for (const entry of ['.env', '.env.*', '.git', '.tmp-*/', 'data/state.json', 'data/config.json', 'data/users.json', 'data/operations.jsonl']) {
    assert.ok(ignored.includes(entry), `${entry} must not enter the uploaded build context`);
  }
});
