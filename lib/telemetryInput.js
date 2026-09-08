// The validator and normalizer must interpret exactly the same fields.
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const own = (object, key) => Object.hasOwn(object, key);
function extractTelemetry(payload) {
  if (!plain(payload)) throw new Error('Payload must be a JSON object');
  const containers = ['telemetry', 'sensor', 'device'].filter(key => own(payload, key));
  if (containers.length > 1) throw new Error('Use only one nested telemetry container');
  if (containers.length && !plain(payload[containers[0]])) throw new Error('Nested telemetry must be an object');
  const nested = containers.length ? payload[containers[0]] : {};
  const aliases = { nodeId: ['nodeId', 'id'], temperature: ['temperature', 'temp'], humidity: ['humidity', 'hum'],
    pressure: ['pressure', 'pres'], battery: ['battery', 'batt'], name: ['name'], signal: ['signal'], solar: ['solar'],
    lat: ['lat'], lng: ['lng'], coordinateSystem: ['coordinateSystem'], status: ['status'], samplingIntervalSeconds: ['samplingIntervalSeconds'] };
  const result = {};
  for (const [key, names] of Object.entries(aliases)) {
    const values = [payload, nested].flatMap(object => names.filter(name => own(object, name)).map(name => object[name]));
    if (values.some(value => value !== values[0])) throw new Error(`Conflicting values for '${key}'`);
    if (values.length) result[key] = values[0];
  }
  return result;
}
module.exports = { extractTelemetry };
