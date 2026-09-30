// Fixed PAGASA heat-index bands adopted by the thesis. Local alarm settings
// must not change these labels. Below-range and missing data are not risk bands.
function classifyHeatIndex(value) {
  if ((typeof value !== 'number' && typeof value !== 'string') ||
      (typeof value === 'string' && !value.trim()) || !Number.isFinite(Number(value))) return 'unavailable';
  const hi = Number(value);
  if (hi >= 52) return 'extreme-danger';
  if (hi >= 42) return 'danger';
  if (hi >= 33) return 'extreme-caution';
  if (hi >= 27) return 'caution';
  return 'below-caution';
}

const HEAT_RISK_LABELS = Object.freeze({
  'below-caution': 'Below caution range',
  caution: 'Caution',
  'extreme-caution': 'Extreme caution',
  danger: 'Danger',
  'extreme-danger': 'Extreme danger',
  unavailable: 'Unavailable',
});

module.exports = { classifyHeatIndex, HEAT_RISK_LABELS };
