// FloraSense: reads the RS485 soil sensor and sends the values to the server.
// Settings (WiFi, server, pins) are in config.h.

#include <WiFi.h>
#include <HTTPClient.h>
#include "config.h"

HTTPClient http;

// Modbus messages end with a 2-byte checksum. This calculates it.
uint16_t checksum(uint8_t *data, int length) {
  uint16_t crc = 0xFFFF;
  for (int i = 0; i < length; i++) {
    crc ^= data[i];
    for (int bit = 0; bit < 8; bit++) {
      if (crc & 1) crc = (crc >> 1) ^ 0xA001;
      else         crc = crc >> 1;
    }
  }
  return crc;
}

// Asks the sensor for its 9 values and puts them in v[0..8].
// Returns false if the sensor does not answer correctly.
bool readSensor(uint16_t v[9]) {
  uint8_t ask[8] = {0x01, 0x03, 0x00, 0x00, 0x00, 0x09, 0, 0};   // "send 9 values"
  uint16_t crc = checksum(ask, 6);
  ask[6] = crc & 0xFF;
  ask[7] = crc >> 8;

  while (Serial2.available()) Serial2.read();   // throw away old bytes
  digitalWrite(PIN_DE_RE, HIGH);                // switch to sending
  delay(2);
  Serial2.write(ask, 8);
  Serial2.flush();
  delay(2);
  digitalWrite(PIN_DE_RE, LOW);                 // switch to listening

  uint8_t reply[23];
  Serial2.setTimeout(800);
  if (Serial2.readBytes(reply, 23) != 23) return false;

  crc = checksum(reply, 21);
  if (reply[21] != (crc & 0xFF) || reply[22] != (crc >> 8)) return false;

  for (int i = 0; i < 9; i++) {
    v[i] = (reply[3 + i * 2] << 8) | reply[4 + i * 2];
  }
  return true;
}

void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;
  Serial.print("Connecting to WiFi");
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println(" connected");
}

void sendToServer(float moisture, float temp, uint16_t v[9]) {
  char json[200];
  snprintf(json, sizeof(json),
           "{\"device\":\"%s\",\"moisture\":%.1f,\"temp\":%.1f,\"ec\":%u,\"ph\":%.1f,"
           "\"n\":%u,\"p\":%u,\"k\":%u,\"salinity\":%u,\"tds\":%u}",
           DEVICE_ID, moisture, temp, v[2], v[3] / 10.0, v[4], v[5], v[6], v[7], v[8]);

  http.begin(SERVER_URL);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-api-key", API_KEY);
  int code = http.POST((uint8_t *)json, strlen(json));
  http.end();
  Serial.printf("Sent, server replied %d\n", code);
}

void setup() {
  Serial.begin(115200);
  Serial2.begin(4800, SERIAL_8N1, PIN_RO, PIN_DI);
  pinMode(PIN_DE_RE, OUTPUT);
  http.setReuse(true);   // keep the connection open so sending stays fast
}

void loop() {
  connectWiFi();

  uint16_t v[9];
  if (readSensor(v)) {
    float moisture = v[0] / 10.0;
    float temp = (int16_t)v[1] / 10.0;   // can be negative
    Serial.printf("Moisture %.1f%%  Temp %.1f C  EC %u  pH %.1f  N %u  P %u  K %u\n",
                  moisture, temp, v[2], v[3] / 10.0, v[4], v[5], v[6]);
    sendToServer(moisture, temp, v);
  } else {
    Serial.println("Sensor did not answer, check the wiring");
  }

  delay(SEND_EVERY_MS);
}
