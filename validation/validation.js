const { extractTelemetry } = require('../lib/telemetryInput');
const { validSampleSeconds } = require('../lib/deviceConfig');
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validateOperationalSettings(settings) {
  if (!isPlainObject(settings)) return { ok: false, error: "'settings' must be an object" };
  if (settings.samplingInterval !== undefined && !validSampleSeconds(settings.samplingInterval)) {
    return { ok: false, error: "'samplingInterval' must be an integer from 5 to 3600 seconds" };
  }
  const ranges = {
    dangerThreshold: [20, 70],
    extremeThreshold: [20, 80],
    predictionInterval: [1, 240],
    samplingInterval: [5, 3600],
  };
  for (const [key, [min, max]] of Object.entries(ranges)) {
    if (settings[key] === undefined) continue;
    const value = Number(settings[key]);
    if (!Number.isFinite(value) || value < min || value > max) {
      return { ok: false, error: `'settings.${key}' must be between ${min} and ${max}` };
    }
  }
  if (settings.dangerThreshold !== undefined && settings.extremeThreshold !== undefined &&
      Number(settings.extremeThreshold) <= Number(settings.dangerThreshold)) {
    return { ok: false, error: "'extremeThreshold' must be greater than 'dangerThreshold'" };
  }
  return { ok: true };
}

function validateStatePayload(payload) {
  if (!isPlainObject(payload)) return { ok: false, error: 'Payload must be a JSON object' };
  if (payload.nodes !== undefined && (!Array.isArray(payload.nodes) || payload.nodes.length > 100)) {
    return { ok: false, error: "'nodes' must be an array of at most 100 entries" };
  }
  if (payload.alerts !== undefined && (!Array.isArray(payload.alerts) || payload.alerts.length > 100)) {
    return { ok: false, error: "'alerts' must be an array of at most 100 entries" };
  }
  if (payload.live !== undefined && !isPlainObject(payload.live)) {
    return { ok: false, error: "'live' must be an object" };
  }
  if (payload.settings !== undefined) {
    const result = validateOperationalSettings(payload.settings);
    if (!result.ok) return result;
  }
  return { ok: true };
}

function validateSensorsPayload(payload) {
  if (!isPlainObject(payload)) return { ok: false, error: 'Payload must be a JSON object' };
  let fields;
  try { fields = extractTelemetry(payload); } catch (error) { return { ok: false, error: error.message }; }
  const value = longName => fields[longName];
  if (fields.samplingIntervalSeconds !== undefined && !validSampleSeconds(fields.samplingIntervalSeconds)) {
    return { ok: false, error: "'samplingIntervalSeconds' must be an integer from 5 to 3600" };
  }
  const nodeId = value('nodeId', 'id');
  if (typeof nodeId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(nodeId)) {
    return { ok: false, error: "Payload must include a valid node identifier (nodeId or id)" };
  }
  const name = value('name');
  if (name !== undefined && (typeof name !== 'string' || !name.trim() || name.length > 100)) {
    return { ok: false, error: "'name' must be a non-empty string of at most 100 characters" };
  }
  const numericFields = [
    ['temperature', 'temp', -50, 80, true],
    ['humidity', 'hum', 0, 100, true],
    ['pressure', 'pres', 300, 1200, false],
    ['battery', 'batt', 0, 100, false],
    ['signal', 'signal', 0, 100, false],
    ['lat', 'lat', -90, 90, false],
    ['lng', 'lng', -180, 180, false],
  ];
  for (const [longName, shortName, min, max, required] of numericFields) {
    const candidate = value(longName, shortName);
    if (candidate === undefined || candidate === null) {
      if (required) return { ok: false, error: `'${longName}' is required` };
      continue;
    }
    const number = candidate;
    if (typeof number !== 'number' || !Number.isFinite(number) || number < min || number > max) {
      return { ok: false, error: `'${longName}' must be a finite number between ${min} and ${max}` };
    }
  }
  const coordinateSystem = value('coordinateSystem');
  if (coordinateSystem !== undefined && coordinateSystem !== 'WGS84') {
    return { ok: false, error: "'coordinateSystem' must be WGS84 when provided" };
  }
  if (coordinateSystem === 'WGS84' && ['lat', 'lng'].some((key) => value(key) === undefined || value(key) === null || value(key) === '')) {
    return { ok: false, error: 'WGS84 locations require both latitude and longitude' };
  }
  const solar = value('solar');
  if (solar !== undefined && typeof solar !== 'boolean') {
    return { ok: false, error: "'solar' must be a boolean" };
  }
  const status = value('status');
  if (status !== undefined && !['online', 'offline', 'low-battery'].includes(status)) {
    return { ok: false, error: "'status' must be online, offline, or low-battery" };
  }
  return { ok: true };
}

function validateSettingsPayload(payload) {
  if (!isPlainObject(payload)) return { ok: false, error: 'Payload must be a JSON object' };
  if (Object.keys(payload).some(key => !['notifications', 'recipients'].includes(key))) {
    return { ok: false, error: 'Settings payload contains an unsupported field' };
  }
  if (payload.notifications !== undefined && !isPlainObject(payload.notifications)) {
    return { ok: false, error: "'notifications' must be an object" };
  }
  if (payload.notifications && Object.values(payload.notifications).some((value) => typeof value !== 'boolean')) {
    return { ok: false, error: 'Notification settings must be boolean values' };
  }
  if (payload.recipients !== undefined && !isPlainObject(payload.recipients)) {
    return { ok: false, error: "'recipients' must be an object" };
  }
  if (payload.recipients?.extra !== undefined) {
    if (!Array.isArray(payload.recipients.extra) || payload.recipients.extra.length > 50) {
      return { ok: false, error: "'recipients.extra' must be an array of at most 50 entries" };
    }
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    for (const entry of payload.recipients.extra) {
      const email = typeof entry === 'string' ? entry : entry?.email;
      if (typeof email !== 'string' || email.length > 254 || !emailPattern.test(email)) {
        return { ok: false, error: 'Every recipient must contain a valid email address' };
      }
      if (isPlainObject(entry) && entry.enabled !== undefined && typeof entry.enabled !== 'boolean') {
        return { ok: false, error: "Recipient 'enabled' must be a boolean" };
      }
    }
  }
  return { ok: true };
}

function validateLoginPayload(payload) {
  if (!isPlainObject(payload)) return { ok: false, error: 'Payload must be a JSON object' };
  if (typeof payload.username !== 'string' || !payload.username.trim() || payload.username.length > 100) {
    return { ok: false, error: "'username' is required and must be at most 100 characters" };
  }
  if (typeof payload.password !== 'string' || !payload.password || payload.password.length > 1024) {
    return { ok: false, error: "'password' is required" };
  }
  return { ok: true };
}

function validateAccountPayload(payload) {
  if (!isPlainObject(payload)) return { ok: false, error: 'Payload must be a JSON object' };
  if (typeof payload.currentPassword !== 'string' || !payload.currentPassword || payload.currentPassword.length > 1024) {
    return { ok: false, error: "'currentPassword' is required" };
  }
  if (typeof payload.newPassword !== 'string' || payload.newPassword.length < 12 || payload.newPassword.length > 128) {
    return { ok: false, error: "'newPassword' must contain between 12 and 128 characters" };
  }
  return { ok: true };
}

module.exports = {
  validateAccountPayload,
  validateLoginPayload,
  validateSensorsPayload,
  validateSettingsPayload,
  validateStatePayload,
};
