const { connectionOptions, verifySchemaVersions, inspectDatabase, safeError } = require('./postgresSetup');
const { transactionClient } = require('./appStorage');
const { classifyHeatIndex } = require('../shared/heatRisk.cjs');

const unavailable = () => Object.assign(new Error('Historical storage is unavailable. Check the configured PostgreSQL archive.'), { statusCode: 503 });
const iso = value => value == null ? null : new Date(value).toISOString();

class PostgresArchive {
  constructor(pool) { this.pool = pool; }

  async initialize() {
    try {
      if (!(await inspectDatabase(this.pool)).schemaExists) throw safeError('Initialize the PostgreSQL archive before enabling it');
      await verifySchemaVersions(this.pool);
      await this.pool.query('SELECT id, node_id, received_at, measured_at, temperature_c, humidity_pct, heat_index_c, risk_category, battery_pct, signal_pct, solar_charging, provenance FROM heatsafe.sensor_readings LIMIT 0');
      await this.pool.query('SELECT id, node_id, source_reading_id, issued_at, target_at, horizon_minutes, heat_index_c, risk_category, model_version, method, training_provenance, validation_status FROM heatsafe.predicted_heat_index LIMIT 0');
      await this.pool.query('SELECT id, name, latitude, longitude, coordinate_system, last_received_at, sampling_interval_seconds FROM heatsafe.sensor_nodes LIMIT 0');
    } catch (error) { throw error.safeToDisplay ? error : unavailable(); }
  }

  async health() {
    try { await this.pool.query('SELECT 1 FROM heatsafe.schema_version LIMIT 1'); return true; } catch { return false; }
  }

  async append({ node: n, prediction: p, sampledAt }) {
    let db;
    let failed = false;
    const shared = transactionClient();
    try {
      db = shared || await this.pool.connect();
      if (!shared) await db.query('BEGIN');
      await db.query(`INSERT INTO heatsafe.sensor_nodes (id, name, latitude, longitude, coordinate_system, last_received_at, sampling_interval_seconds)
        VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (id) DO UPDATE SET
        name=EXCLUDED.name, latitude=EXCLUDED.latitude, longitude=EXCLUDED.longitude, coordinate_system=EXCLUDED.coordinate_system,
        last_received_at=EXCLUDED.last_received_at, sampling_interval_seconds=EXCLUDED.sampling_interval_seconds`,
      [n.id, n.name, n.lat, n.lng, n.coordinateSystem, sampledAt, n.appliedSamplingIntervalSeconds]);
      const { rows: [insert] } = await db.query(`INSERT INTO heatsafe.sensor_readings
        (node_id, received_at, measured_at, temperature_c, humidity_pct, heat_index_c, risk_category, battery_pct, signal_pct, solar_charging, provenance)
        VALUES ($1, $2, NULL, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id::text AS id`,
      [n.id, sampledAt, n.temp, n.hum, n.hi, classifyHeatIndex(n.hi), n.batt, n.signal, n.solar,
        'Authenticated HEATSAFE telemetry; server receipt time; calculated HI; not a PAGASA bulletin']);
      if (p.available === true) {
        await db.query(`INSERT INTO heatsafe.predicted_heat_index
          (node_id, source_reading_id, issued_at, target_at, horizon_minutes, heat_index_c, risk_category, model_version, method, validation_status)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'unvalidated')`,
        [n.id, insert.id, p.generatedAt, p.validAt, p.horizonMinutes, p.heatIndex, classifyHeatIndex(p.heatIndex), p.modelVersion, p.method]);
      }
      if (!shared) await db.query('COMMIT');
      return { readingId: String(insert.id) };
    } catch {
      failed = true;
      if (db && !shared) { try { await db.query('ROLLBACK'); } catch { /* Discard below. */ } }
      throw unavailable();
    } finally { if (!shared) db?.release(failed); }
  }

