// FloraSense moisture node (ESP32 DevKit V1): reads one analog soil-moisture probe
// and sends {device, moisture} to the server. Settings are in config.h.
// Give this node its own unique DEVICE_ID and recalibrate DRY_VALUE / WET_VALUE for ESP32 (12-bit ADC).

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include "config.h"

const int SENSOR_PIN = 32;   // GPIO32 (ADC1_CH4 - safe to use with Wi-Fi). Confirmed working wired here.
const int STATUS_LED = 2;    // built-in blue LED on ESP32 DevKit V1 (active-HIGH)

WiFiClientSecure secureClient;
WiFiClient plainClient;

// Stable device id: "FS-" + last 3 bytes of the chip's WiFi MAC, e.g. "FS-3A9F2C".
// Derived in hardware (not hand-typed), so it's always unique and never needs editing per node.
char deviceId[16];

void deriveDeviceId() {
  uint8_t mac[6];
  WiFi.macAddress(mac);
  snprintf(deviceId, sizeof(deviceId), "FS-%02X%02X%02X", mac[3], mac[4], mac[5]);
}

int readMoisture(int &raw) {
  raw = analogRead(SENSOR_PIN);
  return constrain(map(raw, DRY_VALUE, WET_VALUE, 0, 100), 0, 100);
}

void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;
  Serial.print("Connecting to WiFi");
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println(" connected");
}

void sendToServer(int moisture) {
  char json[80];
  snprintf(json, sizeof(json), "{\"device\":\"%s\",\"moisture\":%d}", deviceId, moisture);

  HTTPClient http;
  bool https = String(SERVER_URL).startsWith("https");
  if (https) {
    secureClient.setInsecure();   // skips certificate check (fine for a hobby sensor)
    http.begin(secureClient, SERVER_URL);
  } else {
    http.begin(plainClient, SERVER_URL);
  }
  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-api-key", API_KEY);
  int code = http.POST((uint8_t *)json, strlen(json));
  http.end();
  Serial.printf("Sent, server replied %d\n", code);
}

void setup() {
  pinMode(STATUS_LED, OUTPUT);
  digitalWrite(STATUS_LED, LOW);   // LOW = OFF on ESP32 DevKit V1
  Serial.begin(115200);
  delay(1000);
  WiFi.mode(WIFI_STA);
  deriveDeviceId();
  Serial.printf("Booted - device id %s - reading soil moisture...\n", deviceId);
}

void loop() {
  connectWiFi();

  int raw;
  int moisture = readMoisture(raw);
  Serial.printf("Raw: %d | Moisture: %d%%\n", raw, moisture);
  sendToServer(moisture);

  // LED (power-saving): double-flash = dry, single flash = medium, off = wet
  if (moisture < 30) {
    digitalWrite(STATUS_LED, HIGH); delay(100);
    digitalWrite(STATUS_LED, LOW);  delay(150);
    digitalWrite(STATUS_LED, HIGH); delay(100);
    digitalWrite(STATUS_LED, LOW);  delay(max(0L, (long)SEND_EVERY_MS - 350));
  } else if (moisture < 60) {
    digitalWrite(STATUS_LED, HIGH); delay(150);
    digitalWrite(STATUS_LED, LOW);  delay(max(0L, (long)SEND_EVERY_MS - 150));
  } else {
    digitalWrite(STATUS_LED, LOW);  delay(SEND_EVERY_MS);
  }
}