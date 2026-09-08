// Loads the trained Random Forest model (produced by scripts/train-model.js)
// and exposes a predictHeatIndex() function for use in the live telemetry
// pipeline. Falls back gracefully (returns null) if no trained model
// exists yet, so the server doesn't crash if `npm run train` hasn't been
// run -- callers should fall back to the formula-based calculation in
// that case.

const fs = require('fs');
const path = require('path');

const MODEL_FILE = path.join(__dirname, '..', 'data', 'heat-index-model.json');
const METRICS_FILE = path.join(__dirname, '..', 'data', 'model-metrics.json');

let cachedModel;
let loadAttempted = false;

function loadModel() {
  if (loadAttempted) return cachedModel;
  loadAttempted = true;

  if (!fs.existsSync(MODEL_FILE)) {
    console.warn(
      'No trained Random Forest model found at data/heat-index-model.json. ' +
      'Run `npm run generate-data` then `npm run train` to enable AI-based prediction. ' +
      'Falling back to formula-based heat index estimation until then.'
    );
    return null;
  }

  try {
    const { RandomForestRegression } = require('ml-random-forest');
    const modelJson = JSON.parse(fs.readFileSync(MODEL_FILE, 'utf8'));
    cachedModel = RandomForestRegression.load(modelJson);
    console.log('Loaded trained Random Forest heat index model.');
    return cachedModel;
  } catch (err) {
    console.warn('Unable to load Random Forest model:', err.message);
    return null;
  }
}

function getModelMetrics() {
  if (!fs.existsSync(METRICS_FILE)) return null;
  try {
    return JSON.parse(fs.readFileSync(METRICS_FILE, 'utf8'));
  } catch {
    return null;
  }
}

// Predicts heat index (Celsius) from temperature, humidity, and a
// timestamp -- matching the input variables specified in the proposal
// (ambient temperature, relative humidity, timestamp). Returns null if no
// trained model is available so callers can fall back to the formula.
function predictHeatIndex(temperature, humidity, date = new Date()) {
  const model = loadModel();
  if (!model) return null;

  const hour = date.getHours();
  const startOfYear = new Date(date.getFullYear(), 0, 0);
  const dayOfYear = Math.floor((date - startOfYear) / (1000 * 60 * 60 * 24));

  try {
    const [prediction] = model.predict([[temperature, humidity, hour, dayOfYear]]);
    return Math.round(prediction * 10) / 10;
  } catch (err) {
    console.warn('Random Forest prediction failed:', err.message);
    return null;
  }
}

module.exports = { predictHeatIndex, getModelMetrics };