  async history(query) {
    const forecast = query.kind === 'forecasts';
    const table = forecast ? 'predicted_heat_index' : 'sensor_readings';
    const time = forecast ? 'issued_at' : 'received_at';
    const values = [];
    const bind = value => { values.push(value); return `$${values.length}`; };
    const conditions = [`${time} >= ${bind(query.from)}`, `${time} < ${bind(query.to)}`];
    if (query.nodeId) conditions.push(`node_id = ${bind(query.nodeId)}`);
    try {
      let ceiling = query.cursor?.ceiling;
      if (ceiling === undefined) {
        const { rows: [row] } = await this.pool.query(`SELECT COALESCE(MAX(id), 0)::text AS ceiling FROM heatsafe.${table} WHERE ${conditions.join(' AND ')}`, values);
        ceiling = String(row.ceiling);
      }
      // Compare large database identifiers as numeric values
      // so a valid but oversized cursor never causes a PostgreSQL bigint overflow.
      conditions.push(`id::numeric <= ${bind(ceiling)}::numeric`);
      if (query.cursor) {
        const at = bind(query.cursor.at);
        conditions.push(`(${time} > ${at} OR (${time} = ${at} AND id::numeric > ${bind(query.cursor.id)}::numeric))`);
      }
      const columns = forecast
        ? 'id::text, node_id, issued_at, target_at, horizon_minutes, heat_index_c, risk_category, model_version, method, validation_status, source_reading_id::text'
        : 'id::text, node_id, received_at, measured_at, temperature_c, humidity_pct, heat_index_c, risk_category, battery_pct, signal_pct, solar_charging, provenance';
      const limit = bind(query.limit + 1);
      const { rows: raw } = await this.pool.query(`SELECT ${columns} FROM heatsafe.${table} WHERE ${conditions.join(' AND ')} ORDER BY ${time}, id LIMIT ${limit}`, values);
      const optional = value => value == null ? null : Number(value);
      const rows = raw.slice(0, query.limit).map(row => {
        const common = { id: String(row.id), nodeId: row.node_id, heatIndex: Number(row.heat_index_c), riskCategory: row.risk_category };
        return forecast ? { ...common, issuedAt: iso(row.issued_at), targetAt: iso(row.target_at),
          horizonMinutes: Number(row.horizon_minutes), modelVersion: row.model_version, method: row.method,
          validationStatus: row.validation_status, sourceReadingId: String(row.source_reading_id) }
          : { ...common, receivedAt: iso(row.received_at), measuredAt: iso(row.measured_at),
            temperature: Number(row.temperature_c), humidity: Number(row.humidity_pct), battery: optional(row.battery_pct),
            signal: optional(row.signal_pct), solarCharging: row.solar_charging, provenance: row.provenance };
      });
      const last = rows.at(-1);
      const nextCursor = raw.length > query.limit && last ? Buffer.from(JSON.stringify({
        at: forecast ? last.issuedAt : last.receivedAt, id: last.id, ceiling, scope: query.scope,
      })).toString('base64url') : null;
      return { storage: 'postgres', kind: query.kind, from: query.from, to: query.to, nodeId: query.nodeId,
        rows, nextCursor, generatedAt: new Date().toISOString(), timeBasis: forecast ? 'forecast issue time' : 'server receipt time' };
    } catch { throw unavailable(); }
  }

  async close() { await this.pool.end(); }
}

function createPostgresArchive(env = process.env) {
  const options = connectionOptions(env);
  const pool = new (require('pg').Pool)(options);
  if (env.VERCEL === '1') require('@vercel/functions').attachDatabasePool(pool);
  // Idle socket errors must not become uncaught exceptions or expose credentials.
  pool.on('error', () => console.error('PostgreSQL archive connection interrupted; readiness will recheck connectivity.'));
  return new PostgresArchive(pool);
}

function archiveMode(env = process.env) {
  const mode = env.HISTORY_STORAGE || 'disabled';
  if (!['disabled', 'postgres'].includes(mode)) throw new Error('HISTORY_STORAGE must be disabled or postgres');
  return mode;
}

function createHistoryArchive(env = process.env) {
  return archiveMode(env) === 'postgres' ? createPostgresArchive(env) : null;
}

module.exports = { PostgresArchive, archiveMode, createHistoryArchive, createPostgresArchive };
