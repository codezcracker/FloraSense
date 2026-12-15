// ESP32 DevKit V1 + MAX485 module + RS485 soil sensor (ZTS-3002-TR-ECTHNPKPH-N01)
// Reads the sensor over Modbus RTU and POSTs JSON to your server over WiFi.
//
// Board: "DOIT ESP32 DEVKIT V1"   Serial Monitor: 115200 baud
//
// Wiring: module RO -> GPIO16, DI -> GPIO17, DE+RE (joined) -> GPIO4,
//         VCC -> 3V3, GND -> GND. Sensor yellow -> A, blue -> B,
//         brown -> VIN (5V), black -> GND.

#include <Arduino.h>
#include <WiFi.h>
#include <HTTPClient.h>

// ======== EDIT THESE ========
const char* WIFI_SSID = "YOUR_WIFI_SSID";   // ← replace with your 2.4 GHz SSID
const char* WIFI_PASS = "YOUR_WIFI_PASS";   // ← replace with your WiFi password

// Your server address. For a server on your computer use its LAN IP,
// for example "http://192.168.1.50:3001/api/readings"
const char* SERVER_URL = "https://YOUR_RENDER_APP.onrender.com/api/readings";  // ← your Render URL
const char* API_KEY    = "change-me-soil-key";   // must match the server's API_KEY
const char* DEVICE_ID  = "soil-1";
// ============================

#define RXD2   16   // module RO
#define TXD2   17   // module DI
#define DE_RE  4    // module DE + RE joined

const uint8_t  SLAVE_ID  = 0x01;
const long     BAUD      = 4800;
const uint16_t REG_COUNT = 9;                  // registers 0..8
const int      REPLY_LEN = 5 + REG_COUNT * 2;  // 23 bytes

const unsigned long READ_EVERY_MS = 2000;      // read the sensor
const unsigned long SEND_EVERY_MS = 10000;     // send to the server

struct Reading {
  float temp;        // deg C
  uint16_t ec;       // uS/cm
  float ph;
  uint16_t n, p, k;  // mg/kg
  uint16_t salinity; // mg/L
  uint16_t tds;      // mg/L
  bool valid;
};

Reading latest = {0, 0, 0, 0, 0, 0, 0, 0, false};

uint16_t crc16(const uint8_t *b, int n) {
  uint16_t c = 0xFFFF;
  for (int i = 0; i < n; i++) {
    c ^= b[i];
    for (int j = 0; j < 8; j++)
      c = (c & 1) ? (c >> 1) ^ 0xA001 : c >> 1;
  }
  return c;
}

bool readSensor(Reading &out) {
  uint8_t req[8] = {SLAVE_ID, 0x03, 0x00, 0x00,
                    (uint8_t)(REG_COUNT >> 8), (uint8_t)(REG_COUNT & 0xFF), 0, 0};
  uint16_t c = crc16(req, 6);
  req[6] = c & 0xFF;
  req[7] = c >> 8;

  while (Serial2.available()) Serial2.read();   // clear old bytes

  digitalWrite(DE_RE, HIGH);                    // transmit
  delay(2);
  Serial2.write(req, 8);
  Serial2.flush();
  delay(2);
  digitalWrite(DE_RE, LOW);                     // receive

  uint8_t r[REPLY_LEN];
  Serial2.setTimeout(800);
  int n = Serial2.readBytes(r, REPLY_LEN);
  if (n != REPLY_LEN || r[0] != SLAVE_ID || r[1] != 0x03) return false;

  uint16_t crc = crc16(r, REPLY_LEN - 2);
  if (r[REPLY_LEN - 2] != (crc & 0xFF) || r[REPLY_LEN - 1] != (crc >> 8)) return false;

  auto v = [&](int i) { return (uint16_t)((r[3 + i * 2] << 8) | r[4 + i * 2]); };
  out.temp     = (int16_t)v(1) / 10.0f;
  out.ec       = v(2);
  out.ph       = v(3) / 10.0f;
  out.n        = v(4);
  out.p        = v(5);
  out.k        = v(6);
  out.salinity = v(7);
  out.tds      = v(8);
  out.valid    = true;
  return true;
}

void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;
  Serial.printf("Connecting to WiFi '%s'", WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  unsigned long t0 = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t0 < 15000) {
    delay(500);
    Serial.print(".");
  }
  if (WiFi.status() == WL_CONNECTED)
    Serial.printf("\nConnected. IP: %s\n", WiFi.localIP().toString().c_str());
  else
    Serial.println("\nWiFi failed, will retry.");
}

bool sendReading(const Reading &r) {
  if (WiFi.status() != WL_CONNECTED) return false;

  char body[256];
  snprintf(body, sizeof(body),
           "{\"device\":\"%s\",\"temp\":%.1f,\"ec\":%u,\"ph\":%.1f,"
           "\"n\":%u,\"p\":%u,\"k\":%u,\"salinity\":%u,\"tds\":%u}",
           DEVICE_ID, r.temp, r.ec, r.ph, r.n, r.p, r.k, r.salinity, r.tds);

  HTTPClient http;
  http.setTimeout(5000);
  http.begin(SERVER_URL);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-api-key", API_KEY);
  int code = http.POST((uint8_t*)body, strlen(body));
  http.end();

  Serial.printf("POST -> %d\n", code);
  return code >= 200 && code < 300;
}

void setup() {
  Serial.begin(115200);
  Serial2.begin(BAUD, SERIAL_8N1, RXD2, TXD2);
  pinMode(DE_RE, OUTPUT);
  digitalWrite(DE_RE, LOW);
  Serial.println("\nSoil monitor starting");
  connectWiFi();
}

void loop() {
  static unsigned long lastRead = 0, lastSend = 0;
  unsigned long now = millis();

  if (now - lastRead >= READ_EVERY_MS) {
    lastRead = now;
    Reading r;
    if (readSensor(r)) {
      latest = r;
      Serial.printf("Temp %.1f C | EC %u | pH %.1f | N %u P %u K %u | Sal %u | TDS %u\n",
                    r.temp, r.ec, r.ph, r.n, r.p, r.k, r.salinity, r.tds);
    } else {
      Serial.println("Sensor read failed (no reply / CRC error)");
    }
  }

  if (now - lastSend >= SEND_EVERY_MS) {
    lastSend = now;
    connectWiFi();
    if (latest.valid) {
      if (!sendReading(latest)) Serial.println("Send failed, will retry next cycle");
    }
  }
}