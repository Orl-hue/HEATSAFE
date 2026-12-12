#include <WiFi.h>
#include <esp_wifi.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include <ArduinoJson.h>
#include <LiquidCrystal.h>
#include <Wire.h>
#include <Adafruit_Sensor.h>
#include <Adafruit_BME280.h>
#include <atomic>
#include <time.h>
#include <freertos/FreeRTOS.h>
#include <freertos/task.h>
#include <math.h>

#if __has_include("credentials.h")
#include "credentials.h"
#else
#define HEATSAFE_WIFI_SSID ""
#define HEATSAFE_WIFI_PASSWORD ""
#define HEATSAFE_SENSOR_API_KEY ""
#endif

// ---------------------------------------------------------------
// CONFIGURATION — edit these per deployment
// ---------------------------------------------------------------
const char* WIFI_SSID       = HEATSAFE_WIFI_SSID;
const char* WIFI_PASSWORD   = HEATSAFE_WIFI_PASSWORD;

// Base URL of the HEATSAFE backend (server.js). No trailing slash.
// Use the deployed HTTPS host. HTTP requires the explicit bench-test flag below.
const char* SERVER_BASE_URL = "https://heatsafe-livid.vercel.app";
// Explicit opt-in for isolated bench testing only. Never enable in the field.
const bool ALLOW_INSECURE_HTTP_FOR_BENCH_TEST = false;

// Unique random key for this NODE_ID. Production stores its SHA-256 hash in
// SENSOR_KEY_HASHES; never place the hash here. Shared server keys are dev-only.
// Use a unique random value of at least 32 characters in production.
const char* SENSOR_API_KEY = HEATSAFE_SENSOR_API_KEY;

// Required only when SERVER_BASE_URL starts with https://. Paste the PEM
// root CA that validates the deployed host. Never use setInsecure() in a
// field deployment because it would expose the device API key.
const char* TLS_ROOT_CA = R"HEATSAFE_CA(
-----BEGIN CERTIFICATE-----
MIIFVzCCAz+gAwIBAgINAgPlk28xsBNJiGuiFzANBgkqhkiG9w0BAQwFADBHMQsw
CQYDVQQGEwJVUzEiMCAGA1UEChMZR29vZ2xlIFRydXN0IFNlcnZpY2VzIExMQzEU
MBIGA1UEAxMLR1RTIFJvb3QgUjEwHhcNMTYwNjIyMDAwMDAwWhcNMzYwNjIyMDAw
MDAwWjBHMQswCQYDVQQGEwJVUzEiMCAGA1UEChMZR29vZ2xlIFRydXN0IFNlcnZp
Y2VzIExMQzEUMBIGA1UEAxMLR1RTIFJvb3QgUjEwggIiMA0GCSqGSIb3DQEBAQUA
A4ICDwAwggIKAoICAQC2EQKLHuOhd5s73L+UPreVp0A8of2C+X0yBoJx9vaMf/vo
27xqLpeXo4xL+Sv2sfnOhB2x+cWX3u+58qPpvBKJXqeqUqv4IyfLpLGcY9vXmX7w
Cl7raKb0xlpHDU0QM+NOsROjyBhsS+z8CZDfnWQpJSMHobTSPS5g4M/SCYe7zUjw
TcLCeoiKu7rPWRnWr4+wB7CeMfGCwcDfLqZtbBkOtdh+JhpFAz2weaSUKK0Pfybl
qAj+lug8aJRT7oM6iCsVlgmy4HqMLnXWnOunVmSPlk9orj2XwoSPwLxAwAtcvfaH
szVsrBhQf4TgTM2S0yDpM7xSma8ytSmzJSq0SPly4cpk9+aCEI3oncKKiPo4Zor8
Y/kB+Xj9e1x3+naH+uzfsQ55lVe0vSbv1gHR6xYKu44LtcXFilWr06zqkUspzBmk
MiVOKvFlRNACzqrOSbTqn3yDsEB750Orp2yjj32JgfpMpf/VjsPOS+C12LOORc92
wO1AK/1TD7Cn1TsNsYqiA94xrcx36m97PtbfkSIS5r762DL8EGMUUXLeXdYWk70p
aDPvOmbsB4om3xPXV2V4J95eSRQAogB/mqghtqmxlbCluQ0WEdrHbEg8QOB+DVrN
VjzRlwW5y0vtOUucxD/SVRNuJLDWcfr0wbrM7Rv1/oFB2ACYPTrIrnqYNxgFlQID
AQABo0IwQDAOBgNVHQ8BAf8EBAMCAYYwDwYDVR0TAQH/BAUwAwEB/zAdBgNVHQ4E
FgQU5K8rJnEaK0gnhS9SZizv8IkTcT4wDQYJKoZIhvcNAQEMBQADggIBAJ+qQibb
C5u+/x6Wki4+omVKapi6Ist9wTrYggoGxval3sBOh2Z5ofmmWJyq+bXmYOfg6LEe
QkEzCzc9zolwFcq1JKjPa7XSQCGYzyI0zzvFIoTgxQ6KfF2I5DUkzps+GlQebtuy
h6f88/qBVRRiClmpIgUxPoLW7ttXNLwzldMXG+gnoot7TiYaelpkttGsN/H9oPM4
7HLwEXWdyzRSjeZ2axfG34arJ45JK3VmgRAhpuo+9K4l/3wV3s6MJT/KYnAK9y8J
ZgfIPxz88NtFMN9iiMG1D53Dn0reWVlHxYciNuaCp+0KueIHoI17eko8cdLiA6Ef
MgfdG+RCzgwARWGAtQsgWSl4vflVy2PFPEz0tv/bal8xa5meLMFrUKTX5hgUvYU/
Z6tGn6D/Qqc6f1zLXbBwHSs09dR2CQzreExZBfMzQsNhFRAbd03OIozUhfJFfbdT
6u9AWpQKXCBfTkBdYiJ23//OYb2MI3jSNwLgjt7RETeJ9r/tSQdirpLsQBqvFAnZ
0E6yove+7u7Y/9waLd64NnHi/Hm3lCXRSHNboTXns5lndcEZOitHTtNCjv0xyBZm
2tIMPNuzjsmhDYAPexZ3FL//2wmUspO8IFgV6dtxQ/PeEMMA3KgqlbbC1j+Qa3bb
bP6MvPJwNQzcmRk13NfIRmPVNnGuV/u3gm3c
-----END CERTIFICATE-----
)HEATSAFE_CA";

