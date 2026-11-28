import heatRisk from 'heatsafe/shared/heatRisk';
export const { classifyHeatIndex, HEAT_RISK_LABELS } = heatRisk;

export function heatSceneBand(value, isCurrent) {
  return isCurrent === true ? classifyHeatIndex(value) : 'unavailable';
}
