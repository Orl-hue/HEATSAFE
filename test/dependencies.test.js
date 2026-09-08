const test = require('node:test');
const assert = require('node:assert/strict');

test('scoped UUID overrides preserve the CommonJS v4 API used by Google HTTP clients', () => {
  const { createRequire } = require('node:module');
  for (const name of ['gaxios', 'teeny-request']) {
    const fromClient = createRequire(require.resolve(name));
    const uuid = fromClient('uuid');
    assert.equal(fromClient('uuid/package.json').version, '11.1.1');
    assert.equal(uuid.validate(uuid.v4()), true);
    assert.throws(() => uuid.v5('test', uuid.v5.DNS, Buffer.alloc(8)), RangeError);
    assert.ok(require(name));
  }
  assert.equal(typeof require('firebase-admin/database').getDatabase, 'function');
});

test('email dependency composes mail without network transport', async () => {
  const mailer = require('nodemailer');
  const transport = mailer.createTransport({ streamTransport: true, buffer: true });
  const result = await transport.sendMail({ from: 'test@example.invalid', to: 'ops@example.invalid',
    subject: 'HEATSAFE test only', text: 'Offline transport compatibility check', html: '<p>Test only</p>' });
  assert.match(result.message.toString(), /HEATSAFE test only/);
  assert.deepEqual(result.envelope.to, ['ops@example.invalid']);
});

test('spreadsheet dependency exports observed values and text without creating executable formulas', () => {
  const xlsx = require('xlsx');
  const book = xlsx.utils.book_new();
  xlsx.utils.book_append_sheet(book, xlsx.utils.json_to_sheet([{ Node: '=1+1', HeatIndex: 42.5, Status: 'offline' }]), 'Readings');
  const bytes = xlsx.write(book, { type: 'buffer', bookType: 'xlsx' });
  const sheet = xlsx.read(bytes, { type: 'buffer' }).Sheets.Readings;
  assert.equal(sheet.A2.t, 's');
  assert.equal(sheet.A2.f, undefined);
  assert.deepEqual(xlsx.utils.sheet_to_json(sheet), [{ Node: '=1+1', HeatIndex: 42.5, Status: 'offline' }]);
});