// Identity of this specific node — must be unique per physical device.
// These show up as-is on the dashboard (Nodes / Live / Heat map pages).
const char* NODE_ID   = "HS-01";
const char* NODE_NAME = "HEATSAFE HS-01";

// ESP32 supports 2.4 GHz Wi-Fi networks. Keep connection waits bounded so a
// missing network does not stall sensor sampling indefinitely.
const unsigned long WIFI_CONNECT_TIMEOUT_MS = 15000UL;
const unsigned long WIFI_SCAN_TIMEOUT_MS = 5000UL;
const unsigned long NETWORK_TIME_TIMEOUT_MS = 10000UL;

// Enter the surveyed WGS84 location of this device, then enable this flag.
// Unconfigured nodes report telemetry but do not appear as invented map pins.
const bool NODE_LOCATION_CONFIGURED = true;
const float NODE_LAT = 7.4538;
const float NODE_LNG = 125.8175;

// Boot fallback. Updated through a validated response to the next report.
// Deliberately not persisted to flash: reconnect to synchronize after reboot.
unsigned long sampleIntervalMs = 30UL * 1000UL;

// ---------------------------------------------------------------
// PIN ASSIGNMENTS
// ---------------------------------------------------------------
const int PIN_RGB_RED       = 4;
const int PIN_RGB_GREEN     = 25;
const int PIN_RGB_BLUE      = 18;
const int PIN_BUZZER        = 19; // active piezo buzzer
const int PIN_BATTERY_ADC    = 34; // ADC1_CH6 — voltage divider off the 18650
const int PIN_CHARGE_STATUS  = 27; // CN3065 CHRG status pin (active-low charging)
const int PIN_LCD_RS         = 13;
const int PIN_LCD_ENABLE     = 14;
const int PIN_LCD_D4         = 26;
const int PIN_LCD_D5         = 32;
const int PIN_LCD_D6         = 33;
const int PIN_LCD_D7         = 23;

// 18650 voltage divider ratio: if using two equal resistors (e.g. 100k/100k)
// the ADC reads half the battery voltage. Adjust to match your divider.
const float BATTERY_DIVIDER_RATIO = 2.0f;
const float BATTERY_ADC_REF_V     = 3.3f;
const float BATTERY_MIN_V         = 3.3f; // ~0%
const float BATTERY_MAX_V         = 4.2f; // ~100%

Adafruit_BME280 bme; // I2C
LiquidCrystal lcd(PIN_LCD_RS, PIN_LCD_ENABLE, PIN_LCD_D4, PIN_LCD_D5, PIN_LCD_D6, PIN_LCD_D7);

unsigned long lastSampleAt = 0;
float lastValidTemperature = NAN;
float lastValidHumidity = NAN;
bool haveValidReading = false;
bool sensorReadingFault = true;
// Atomic command snapshot: bit 0 red heat alarm, bit 1 buzzer, bit 2 communication/sensor fault.
// On failure hold the last command; this is NOT autonomous offline heat detection.
std::atomic<unsigned int> indicatorState{4};
const unsigned long BUZZER_INTERMITTENT_MS = 400; // beep period for "extreme"

