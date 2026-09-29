function createInitialConfig() {
  return {
    notifications: {
      dangerAlerts: true, extremeAlerts: true, predictionAlerts: false,
      lowBatteryAlerts: false, deviceOfflineAlerts: false, deviceLowBatteryAlerts: false,
    },
    recipients: { admin: true, facilities: true, nurse: true, extra: [] },
  };
}
module.exports = { createInitialConfig };
