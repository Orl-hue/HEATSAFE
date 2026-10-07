const MIN_SAMPLE_SECONDS = 5;
const MAX_SAMPLE_SECONDS = 3600;
const { DEFAULT_SAMPLING_INTERVAL_SECONDS } = require('../shared/initialState.cjs');
const validSampleSeconds = value => Number.isInteger(value) && value >= MIN_SAMPLE_SECONDS && value <= MAX_SAMPLE_SECONDS;

function deviceConfig(state) {
  const value = state?.settings?.samplingInterval;
  return { protocolVersion: 1, samplingIntervalSeconds: validSampleSeconds(value) ? value : DEFAULT_SAMPLING_INTERVAL_SECONDS };
}

// During a settings change, give the device its previously reported cadence
// until a later POST confirms that the new cadence has actually been applied.
function nodeStaleTimeoutMs(state, node) {
  const reported = node?.appliedSamplingIntervalSeconds;
  return Math.max(180, deviceConfig(state).samplingIntervalSeconds * 3,
    validSampleSeconds(reported) ? reported * 3 : 0) * 1000;
}
module.exports = { deviceConfig, nodeStaleTimeoutMs, validSampleSeconds };