std::atomic<unsigned int> lastWiFiDisconnectReason{0};

void writeLcdLine(uint8_t row, const char* text) {
  lcd.setCursor(0, row);
  uint8_t column = 0;
  while (column < 16 && text[column] != '\0') {
    lcd.print(text[column++]);
  }
  while (column++ < 16) lcd.print(' ');
}

void updateLcd() {
  static unsigned long lastUpdateAt = 0;
  if (millis() - lastUpdateAt < 500) return;
  lastUpdateAt = millis();

  char line[17] = {};
  if (haveValidReading) {
    snprintf(line, sizeof(line), "T:%4.1fC RH:%2.0f%%",
             lastValidTemperature, lastValidHumidity);
  } else {
    snprintf(line, sizeof(line), "Sensor starting");
  }
  writeLcdLine(0, line);

  const unsigned int command = indicatorState.load();
  const bool heatAlarm = (command & 1U) != 0;
  const bool fault = (command & 4U) != 0 || WiFi.status() != WL_CONNECTED;
  const char* status = heatAlarm ? "HEAT ALARM" :
                       !haveValidReading || sensorReadingFault ? "SENSOR CHECK" :
                       fault ? "SYSTEM FAULT" : "SYSTEM READY";
  writeLcdLine(1, status);
}

void diagnoseHotspot() {
  Serial.printf("Looking for hotspot \"%s\" on 2.4 GHz...\n", WIFI_SSID);
  int count = WiFi.scanNetworks(true);
  const unsigned long startedAt = millis();
  while (count == WIFI_SCAN_RUNNING && millis() - startedAt < WIFI_SCAN_TIMEOUT_MS) {
    delay(50);
    count = WiFi.scanComplete();
  }
  bool found = false;
  for (int i = 0; i < count; ++i) {
    String ssid = WiFi.SSID(i);
    if (ssid == WIFI_SSID) {
      found = true;
      Serial.printf("Hotspot found: signal %ld dBm, channel %ld, security type %d.\n",
                    static_cast<long>(WiFi.RSSI(i)),
                    static_cast<long>(WiFi.channel(i)),
                    static_cast<int>(WiFi.encryptionType(i)));
    } else if (ssid.equalsIgnoreCase(WIFI_SSID)) {
      Serial.printf("Hotspot name capitalization differs: found \"%s\". Match WIFI_SSID exactly.\n", ssid.c_str());
    }
  }
  if (count >= 0 && !found) Serial.println("Configured hotspot not visible; check exact name, 2.4 GHz band, range, and hidden-network setting.");
  if (count < 0) Serial.println("Hotspot scan did not finish; attempting connection anyway.");
  if (count == WIFI_SCAN_RUNNING) esp_wifi_scan_stop();
  WiFi.scanDelete();
}

