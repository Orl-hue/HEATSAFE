// Generates a SYNTHETIC historical training dataset standing in for real
// DOST-PAGASA meteorological records, which were not available in this
// development environment (no internet access, no dataset provided).
//
// IMPORTANT FOR YOUR THESIS: this is NOT real PAGASA data. It's a
// physically-plausible simulation of Tagum City's tropical climate
// (diurnal heat cycle, mild wet/dry seasonal variation, humidity inversely
// correlated with temperature, plus realistic sensor/observation noise).
// Before your final defense, replace this with real historical records if
// you can obtain them from PAGASA -- see README-model.md for the CSV
// format needed to swap in real data.
//
// Usage: node scripts/generate-training-data.js
// Output: data/historical-training-data.csv

const fs = require('fs');
const path = require('path');
const { computeHeatIndexC } = require('../lib/telemetry');

const OUTPUT_FILE = path.join(__dirname, '..', 'data', 'historical-training-data.csv');

// Tagum City sits at ~7.45 degrees N -- near-equatorial, so seasonal
// temperature swing is small compared to diurnal swing. Two rough
// "seasons" matter locally: a hotter/drier period (roughly Feb-May) and a
// cooler/wetter period (roughly Jun-Nov), consistent with general
// Mindanao climate patterns described in PAGASA's public climate
// summaries.
function seasonalTempOffset(dayOfYear) {
  const radians = ((dayOfYear - 110) / 365) * 2 * Math.PI;
  return 1.6 * Math.cos(radians);
}

function seasonalHumidityOffset(dayOfYear) {
  const radians = ((dayOfYear - 290) / 365) * 2 * Math.PI;
  return 6 * Math.cos(radians);
}

function diurnalTemp(hour) {
  const radians = ((hour - 14) / 24) * 2 * Math.PI;
  return 5.5 * Math.cos(radians);
}

function diurnalHumidity(hour) {
  const radians = ((hour - 5) / 24) * 2 * Math.PI;
  return 14 * Math.cos(radians);
}

function gaussianNoise(stdDev) {
  const u1 = Math.random();
  const u2 = Math.random();
  return stdDev * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function generateRows(years) {
  const rows = [];
  const baseTemp = 27.5;
  const baseHumidity = 78;
  const totalHours = Math.round(years * 365.25 * 24);

  for (let h = 0; h < totalHours; h++) {
    const dayOfYear = Math.floor(h / 24) % 365;
    const hour = h % 24;

    const temperature = clamp(
      baseTemp + seasonalTempOffset(dayOfYear) + diurnalTemp(hour) + gaussianNoise(0.6),
      22,
      40
    );

    const humidity = clamp(
      baseHumidity + seasonalHumidityOffset(dayOfYear) + diurnalHumidity(hour) + gaussianNoise(2.5),
      40,
      98
    );

    const formulaHeatIndex = computeHeatIndexC(temperature, humidity);
    const observedHeatIndex = Math.round((formulaHeatIndex + gaussianNoise(0.4)) * 10) / 10;

    rows.push({
      dayOfYear,
      hour,
      temperature: Math.round(temperature * 10) / 10,
      humidity: Math.round(humidity),
      heatIndex: observedHeatIndex
    });
  }

  return rows;
}

function toCsv(rows) {
  const header = 'dayOfYear,hour,temperature,humidity,heatIndex';
  const lines = rows.map((r) => `${r.dayOfYear},${r.hour},${r.temperature},${r.humidity},${r.heatIndex}`);
  return [header, ...lines].join('\n');
}

function main() {
  const rows = generateRows(3);
  fs.mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true });
  fs.writeFileSync(OUTPUT_FILE, toCsv(rows), 'utf8');
  console.log(`Generated ${rows.length} synthetic historical records -> ${OUTPUT_FILE}`);
  console.log('Reminder: this is SYNTHETIC data standing in for real PAGASA records.');
}

main();