const { connectionOptions, schemaPlan, supportedVersion } = require('./mysqlSetup');
const { sqlTimestamp, isoTimestamp } = require('./historyQuery');
const { classifyHeatIndex } = require('../shared/heatRisk.mjs');

const archiveUnavailable = () => Object.assign(new Error('Historical storage is unavailable. Check the configured MySQL archive.'), { statusCode: 503 });
const execute = (db, sql, values = []) => db.execute({ sql, timeout: 10000 }, values);
const control = (db, sql) => db.query({ sql, timeout: 10000 });

function archiveMode(env = process.env) {
  const mode = env.HISTORY_STORAGE || 'disabled';
  if (!['disabled', 'mysql', 'postgres'].includes(mode)) throw new Error('HISTORY_STORAGE must be disabled, mysql or postgres');
  return mode;
}

// This is the durable observation/forecast store, not a replacement yet for
// JSON-backed authentication, settings, incidents, or the email outbox.
class MysqlArchive {
  constructor(pool) { this.pool = pool; }

  async initialize() {
    const [[server]] = await execute(this.pool, 'SELECT VERSION() AS version');
    if (!supportedVersion(server.version)) throw new Error('Archive requires MySQL 8.0.16+; MariaDB is not validated');
    const [versions] = await execute(this.pool, 'SELECT version, checksum FROM heatsafe_schema_version ORDER BY version');
    const expected = schemaPlan();
    if (versions.length !== 1 || Number(versions[0].version) !== expected.version || versions[0].checksum !== expected.checksum) {
      throw new Error('Archive schema is missing or differs from the verified migration');
    }
    // Detect missing tables/columns before accepting any device requests.
    await execute(this.pool, 'SELECT id, node_id, received_at, measured_at, temperature_c, humidity_pct, heat_index_c, risk_category, battery_pct, signal_pct, solar_charging, provenance FROM sensor_readings LIMIT 0');
    await execute(this.pool, 'SELECT id, node_id, source_reading_id, issued_at, target_at, horizon_minutes, heat_index_c, risk_category, model_version, method, training_provenance, validation_status FROM predicted_heat_index LIMIT 0');
    await execute(this.pool, 'SELECT id, name, latitude, longitude, coordinate_system, last_received_at, sampling_interval_seconds FROM sensor_nodes LIMIT 0');
  }

  async health() {
    try { await execute(this.pool, 'SELECT 1'); return true; } catch { return false; }
  }

