const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const childProcess = require('node:child_process');

test('complete database backup protects credentials, output files and failed exports without connecting', async () => {
  const originalSpawn = childProcess.spawn;
  const filename = require.resolve('../scripts/postgres-backup.cjs');
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'heatsafe-backup-test-'));
  const env = { POSTGRES_HOST: 'database.example.test', POSTGRES_DATABASE: 'fixture', POSTGRES_USER: 'fixture-user', POSTGRES_PASSWORD: 'fixture-password' };
  let mode = 'success', calls = 0, captured;
  childProcess.spawn = (command, args, options) => {
    calls++; captured = { command, args, options };
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.kill = () => {};
    setImmediate(() => { child.stdout.end('fixture-dump'); child.emit('exit', mode === 'success' ? 0 : 1); });
    return child;
  };
  delete require.cache[filename];
  const { backup, plan } = require(filename);
  try {
    assert.ok(plan().includes.includes('sensor readings'));
    assert.equal(calls, 0, 'Planning neither connects nor spawns a database client');
    const output = path.join(folder, 'complete.dump');
    assert.equal((await backup(output, env)).historicalArchiveIncluded, true);
    assert.equal(fs.readFileSync(output, 'utf8'), 'fixture-dump');
    assert.equal(captured.command, 'pg_dump');
    assert.ok(captured.args.includes('--schema=heatsafe'));
    assert.ok(!captured.args.join(' ').includes(env.POSTGRES_PASSWORD));
    assert.equal(captured.options.env.PGSSLMODE, 'verify-full');
    assert.equal(captured.options.env.PGPASSWORD, env.POSTGRES_PASSWORD);
    assert.equal(captured.options.shell, false);
    assert.equal(captured.options.windowsHide, true);
    await assert.rejects(backup(output, env), { code: 'EEXIST' });
    assert.equal(calls, 1);
    await assert.rejects(backup(path.join(folder, 'pooler.dump'), { ...env, POSTGRES_PORT: '6543' }), /transaction pooler/);
    assert.equal(calls, 1);
    mode = 'fail';
    const failed = path.join(folder, 'failed.dump');
    await assert.rejects(backup(failed, env), /Database export failed/);
    assert.equal(fs.existsSync(failed), false, 'An incomplete dump is not left as a valid backup');
  } finally {
    childProcess.spawn = originalSpawn;
    delete require.cache[filename];
    // Remove only the explicitly created test file and empty test directory.
    const output = path.join(folder, 'complete.dump');
    if (fs.existsSync(output)) fs.unlinkSync(output);
    fs.rmdirSync(folder);
  }
});
