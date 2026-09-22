/*
 * HEATSAFE Heat-Index Monitoring Node — ESP32-WROOM-32U + BME280
 * ---------------------------------------------------------------
 * Reads ambient temperature and relative humidity from a BME280 over I2C,
 * POSTs a telemetry payload to the existing HEATSAFE backend's
 * POST /api/sensors endpoint (the same endpoint scripts/simulate-telemetry.js
 * has been faking), and drives the node's local LED + buzzer directly from
 * the JSON the server sends back in the same response.
 *
 * This firmware is the one piece that was missing from the HEATSAFE
 * codebase: everything downstream of "a real device POSTs real sensor
 * data here" (heat index computation, PAGASA category classification,
 * history logging, alert generation, email dispatch, dashboard display)
 * already exists in lib/telemetry.js and server.js and does not need to
 * change to support this device.
 *
 * --- Design notes / deviations from the node's mechanical documentation ---
 *
 * 1. Deep sleep vs. continuous loop: the hardware doc describes waking
 *    from deep-sleep intervals to save power. This firmware intentionally
 *    does NOT deep-sleep, and instead loops with a delay. Reason: the
 *    LED/buzzer state is "closed-loop" — driven by the server's response
 *    to the most recent telemetry POST — and ESP32 deep sleep does not
 *    reliably hold GPIO output state across a sleep cycle without extra
 *    RTC-domain wiring this BOM doesn't include. A continuously-running
 *    loop keeps the local alarm indicators lit for the entire time a
 *    danger/extreme reading is active, not just for an instant right
 *    after waking. If battery life becomes a real constraint after field
 *    testing, deep sleep can be reintroduced together with RTC GPIO hold
 *    (see esp_deep_sleep_hold_en / gpio_hold_en) — left out here to keep
 *    the alarm behavior correct and easy to verify first.
 *
 * 2. Data path: the hardware doc's section 5 describes the device writing
 *    straight to Firebase with a Cloud Function evaluating thresholds.
 *    The actual backend evaluates thresholds in server.js, not in a Cloud
 *    Function, and Firebase there is only a passive mirror written AFTER
 *    processing. So this firmware POSTs directly to the Node backend's
 *    /api/sensors instead — same telemetry ingest path already used by
 *    scripts/simulate-telemetry.js, no Cloud Function needed.
 *
 * Required Arduino libraries (Library Manager):
 *   - Adafruit BME280 Library (+ Adafruit Unified Sensor)
 *   - ArduinoJson (v6+)
 *   (HTTPClient and WiFi ship with the ESP32 board package)
 */

#include <WiFi.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include <ArduinoJson.h>
#include <Wire.h>
#include <Adafruit_Sensor.h>
#include <Adafruit_BME280.h>
#include <atomic>
#include <time.h>
#include <freertos/FreeRTOS.h>
#include <freertos/task.h>
#include <math.h>

// ---------------------------------------------------------------
// CONFIGURATION — edit these per deployment
// ---------------------------------------------------------------
const char* WIFI_SSID       = "YOUR_WIFI_SSID";
const char* WIFI_PASSWORD   = "YOUR_WIFI_PASSWORD";

// Base URL of the HEATSAFE backend (server.js). No trailing slash.
// Use the deployed HTTPS host. HTTP requires the explicit bench-test flag below.
const char* SERVER_BASE_URL = "https://REPLACE_WITH_DEPLOYED_HOST";
// Explicit opt-in for isolated bench testing only. Never enable in the field.
const bool ALLOW_INSECURE_HTTP_FOR_BENCH_TEST = false;

// Unique random key for this NODE_ID. Production stores its SHA-256 hash in
// SENSOR_KEY_HASHES; never place the hash here. Shared server keys are dev-only.
// Use a unique random value of at least 32 characters in production.
const char* SENSOR_API_KEY = "REPLACE_WITH_SENSOR_API_KEY";

