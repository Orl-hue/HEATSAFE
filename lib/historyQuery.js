const crypto = require('node:crypto');

function badQuery(message) {
  return Object.assign(new Error(message), { statusCode: 400 });
}

function utcTimestamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)) {
    throw badQuery('Use a complete UTC timestamp ending in Z');
  }
  const canonical = value.includes('.') ? value : value.replace('Z', '.000Z');
  if (Number(value.slice(0, 4)) < 1000) throw badQuery('Date is outside the supported SQL timestamp range');
  if (!Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== canonical) throw badQuery('Invalid calendar date');
  return canonical;
}

function validId(value) {
  return typeof value === 'string' && /^(0|[1-9]\d{0,19})$/.test(value) && BigInt(value) <= 18446744073709551615n;
}

function parseHistoryQuery(params) {
  const allowed = ['kind', 'nodeId', 'from', 'to', 'limit', 'cursor'];
  for (const key of params.keys()) {
    if (!allowed.includes(key) || params.getAll(key).length !== 1) throw badQuery('Unknown or duplicate history parameter');
  }
  const kind = params.get('kind') || 'readings';
  if (!['readings', 'forecasts'].includes(kind)) throw badQuery('History kind must be readings or forecasts');
  const nodeId = params.get('nodeId') || null;
  if (nodeId && !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(nodeId)) throw badQuery('Invalid node ID');
  const from = utcTimestamp(params.get('from'));
  const to = utcTimestamp(params.get('to'));
  const duration = Date.parse(to) - Date.parse(from);
  if (duration <= 0 || duration > 31 * 86400000) throw badQuery('Choose a positive range of at most 31 days');
  const rawLimit = params.get('limit') || '100';
  if (!/^[1-9]\d{0,2}$/.test(rawLimit) || Number(rawLimit) > 500) throw badQuery('History limit must be 1 to 500');
  const scope = crypto.createHash('sha256').update(JSON.stringify({ kind, nodeId, from, to })).digest('hex');
  let cursor = null;
  if (params.has('cursor')) {
    const raw = params.get('cursor');
    try {
      if (raw.length > 512 || !/^[a-zA-Z0-9_-]+$/.test(raw)) throw new Error();
      cursor = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
      if (!cursor || cursor.scope !== scope || !validId(cursor.id) || !validId(cursor.ceiling) ||
          BigInt(cursor.id) > BigInt(cursor.ceiling)) throw new Error();
      cursor.at = utcTimestamp(cursor.at);
      if (cursor.at < from || cursor.at >= to) throw new Error();
    } catch { throw badQuery('Invalid history cursor or changed filters'); }
  }
  return { kind, nodeId, from, to, limit: Number(rawLimit), scope, cursor };
}

function sqlTimestamp(iso) { return utcTimestamp(iso).replace('T', ' ').replace('Z', ''); }
function isoTimestamp(sql) { return sql == null ? null : new Date(String(sql).replace(' ', 'T') + 'Z').toISOString(); }

module.exports = { parseHistoryQuery, sqlTimestamp, isoTimestamp, utcTimestamp };
