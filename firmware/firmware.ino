// FloraSense: ESP32 + MAX485 + RS485 soil sensor (ZTS-3002-TR-ECTHNPKPH-N01).
// Reads the sensor over Modbus RTU and POSTs JSON to the server over WiFi.
// Board: "DOIT ESP32 DEVKIT V1", Serial Monitor 115200. Settings are in config.h.
// Wiring: sensor yellow -> A, blue -> B, brown -> 5V, black -> GND;
//         module VCC -> 3V3, GND -> GND.

#include <Arduino.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include "config.h"

constexpr int REG_COUNT = 9;                   // registers 0..8
constexpr int REPLY_LEN = 5 + REG_COUNT * 2;   // id, func, size, data, crc(2)

struct Reading {
  float moisture, temp, ph;                    // %, deg C, pH
  uint16_t ec, n, p, k, salinity, tds;         // uS/cm, mg/kg x3, mg/L x2
};

Reading latest;
bool haveReading = false;                      // true only if the last read succeeded

uint16_t crc16(const uint8_t *data, int len) {
  uint16_t crc = 0xFFFF;
  for (int i = 0; i < len; i++) {
    crc ^= data[i];
    for (int bit = 0; bit < 8; bit++) crc = (crc & 1) ? (crc >> 1) ^ 0xA001 : crc >> 1;
  }
  return crc;
}

// Asks the sensor for its 9 registers. Returns false on timeout or bad CRC.
bool readSensor(Reading &out) {
  uint8_t req[8] = {SENSOR_ID, 0x03, 0x00, 0x00, 0x00, REG_COUNT, 0, 0};
  uint16_t crc = crc16(req, 6);
  req[6] = crc & 0xFF;
  req[7] = crc >> 8;

  while (Serial2.available()) Serial2.read();
  digitalWrite(PIN_DE_RE, HIGH);               // transmit
  delay(2);
  Serial2.write(req, sizeof(req));
  Serial2.flush();
  delay(2);
  digitalWrite(PIN_DE_RE, LOW);                // receive

  uint8_t reply[REPLY_LEN];
  Serial2.setTimeout(800);
  if (Serial2.readBytes(reply, REPLY_LEN) != REPLY_LEN) return false;
  if (reply[0] != SENSOR_ID || reply[1] != 0x03) return false;

  crc = crc16(reply, REPLY_LEN - 2);
  if (reply[REPLY_LEN - 2] != (crc & 0xFF) || reply[REPLY_LEN - 1] != (crc >> 8)) return false;

  auto reg = [&](int i) { return (uint16_t)((reply[3 + i * 2] << 8) | reply[4 + i * 2]); };
  if (PRINT_RAW_REGISTERS) {
    for (int i = 0; i < REG_COUNT; i++) Serial.printf("reg%d=%u ", i, reg(i));
    Serial.println();
  }

  out.moisture = reg(0) / 10.0f;
  out.temp     = (int16_t)reg(1) / 10.0f;      // signed: can go below 0
  out.ec       = reg(2);
  out.ph       = reg(3) / 10.0f;
  out.n        = reg(4);
  out.p        = reg(5);
  out.k        = reg(6);
  out.salinity = reg(7);
  out.tds      = reg(8);
  return true;
}

void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;
  Serial.printf("Connecting to WiFi '%s'", WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  for (unsigned long t0 = millis(); WiFi.status() != WL_CONNECTED && millis() - t0 < 15000;) {
    delay(500);
    Serial.print(".");
  }
  if (WiFi.status() == WL_CONNECTED) Serial.printf("\nConnected, IP %s\n", WiFi.localIP().toString().c_str());
  else Serial.println("\nWiFi failed, will retry.");
}

bool sendReading(const Reading &r) {
  if (WiFi.status() != WL_CONNECTED) return false;

  char body[256];
  snprintf(body, sizeof(body),
           "{\"device\":\"%s\",\"moisture\":%.1f,\"temp\":%.1f,\"ec\":%u,\"ph\":%.1f,"
           "\"n\":%u,\"p\":%u,\"k\":%u,\"salinity\":%u,\"tds\":%u}",
           DEVICE_ID, r.moisture, r.temp, r.ec, r.ph, r.n, r.p, r.k, r.salinity, r.tds);

  // One connection is kept open: a new HTTPS handshake on every send costs 1-2 s.
  static HTTPClient http;
  static bool open = false;
  if (!open) {
    http.setReuse(true);
    http.setTimeout(5000);
    http.begin(SERVER_URL);
    http.addHeader("Content-Type", "application/json");
    http.addHeader("x-api-key", API_KEY);
    open = true;
  }
  int code = http.POST((uint8_t *)body, strlen(body));
  if (code < 0) { http.end(); open = false; }

  Serial.printf("POST -> %d\n", code);
  return code >= 200 && code < 300;
}

// True once every `period` ms; `last` remembers the previous time.
bool due(unsigned long &last, unsigned long period) {
  unsigned long now = millis();
  if (now - last < period) return false;
  last = now;
  return true;
}

void setup() {
  Serial.begin(115200);
  Serial2.begin(SENSOR_BAUD, SERIAL_8N1, PIN_RO, PIN_DI);
  pinMode(PIN_DE_RE, OUTPUT);
  digitalWrite(PIN_DE_RE, LOW);
  Serial.println("\nFloraSense starting");
  connectWiFi();
}

void loop() {
  static unsigned long lastRead = 0, lastSend = 0;

  if (due(lastRead, READ_EVERY_MS)) {
    haveReading = readSensor(latest);
    if (haveReading)
      Serial.printf("Moist %.1f%% | Temp %.1f C | EC %u | pH %.1f | N %u P %u K %u | Sal %u | TDS %u\n",
                    latest.moisture, latest.temp, latest.ec, latest.ph,
                    latest.n, latest.p, latest.k, latest.salinity, latest.tds);
    else
      Serial.println("Sensor read failed (no reply or CRC error)");
  }

  if (due(lastSend, SEND_EVERY_MS)) {
    connectWiFi();
    if (haveReading && !sendReading(latest)) Serial.println("Send failed, will retry");
  }
}
