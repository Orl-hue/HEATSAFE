const test = require('node:test');
const assert = require('node:assert/strict');

test('settings requests preserve validation errors, require save confirmation, and distinguish expired sessions from incorrect passwords', async () => {
  const api = await import('../src/lib/api.js');
  const original = global.fetch;
  const reply = (status, body) => { global.fetch = async () => new Response(JSON.stringify(body), { status }); };
  try {
    reply(400, { error: 'Extreme threshold must exceed danger threshold' });
    await assert.rejects(api.pushState({ settings: {} }), /Extreme threshold must exceed/);
    reply(401, { error: 'Not authenticated' });
    await assert.rejects(api.fetchSettings(), api.AuthError);
    await assert.rejects(api.changePassword('old', 'new'), api.AuthError);
    reply(401, { error: 'Current password is incorrect' });
    await assert.rejects(api.changePassword('old', 'new'), error => !(error instanceof api.AuthError) && /Current password/.test(error.message));
    reply(200, {});
    await assert.rejects(api.saveSettings({ recipients: { extra: [] } }), /Unable to confirm/);
    await assert.rejects(api.changePassword('old', 'new'), /Unable to confirm/);
    reply(503, { reason: 'Email service unavailable' });
    await assert.rejects(api.sendTestEmail(), /Email service unavailable/);
    reply(200, { ok: false, reason: 'No recipients configured' });
    assert.equal((await api.sendTestEmail()).reason, 'No recipients configured');
    global.fetch = async (_url, options) => {
      assert.equal(options.credentials, 'include');
      assert.ok(options.signal instanceof AbortSignal);
      return new Response(JSON.stringify({ ok: true, config: { recipients: { extra: [] } } }));
    };
    assert.equal((await api.saveSettings({ recipients: { extra: [] } })).ok, true);
  } finally { global.fetch = original; }
});