// Required only when SERVER_BASE_URL starts with https://. Paste the PEM
// root CA that validates the deployed host. Never use setInsecure() in a
// field deployment because it would expose the device API key.
const char* TLS_ROOT_CA = R"HEATSAFE_CA(
REPLACE_WITH_TLS_ROOT_CA_PEM
)HEATSAFE_CA";

// Identity of this specific node — must be unique per physical device.
// These show up as-is on the dashboard (Nodes / Live / Heat map pages).
const char* NODE_ID   = "HS-01";
const char* NODE_NAME = "Rooftop North";

// Enter the surveyed WGS84 location of this device, then enable this flag.
// Unconfigured nodes report telemetry but do not appear as invented map pins.
const bool NODE_LOCATION_CONFIGURED = false;
const float NODE_LAT = 0;
const float NODE_LNG = 0;

// Boot fallback. Updated through a validated response to the next report.
// Deliberately not persisted to flash: reconnect to synchronize after reboot.
unsigned long sampleIntervalMs = 60UL * 1000UL;

// ---------------------------------------------------------------
// PIN ASSIGNMENTS
// ---------------------------------------------------------------
const int PIN_LED           = 25; // active LED, per BOM
const int PIN_BUZZER         = 26; // active piezo buzzer, per BOM
const int PIN_BATTERY_ADC    = 34; // ADC1_CH6 — voltage divider off the 18650
const int PIN_CHARGE_STATUS  = 27; // CN3065 CHRG status pin (active-low charging)

// 18650 voltage divider ratio: if using two equal resistors (e.g. 100k/100k)
// the ADC reads half the battery voltage. Adjust to match your divider.
const float BATTERY_DIVIDER_RATIO = 2.0f;
const float BATTERY_ADC_REF_V     = 3.3f;
const float BATTERY_MIN_V         = 3.3f; // ~0%
const float BATTERY_MAX_V         = 4.2f; // ~100%

Adafruit_BME280 bme; // I2C

unsigned long lastSampleAt = 0;
// Atomic command snapshot: bit 0 LED, bit 1 buzzer, bit 2 communication/sensor fault.
// On failure hold the last command; this is NOT autonomous offline heat detection.
std::atomic<unsigned int> indicatorState{4};
const unsigned long BUZZER_INTERMITTENT_MS = 400; // beep period for "extreme"

void connectWiFi() {
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  Serial.print("Connecting to Wi-Fi");
  // WiFi.begin starts association asynchronously; never wait here for 20 seconds.
  Serial.println();

  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("Wi-Fi connected, IP: ");
    Serial.println(WiFi.localIP());
  } else {
    Serial.println("Wi-Fi connection failed — will retry next cycle.");
  }
}

// Maps a raw ADC reading through the divider to a 0-100% battery estimate.
// This is a simple linear approximation, not a proper lithium discharge
// curve — good enough for "roughly how much battery is left" on the
// dashboard, not for precision fuel-gauging.
int readBatteryPercent() {
  int raw = analogRead(PIN_BATTERY_ADC);
  float pinVoltage = (raw / 4095.0f) * BATTERY_ADC_REF_V;
  float batteryVoltage = pinVoltage * BATTERY_DIVIDER_RATIO;

  float pct = (batteryVoltage - BATTERY_MIN_V) / (BATTERY_MAX_V - BATTERY_MIN_V) * 100.0f;
  if (pct < 0) pct = 0;
  if (pct > 100) pct = 100;
  return (int)round(pct);
}

// CN3065 CHRG pin is typically open-drain/active-low while charging.
// Wire it with a pull-up; LOW means "currently charging."
bool readSolarCharging() {
  return digitalRead(PIN_CHARGE_STATUS) == LOW;
}

// Maps ESP32 Wi-Fi RSSI (roughly -90..-30 dBm) to a 0-100 signal quality
// number, matching the "signal" field the dashboard already expects.
int rssiToSignalPercent(int rssi) {
  int pct = 2 * (rssi + 100);
  if (pct < 0) pct = 0;
  if (pct > 100) pct = 100;
  return pct;
}

