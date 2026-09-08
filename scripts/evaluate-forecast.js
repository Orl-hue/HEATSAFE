require('dotenv').config();
const fs = require('node:fs');
const path = require('node:path');
const { dataDirectory } = require('../lib/runtimeConfig');
const { evaluateForecasts } = require('../lib/forecastEvaluation');

// Reads only. Never trains, simulates telemetry, or alters production state.
const file = process.argv[2] ? path.resolve(process.argv[2]) : path.join(dataDirectory(), 'state.json');
try {
  const state = JSON.parse(fs.readFileSync(file, 'utf8'));
  console.log(JSON.stringify(evaluateForecasts(state), null, 2));
} catch (error) {
  console.error(`Cannot evaluate forecast: ${error.message}`);
  process.exitCode = 1;
}
