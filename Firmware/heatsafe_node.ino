/*
 * HEATSAFE Rooftop IoT Weather Node — ESP32-WROOM-32U + BME280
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

// ---------------------------------------------------------------
// CONFIGURATION — edit these per deployment
// ---------------------------------------------------------------
const char* WIFI_SSID       = "YOUR_WIFI_SSID";
const char* WIFI_PASSWORD   = "YOUR_WIFI_PASSWORD";

// Base URL of the HEATSAFE backend (server.js). No trailing slash.
// e.g. "http://192.168.1.50:3000" on a LAN, or your deployed HTTPS host.
const char* SERVER_BASE_URL = "http://192.168.1.50:3000";

// Must exactly match the backend's SENSOR_API_KEY environment variable.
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

// How often to sample + report, in milliseconds. 60s matches the
// dashboard's default samplingInterval setting.
const unsigned long SAMPLE_INTERVAL_MS = 60UL * 1000UL;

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
bool buzzerActive = false;
unsigned long lastBuzzerToggleAt = 0;
const unsigned long BUZZER_INTERMITTENT_MS = 400; // beep period for "extreme"

void connectWiFi() {
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  Serial.print("Connecting to Wi-Fi");
  unsigned long start = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - start < 20000) {
    delay(400);
    Serial.print(".");
  }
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
void applyIndicatorState(JsonDocument& doc) {
  JsonObject node = doc["node"].as<JsonObject>();
  bool led = node["led"] | false;
  bool buzzer = node["buzzer"] | false;

  digitalWrite(PIN_LED, led ? HIGH : LOW);
  buzzerActive = buzzer;

  if (!buzzerActive) {
    digitalWrite(PIN_BUZZER, LOW);
  }

  Serial.printf("Indicator state -> LED: %s, buzzer: %s\n",
                led ? "ON" : "off", buzzer ? "ON (intermittent)" : "off");
}

// Non-blocking intermittent beep for the "extreme" alarm state — called
// every loop() iteration so it keeps beeping between telemetry cycles
// without delay()-blocking the rest of the sketch.
void serviceBuzzer() {
  if (!buzzerActive) return;

  unsigned long now = millis();
  if (now - lastBuzzerToggleAt >= BUZZER_INTERMITTENT_MS) {
    lastBuzzerToggleAt = now;
    digitalWrite(PIN_BUZZER, !digitalRead(PIN_BUZZER));
  }
}

void sampleAndReport() {
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("Wi-Fi not connected — attempting reconnect before this cycle.");
    connectWiFi();
    if (WiFi.status() != WL_CONNECTED) return;
  }

  float temperature = bme.readTemperature();       // °C
  float humidity = bme.readHumidity();              // %
  float pressure = bme.readPressure() / 100.0f;      // hPa

  if (isnan(temperature) || isnan(humidity)) {
    Serial.println("BME280 read failed — skipping this cycle.");
    return;
  }

  int battery = readBatteryPercent();
  bool solar = readSolarCharging();
  int signalPct = rssiToSignalPercent(WiFi.RSSI());

  StaticJsonDocument<256> payload;
  payload["nodeId"] = NODE_ID;
  payload["name"] = NODE_NAME;
  if (NODE_LOCATION_CONFIGURED) {
    payload["coordinateSystem"] = "WGS84";
    payload["lat"] = NODE_LAT;
    payload["lng"] = NODE_LNG;
  }
  payload["temperature"] = temperature;
  payload["humidity"] = humidity;
  payload["pressure"] = pressure;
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
      Serial.println("TLS root CA is not configured — refusing insecure HTTPS request.");
      return;
    }
    secureClient.setCACert(TLS_ROOT_CA);
    began = http.begin(secureClient, url);
  } else {
    began = http.begin(plainClient, url);
  }
  if (!began) {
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
    StaticJsonDocument<256> responseDoc;
    DeserializationError err = deserializeJson(responseDoc, responseBody);

    if (!err) {
      applyIndicatorState(responseDoc);
    } else {
      Serial.print("Failed to parse server response: ");
      Serial.println(err.c_str());
    }

    Serial.printf("Reported OK — temp=%.1fC hum=%.0f%% batt=%d%%\n",
                  temperature, humidity, battery);
  } else {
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

  Wire.begin();
  if (!bme.begin(0x76)) { // try the common secondary address if 0x77 fails
    if (!bme.begin(0x77)) {
      Serial.println("BME280 not found — check wiring/I2C address. Halting.");
      while (true) delay(1000);
    }
  }

  connectWiFi();

  // Report immediately on boot, then settle into the normal interval.
  sampleAndReport();
  lastSampleAt = millis();
}

void loop() {
  serviceBuzzer();

  if (millis() - lastSampleAt >= SAMPLE_INTERVAL_MS) {
    sampleAndReport();
    lastSampleAt = millis();
  }

  delay(20); // keep the buzzer's intermittent timing responsive
}