// Reads the compact node response from POST /api/sensors and drives the
// LED/buzzer from the booleans the server already computed (see
// lib/telemetry.js normalizeTelemetryPayload). The device does not
// re-derive PAGASA thresholds itself — that logic stays server-side, this
// firmware just obeys it.
bool applyIndicatorState(JsonDocument& doc) {
  JsonObject node = doc["node"].as<JsonObject>();
  if (node.isNull() || !node["id"].is<const char*>() ||
      strcmp(node["id"].as<const char*>(), NODE_ID) != 0 ||
      !node["led"].is<bool>() || !node["buzzer"].is<bool>()) {
    indicatorState.fetch_or(4);
    Serial.println("Invalid node response; retaining last alarm command.");
    return false;
  }
  bool led = node["led"].as<bool>();
  bool buzzer = node["buzzer"].as<bool>();
  const bool configValid = [&]() {
    if (!doc.containsKey("deviceConfig")) return true; // older server: retain interval
    JsonObject config = doc["deviceConfig"].as<JsonObject>();
    if (config.isNull() || !config["protocolVersion"].is<unsigned int>() ||
        config["protocolVersion"].as<unsigned int>() != 1 ||
        !config["samplingIntervalSeconds"].is<unsigned long>()) {
      Serial.println("Invalid sampling configuration; retaining interval, applying valid alarm command.");
      return false;
    }
    const unsigned long seconds = config["samplingIntervalSeconds"].as<unsigned long>();
    if (seconds < 5 || seconds > 3600) {
      return false;
    }
    sampleIntervalMs = seconds * 1000UL;
    Serial.printf("Applied sampling interval: %lu seconds\n", seconds);
    return true;
  }();
  indicatorState.store((led ? 1U : 0U) | (buzzer ? 2U : 0U) | (configValid ? 0U : 4U));

  Serial.printf("Indicator state -> LED: %s, buzzer: %s\n",
                led ? "ON" : "off", buzzer ? "ON (intermittent)" : "off");
  return configValid;
}

// Independent task keeps the last commanded alarm timing alive through network
// waits. Only this task writes indicators after initialization.
void indicatorTask(void*) {
  for (;;) {
    const unsigned int command = indicatorState.load();
    const unsigned long now = millis();
    const bool fault = (command & 4U) || WiFi.status() != WL_CONNECTED;
    // Engineering fault indication: slow LED blink only when no heat LED command
    // is active. City approval and physical timing tests are required before use.
    digitalWrite(PIN_LED, ((command & 1U) || (fault && (now / 1000UL) % 2UL)) ? HIGH : LOW);
    digitalWrite(PIN_BUZZER, ((command & 2U) && (now / BUZZER_INTERMITTENT_MS) % 2UL) ? HIGH : LOW);
    vTaskDelay(pdMS_TO_TICKS(20));
  }
}

