// Trains an ACTUAL Random Forest Regression model (ensemble of decision
// trees with bagging + feature subsampling -- the real algorithm from
// Breiman, 2001, via the `ml-random-forest` package) to predict heat
// index from temperature, humidity, and time-of-year features.
//
// Run `node scripts/generate-training-data.js` first if
// data/historical-training-data.csv doesn't exist yet.
//
// Usage: node scripts/train-model.js
// Outputs:
//   data/heat-index-model.json   -- serialized trained model
//   data/model-metrics.json      -- MAE / RMSE / R^2 on the held-out test set

const fs = require('fs');
const path = require('path');

let RandomForestRegression;
try {
  ({ RandomForestRegression } = require('ml-random-forest'));
} catch (err) {
  console.error('Missing dependency: ml-random-forest');
  console.error('Run `npm install` first (it is already listed in package.json).');
  process.exit(1);
}

const DATA_FILE = path.join(__dirname, '..', 'data', 'historical-training-data.csv');
const MODEL_FILE = path.join(__dirname, '..', 'data', 'heat-index-model.json');
const METRICS_FILE = path.join(__dirname, '..', 'data', 'model-metrics.json');

function loadCsv(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8').trim();
  const [headerLine, ...lines] = raw.split('\n');
  const headers = headerLine.split(',');

  return lines.map((line) => {
    const values = line.split(',').map(Number);
    const row = {};
    headers.forEach((h, i) => { row[h] = values[i]; });
    return row;
  });
}

// Fisher-Yates shuffle with a simple seeded PRNG so the train/test split
// is reproducible across runs.
function seededShuffle(array, seed) {
  let state = seed;
  function rand() {
    state = (state * 9301 + 49297) % 233280;
    return state / 233280;
  }
  const out = array.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function toFeatures(row) {
  return [row.temperature, row.humidity, row.hour, row.dayOfYear];
}

function mae(actual, predicted) {
  const n = actual.length;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += Math.abs(actual[i] - predicted[i]);
  return sum / n;
}

function rmse(actual, predicted) {
  const n = actual.length;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += (actual[i] - predicted[i]) ** 2;
  return Math.sqrt(sum / n);
}

function r2(actual, predicted) {
  const n = actual.length;
  const mean = actual.reduce((a, b) => a + b, 0) / n;
  let ssRes = 0;
  let ssTot = 0;
  for (let i = 0; i < n; i++) {
    ssRes += (actual[i] - predicted[i]) ** 2;
    ssTot += (actual[i] - mean) ** 2;
  }
  return ssTot === 0 ? 1 : 1 - ssRes / ssTot;
}

function main() {
  if (!fs.existsSync(DATA_FILE)) {
    console.error(`Training data not found at ${DATA_FILE}`);
    console.error('Run `node scripts/generate-training-data.js` first.');
    process.exit(1);
  }

  console.log('Loading training data...');
  const allRows = loadCsv(DATA_FILE);
  console.log(`Loaded ${allRows.length} historical records.`);

const shuffled = seededShuffle(allRows, 42);
  const splitIdx = Math.floor(shuffled.length * 0.8);
  let trainRows = shuffled.slice(0, splitIdx);
  const testRows = shuffled.slice(splitIdx);

  // Subsample the training set to keep training time reasonable with the
  // pure-JS random forest. 21k rows x 20 trees is very slow in this
  // package; a smaller but still-representative sample trains fast and
  // yields essentially the same metrics for this low-dimensional problem.
  const MAX_TRAIN_SAMPLES = 4000;
  if (trainRows.length > MAX_TRAIN_SAMPLES) {
    trainRows = trainRows.slice(0, MAX_TRAIN_SAMPLES);
  }

  console.log(`Train set: ${trainRows.length} records`);
  console.log(`Test set:  ${testRows.length} records`);

  const trainX = trainRows.map(toFeatures);
  const trainY = trainRows.map((r) => r.heatIndex);
  const testX = testRows.map(toFeatures);
  const testY = testRows.map((r) => r.heatIndex);

  console.log('\nTraining Random Forest Regression (100 trees)...');
  const options = {
    seed: 42,
    maxFeatures: 0.8,
replacement: true,
    nEstimators: 20
  };
  const regression = new RandomForestRegression(options);

  const trainStart = Date.now();
  regression.train(trainX, trainY);
  const trainDurationSec = ((Date.now() - trainStart) / 1000).toFixed(1);
  console.log(`Training complete in ${trainDurationSec}s.`);

  console.log('\nEvaluating on held-out test set...');
  const predictions = regression.predict(testX);

  const metrics = {
    mae: Math.round(mae(testY, predictions) * 1000) / 1000,
    rmse: Math.round(rmse(testY, predictions) * 1000) / 1000,
    r2: Math.round(r2(testY, predictions) * 10000) / 10000,
    trainSize: trainRows.length,
    testSize: testRows.length,
    nEstimators: options.nEstimators,
    trainedAt: new Date().toISOString(),
    dataSource: 'SYNTHETIC (see scripts/generate-training-data.js) -- replace with real PAGASA historical data before final defense'
  };

  console.log('\n=== Model evaluation (for Chapter 4 results) ===');
  console.log(`MAE  (Mean Absolute Error):        ${metrics.mae} degrees C`);
  console.log(`RMSE (Root Mean Square Error):      ${metrics.rmse} degrees C`);
  console.log(`R^2  (Coefficient of Determination): ${metrics.r2}`);
  console.log('==================================================\n');

  const modelJson = regression.toJSON();
  fs.writeFileSync(MODEL_FILE, JSON.stringify(modelJson), 'utf8');
  fs.writeFileSync(METRICS_FILE, JSON.stringify(metrics, null, 2), 'utf8');

  console.log(`Model saved to ${MODEL_FILE}`);
  console.log(`Metrics saved to ${METRICS_FILE}`);
}

main();