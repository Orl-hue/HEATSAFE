// Simulates real ESP32 rooftop nodes reporting in, by POSTing realistic
// telemetry to the actual /api/sensors endpoint on an interval — the same
// endpoint real hardware would call. This is what makes the rest of the
// system (history, alerts, email, Firebase sync) genuinely operate,
// instead of sitting on static demo data forever.
//
// Usage:
//   node scripts/simulate-telemetry.js
//   node scripts/simulate-telemetry.js --url http://localhost:3000 --interval 10000

const DEFAULT_URL = process.env.HEATSAFE_URL || 'http://localhost:3000';
const DEFAULT_INTERVAL_MS = Number(process.env.HEATSAFE_INTERVAL_MS) || 10000;
const SENSOR_API_KEY = process.env.SENSOR_API_KEY;
if (!SENSOR_API_KEY) throw new Error('Set SENSOR_API_KEY on both the simulator and server before sending telemetry');

function parseArgs() {
  const args = process.argv.slice(2);
  const opts = { url: DEFAULT_URL, interval: DEFAULT_INTERVAL_MS };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--url') opts.url = args[++i];
    if (args[i] === '--interval') opts.interval = Number(args[++i]);
  }
  return opts;
}

const nodes = [
  { id: 'HS-01', name: 'Rooftop North', lat: 22, lng: 28, temp: 33.5, hum: 70, pres: 1008, batt: 94, solar: true },
  { id: 'HS-02', name: 'Rooftop East', lat: 44, lng: 62, temp: 35.0, hum: 66, pres: 1007, batt: 81, solar: true },
  { id: 'HS-03', name: 'Courtyard Central', lat: 60, lng: 40, temp: 32.0, hum: 74, pres: 1010, batt: 58, solar: false },
  { id: 'HS-04', name: 'Gymnasium Roof', lat: 30, lng: 78, temp: 33.0, hum: 69, pres: 1009, batt: 13, solar: true },
  { id: 'HS-05', name: 'Parking Structure', lat: 75, lng: 20, temp: 31.0, hum: 77, pres: 1011, batt: 3, solar: false },
  { id: 'HS-06', name: 'Library Annex', lat: 15, lng: 55, temp: 32.5, hum: 72, pres: 1009, batt: 88, solar: true }
];

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function step(node) {
  const hour = new Date().getHours();
  const isDaytime = hour >= 9 && hour <= 17;
  const dayBias = isDaytime ? 0.03 : -0.02;

  // Low-pass filter: each reading eases toward a slowly-drifting target
  // instead of jumping by a fresh random delta every tick. Real sensors
  // (and the physical processes they measure) don't oscillate tick to
  // tick — this produces a smooth, realistic-looking trend line instead
  // of sawtooth noise, while still genuinely drifting over time.
  if (node.tempTarget === undefined) node.tempTarget = node.temp;
  if (node.humTarget === undefined) node.humTarget = node.hum;
  if (node.presTarget === undefined) node.presTarget = node.pres;

  node.tempTarget = clamp(node.tempTarget + (Math.random() - 0.5) * 0.25 + dayBias, 26, 40);
  node.humTarget = clamp(node.humTarget + (Math.random() - 0.5) * 0.8, 45, 90);
  node.presTarget = clamp(node.presTarget + (Math.random() - 0.5) * 0.25, 1000, 1015);

  const ease = 0.18;
  node.temp = node.temp + (node.tempTarget - node.temp) * ease;
  node.hum = node.hum + (node.humTarget - node.hum) * ease;
  node.pres = node.pres + (node.presTarget - node.pres) * ease;

  if (node.solar && isDaytime) {
    node.batt = clamp(node.batt + Math.random() * 0.8, 0, 100);
  } else {
    node.batt = clamp(node.batt - Math.random() * 0.3, 0, 100);
  }

  const status = node.batt <= 0 ? 'offline' : node.batt <= 15 ? 'low-battery' : 'online';

  return {
    nodeId: node.id,
    name: node.name,
    lat: node.lat,
    lng: node.lng,
    temperature: Math.round(node.temp * 10) / 10,
    humidity: Math.round(node.hum),
    pressure: Math.round(node.pres * 10) / 10,
    battery: Math.round(node.batt),
    solar: node.solar,
    status,
    signal: Math.round(clamp(80 + (Math.random() - 0.5) * 20, 40, 100))
  };
}

async function sendOne(url, payload) {
  const res = await fetch(`${url}/api/sensors`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': SENSOR_API_KEY },
    body: JSON.stringify(payload)
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`${res.status} ${res.statusText} ${text}`);
  }
  return res.json();
}

async function tick(url) {
  for (const node of nodes) {
    const payload = step(node);
    try {
      await sendOne(url, payload);
      console.log(`[${new Date().toLocaleTimeString()}] ${payload.nodeId} -> temp=${payload.temperature}\u00b0C hum=${payload.humidity}% batt=${payload.battery}% (${payload.status})`);
    } catch (err) {
      console.warn(`[${new Date().toLocaleTimeString()}] ${payload.nodeId} failed:`, err.message);
    }
  }
}

async function main() {
  const { url, interval } = parseArgs();
  console.log(`HEATSAFE telemetry simulator starting.`);
  console.log(`Target: ${url}/api/sensors`);
  console.log(`Interval: every ${interval}ms`);
  console.log(`Simulating ${nodes.length} nodes: ${nodes.map((n) => n.id).join(', ')}`);
  console.log('Press Ctrl+C to stop.\n');

  await tick(url);
  setInterval(() => tick(url), interval);
}

main();