void sampleAndReport() {
  // Read the sensor even while disconnected. Do not invent a new alarm command
  // from these readings until a city-approved offline alarm policy is implemented.
  float temperature = bme.readTemperature();
  float humidity = bme.readHumidity();
  // Thesis scope: only temperature and humidity are required for heat index.
  if (!isfinite(temperature) || temperature < -50 || temperature > 80 ||
      !isfinite(humidity) || humidity < 0 || humidity > 100) {
    indicatorState.fetch_or(4);
    Serial.println("Invalid sensor reading; retaining last alarm command.");
    return;
  }
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("Wi-Fi not connected — attempting reconnect before this cycle.");
    connectWiFi();
    if (WiFi.status() != WL_CONNECTED) { indicatorState.fetch_or(4); return; }
  }

  int battery = readBatteryPercent();
  bool solar = readSolarCharging();
  int signalPct = rssiToSignalPercent(WiFi.RSSI());

  StaticJsonDocument<512> payload;
  payload["nodeId"] = NODE_ID;
  payload["samplingIntervalSeconds"] = sampleIntervalMs / 1000UL;
  payload["name"] = NODE_NAME;
  if (NODE_LOCATION_CONFIGURED) {
    payload["coordinateSystem"] = "WGS84";
    payload["lat"] = NODE_LAT;
    payload["lng"] = NODE_LNG;
  }
  payload["temperature"] = temperature;
  payload["humidity"] = humidity;
  payload["battery"] = battery;
  payload["solar"] = solar;
  payload["signal"] = signalPct;
  payload["status"] = battery <= 10 ? "low-battery" : "online";

  String body;
  serializeJson(payload, body);

  HTTPClient http;
  String url = String(SERVER_BASE_URL) + "/api/sensors";
  WiFiClient plainClient;
  WiFiClientSecure secureClient;
  bool began = false;
  if (url.startsWith("https://")) {
    if (strstr(TLS_ROOT_CA, "REPLACE_WITH") != nullptr) {
      indicatorState.fetch_or(4);
      Serial.println("TLS root CA is not configured — refusing insecure HTTPS request.");
      return;
    }
    if (time(nullptr) < 1704067200) {
      indicatorState.fetch_or(4);
      Serial.println("Waiting for network time before validating TLS certificate.");
      return;
    }
    secureClient.setCACert(TLS_ROOT_CA);
    began = http.begin(secureClient, url);
  } else {
    if (!ALLOW_INSECURE_HTTP_FOR_BENCH_TEST || !url.startsWith("http://")) {
      indicatorState.fetch_or(4);
      Serial.println("Refusing insecure sensor-key transmission.");
      return;
    }
    began = http.begin(plainClient, url);
  }
  if (!began) {
    indicatorState.fetch_or(4);
    Serial.println("Unable to initialize HTTP client.");
    return;
  }
  http.setConnectTimeout(10000);
  http.setTimeout(10000);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-API-Key", SENSOR_API_KEY);

  int statusCode = http.POST(body);

  if (statusCode == 200) {
    String responseBody = http.getString();
    StaticJsonDocument<512> responseDoc;
    DeserializationError err = deserializeJson(responseDoc, responseBody);

    if (!err) {
      if (applyIndicatorState(responseDoc)) Serial.println("Telemetry and alarm command confirmed.");
    } else {
      indicatorState.fetch_or(4);
      Serial.print("Failed to parse server response: ");
      Serial.println(err.c_str());
    }

    Serial.printf("HTTP 200 — temp=%.1fC hum=%.0f%% batt=%d%%; command validity logged above\n",
                  temperature, humidity, battery);
  } else {
    indicatorState.fetch_or(4);
    Serial.printf("POST /api/sensors failed, HTTP status %d\n", statusCode);
  }

  http.end();
}

void setup() {
  Serial.begin(115200);
  delay(200);

  pinMode(PIN_LED, OUTPUT);
  pinMode(PIN_BUZZER, OUTPUT);
  pinMode(PIN_CHARGE_STATUS, INPUT_PULLUP);
  digitalWrite(PIN_LED, LOW);
  digitalWrite(PIN_BUZZER, LOW);

  // Independent task preserves alarm cadence during blocking HTTP/TLS calls.
  if (xTaskCreate(indicatorTask, "indicators", 2048, nullptr, 2, nullptr) != pdPASS) {
    Serial.println("Cannot start indicator task; halting with fault LED.");
    digitalWrite(PIN_LED, HIGH);
    while (true) delay(1000);
  }

  Wire.begin();
  if (!bme.begin(0x76)) { // try the common secondary address if 0x77 fails
    if (!bme.begin(0x77)) {
      Serial.println("BME280 not found — check wiring/I2C address. Halting.");
      while (true) delay(1000);
    }
  }

  connectWiFi();
  configTime(0, 0, "pool.ntp.org", "time.google.com");

  // Report immediately on boot, then settle into the normal interval.
  sampleAndReport();
  lastSampleAt = millis();
}

void loop() {
  if (millis() - lastSampleAt >= sampleIntervalMs) {
    sampleAndReport();
    lastSampleAt = millis();
  }

  delay(20); // keep the buzzer's intermittent timing responsive
}
