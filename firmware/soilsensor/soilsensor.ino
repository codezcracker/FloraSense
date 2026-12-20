// FloraSense moisture node (ESP8266): reads one analog soil-moisture probe
// and sends {device, moisture} to the server. Settings are in config.h.
// Copy config.example.h to config.h and edit it. Give every node its own DEVICE_ID.

#include <ESP8266WiFi.h>
#include <WiFiClientSecure.h>
#include <ESP8266HTTPClient.h>
#include "config.h"

const int SENSOR_PIN = A0;
const int STATUS_LED = D4;   // built-in blue LED (active-LOW)

WiFiClientSecure secureClient;
WiFiClient plainClient;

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
  snprintf(json, sizeof(json), "{\"device\":\"%s\",\"moisture\":%d}", DEVICE_ID, moisture);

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
  digitalWrite(STATUS_LED, HIGH);
  Serial.begin(115200);
  delay(1000);
  Serial.println("Booted - reading soil moisture...");
}

void loop() {
  connectWiFi();

  int raw;
  int moisture = readMoisture(raw);
  Serial.printf("Raw: %d | Moisture: %d%%\n", raw, moisture);
  sendToServer(moisture);

  // LED: fast blink = dry, on = medium, off = wet
  if (moisture < 30) {
    digitalWrite(STATUS_LED, LOW);  delay(150);
    digitalWrite(STATUS_LED, HIGH); delay(SEND_EVERY_MS - 150);
  } else if (moisture < 60) {
    digitalWrite(STATUS_LED, LOW);  delay(SEND_EVERY_MS);
  } else {
    digitalWrite(STATUS_LED, HIGH); delay(SEND_EVERY_MS);
  }
}