  async append(normalized) {
    let db;
    let transaction = false;
    try {
      db = await this.pool.getConnection();
      await control(db, 'START TRANSACTION');
      transaction = true;
      const { node: n, prediction: p, sampledAt } = normalized;
      const received = sqlTimestamp(sampledAt);
      const fields = [n.name, n.lat, n.lng, n.coordinateSystem, received, n.appliedSamplingIntervalSeconds];
      await execute(db, `INSERT INTO sensor_nodes (id, name, latitude, longitude, coordinate_system, last_received_at, sampling_interval_seconds)
        VALUES (?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE name=?, latitude=?, longitude=?, coordinate_system=?, last_received_at=?, sampling_interval_seconds=?`,
      [n.id, ...fields, ...fields]);
      const [insert] = await execute(db, `INSERT INTO sensor_readings (node_id, received_at, measured_at, temperature_c, humidity_pct, heat_index_c, risk_category, battery_pct, signal_pct, solar_charging, provenance)
        VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [n.id, received, n.temp, n.hum, n.hi, classifyHeatIndex(n.hi), n.batt, n.signal, n.solar,
        'Authenticated HEATSAFE telemetry; server receipt time; calculated HI; not a PAGASA bulletin']);
      if (p.available === true) {
        await execute(db, `INSERT INTO predicted_heat_index (node_id, source_reading_id, issued_at, target_at, horizon_minutes, heat_index_c, risk_category, model_version, method, validation_status)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'unvalidated')`,
        [n.id, String(insert.insertId), sqlTimestamp(p.generatedAt), sqlTimestamp(p.validAt), p.horizonMinutes,
          p.heatIndex, classifyHeatIndex(p.heatIndex), p.modelVersion, p.method]);
      }
      await control(db, 'COMMIT');
      transaction = false;
      return { readingId: String(insert.insertId) };
    } catch {
      if (db && transaction) {
        try { await control(db, 'ROLLBACK'); } catch { db.destroy(); db = null; }
      }
      // Never leak SQL, credentials or telemetry through a driver exception.
      throw archiveUnavailable();
    } finally { db?.release(); }
  }

  async history(query) {
    // Identifiers come only from this fixed mapping, never request strings.
    const forecast = query.kind === 'forecasts';
    const table = forecast ? 'predicted_heat_index' : 'sensor_readings';
    const time = forecast ? 'issued_at' : 'received_at';
    const conditions = [`${time} >= ?`, `${time} < ?`];
    const values = [sqlTimestamp(query.from), sqlTimestamp(query.to)];
    if (query.nodeId) { conditions.push('node_id = ?'); values.push(query.nodeId); }
    try {
      let ceiling = query.cursor?.ceiling;
      if (ceiling === undefined) {
        const [[row]] = await execute(this.pool, `SELECT COALESCE(MAX(id), 0) AS ceiling FROM ${table} WHERE ${conditions.join(' AND ')}`, values);
        ceiling = String(row.ceiling);
      }
      conditions.push('id <= ?'); values.push(ceiling);
      if (query.cursor) {
        conditions.push(`(${time} > ? OR (${time} = ? AND id > ?))`);
        values.push(sqlTimestamp(query.cursor.at), sqlTimestamp(query.cursor.at), query.cursor.id);
      }
      const columns = forecast
        ? 'id, node_id, issued_at, target_at, horizon_minutes, heat_index_c, risk_category, model_version, method, validation_status, source_reading_id'
        : 'id, node_id, received_at, measured_at, temperature_c, humidity_pct, heat_index_c, risk_category, battery_pct, signal_pct, solar_charging, provenance';
      // Limit is a bounded integer from parseHistoryQuery, not interpolated input.
      const [raw] = await execute(this.pool, `SELECT ${columns} FROM ${table} WHERE ${conditions.join(' AND ')} ORDER BY ${time}, id LIMIT ?`, [...values, query.limit + 1]);
      const rows = raw.slice(0, query.limit).map(row => {
        const common = { id: String(row.id), nodeId: row.node_id, heatIndex: Number(row.heat_index_c), riskCategory: row.risk_category };
        const optional = value => value == null ? null : Number(value);
        return forecast ? { ...common, issuedAt: isoTimestamp(row.issued_at), targetAt: isoTimestamp(row.target_at),
          horizonMinutes: Number(row.horizon_minutes), modelVersion: row.model_version, method: row.method,
          validationStatus: row.validation_status, sourceReadingId: row.source_reading_id == null ? null : String(row.source_reading_id) }
          : { ...common, receivedAt: isoTimestamp(row.received_at), measuredAt: isoTimestamp(row.measured_at),
            temperature: Number(row.temperature_c), humidity: Number(row.humidity_pct), battery: optional(row.battery_pct),
            signal: optional(row.signal_pct), solarCharging: row.solar_charging == null ? null : Boolean(Number(row.solar_charging)), provenance: row.provenance };
      });
      const last = rows.at(-1);
      const nextCursor = raw.length > query.limit && last ? Buffer.from(JSON.stringify({
        at: forecast ? last.issuedAt : last.receivedAt, id: last.id, ceiling, scope: query.scope,
      })).toString('base64url') : null;
      return { storage: 'mysql', kind: query.kind, from: query.from, to: query.to, nodeId: query.nodeId,
        rows, nextCursor, generatedAt: new Date().toISOString(), timeBasis: forecast ? 'forecast issue time' : 'server receipt time' };
    } catch { throw archiveUnavailable(); }
  }

  async close() { await this.pool.end(); }
}

function createHistoryArchive(env = process.env) {
  const mode = archiveMode(env);
  if (mode === 'disabled') return null;
  if (mode === 'postgres') return require('./postgresArchive').createPostgresArchive(env);
  const mysql = require('mysql2/promise');
  return new MysqlArchive(mysql.createPool({ ...connectionOptions(env), connectionLimit: 4, waitForConnections: false }));
}

module.exports = { MysqlArchive, archiveMode, createHistoryArchive, archiveUnavailable };