void connectWiFi() {
  WiFi.mode(WIFI_STA);

  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("Wi-Fi connected, IP: ");
    Serial.println(WiFi.localIP());
    return;
  }

  if (WIFI_SSID[0] == '\0' || WIFI_PASSWORD[0] == '\0' ||
      strcmp(WIFI_SSID, "YOUR_WIFI_SSID") == 0 ||
      strcmp(WIFI_PASSWORD, "YOUR_WIFI_PASSWORD") == 0) {
    Serial.println("Wi-Fi is not configured. Copy credentials.example.h to credentials.h and enter local values.");
    return;
  }

  // Stop any pending automatic attempt before replacing station configuration.
  WiFi.setAutoReconnect(false);
  WiFi.disconnect(false, false, 1000);
  delay(100);
  static bool scannedHotspot = false;
  if (!scannedHotspot) {
    diagnoseHotspot();
    scannedHotspot = true;
  }
  lastWiFiDisconnectReason.store(0);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  Serial.printf("Connecting to 2.4 GHz Wi-Fi \"%s\"", WIFI_SSID);
  const unsigned long startedAt = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - startedAt < WIFI_CONNECT_TIMEOUT_MS) {
    delay(250);
    Serial.print('.');
  }

  if (WiFi.status() == WL_CONNECTED) {
    WiFi.setAutoReconnect(true);
    Serial.print("\nWi-Fi connected, IP: ");
    Serial.println(WiFi.localIP());
  } else {
    Serial.printf("\nWi-Fi connection timed out (status %d); check 2.4 GHz coverage and credentials.\n",
                  WiFi.status());
    Serial.printf("Wi-Fi disconnect reason: %u.\n", lastWiFiDisconnectReason.load());
    WiFi.disconnect(false, false, 1000);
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
    // Red indicates heat alarm; blue blinks for a fault when no heat alarm is active.
    const bool heatAlarm = (command & 1U) != 0;
    const bool faultBlink = fault && !heatAlarm && (now / 1000UL) % 2UL;
    digitalWrite(PIN_RGB_RED, heatAlarm ? HIGH : LOW);
    digitalWrite(PIN_RGB_GREEN, LOW);
    digitalWrite(PIN_RGB_BLUE, faultBlink ? HIGH : LOW);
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
    sensorReadingFault = true;
    indicatorState.fetch_or(4);
    Serial.println("Invalid sensor reading; retaining last alarm command.");
    return;
  }
  lastValidTemperature = temperature;
  lastValidHumidity = humidity;
  haveValidReading = true;
  sensorReadingFault = false;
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
  String serverBaseUrl = SERVER_BASE_URL;
  while (serverBaseUrl.endsWith("/")) serverBaseUrl.remove(serverBaseUrl.length() - 1);
  String url = serverBaseUrl + "/api/sensors";
  if (strstr(SERVER_BASE_URL, "REPLACE_WITH") != nullptr ||
      SENSOR_API_KEY[0] == '\0' ||
      strstr(SENSOR_API_KEY, "REPLACE_WITH") != nullptr) {
    indicatorState.fetch_or(4);
    Serial.println("Sensor API key is not configured. Set HEATSAFE_SENSOR_API_KEY in credentials.h.");
    return;
  }

  WiFiClient plainClient;
  WiFiClientSecure secureClient;
  bool began = false;
  if (url.startsWith("https://")) {
    if (strstr(TLS_ROOT_CA, "REPLACE_WITH") != nullptr) {
      indicatorState.fetch_or(4);
      Serial.println("TLS root CA is not configured. Paste the server's trusted root CA into TLS_ROOT_CA; insecure TLS is disabled.");
      return;
    }
    if (time(nullptr) < 1704067200) {
      Serial.println("Synchronizing network time for HTTPS certificate validation...");
      configTime(0, 0, "pool.ntp.org", "time.google.com");
      const unsigned long startedAt = millis();
      while (time(nullptr) < 1704067200 && millis() - startedAt < NETWORK_TIME_TIMEOUT_MS) {
        delay(250);
      }
      if (time(nullptr) < 1704067200) {
        indicatorState.fetch_or(4);
        Serial.println("Network time unavailable; check internet access and DNS before HTTPS reporting.");
        return;
      }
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
    String errorBody = http.getString();
    if (errorBody.length() > 240) errorBody.remove(240);
    if (errorBody.length() > 0) Serial.printf("Server response: %s\n", errorBody.c_str());
    if (statusCode == 401 || statusCode == 403) {
      Serial.println("Check SENSOR_API_KEY and confirm its server registry entry authorizes this NODE_ID.");
    } else if (statusCode == 400) {
      Serial.println("Server rejected the telemetry payload; check sensor readings and node configuration.");
    }
  }

  http.end();
}

void setup() {
  Serial.begin(115200);
  delay(200);
  WiFi.onEvent([](WiFiEvent_t event, WiFiEventInfo_t info) {
    lastWiFiDisconnectReason.store(info.wifi_sta_disconnected.reason);
  }, ARDUINO_EVENT_WIFI_STA_DISCONNECTED);

  pinMode(PIN_RGB_RED, OUTPUT);
  pinMode(PIN_RGB_GREEN, OUTPUT);
  pinMode(PIN_RGB_BLUE, OUTPUT);
  pinMode(PIN_BUZZER, OUTPUT);
  pinMode(PIN_CHARGE_STATUS, INPUT_PULLUP);
  lcd.begin(16, 2);
  writeLcdLine(0, "HEATSAFE");
  writeLcdLine(1, "Starting...");
  digitalWrite(PIN_RGB_RED, LOW);
  digitalWrite(PIN_RGB_GREEN, LOW);
  digitalWrite(PIN_RGB_BLUE, LOW);
  digitalWrite(PIN_BUZZER, LOW);

  // Independent task preserves alarm cadence during blocking HTTP/TLS calls.
  if (xTaskCreate(indicatorTask, "indicators", 2048, nullptr, 2, nullptr) != pdPASS) {
    Serial.println("Cannot start indicator task; halting with blue fault indicator.");
    digitalWrite(PIN_RGB_BLUE, HIGH);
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
  updateLcd();
  if (millis() - lastSampleAt >= sampleIntervalMs) {
    sampleAndReport();
    lastSampleAt = millis();
  }

  delay(20); // keep the buzzer's intermittent timing responsive
}
