// Copy this file to config.h and fill it in. config.h is git-ignored.
#pragma once

#define WIFI_SSID   "your-wifi-name"
#define WIFI_PASS   "your-wifi-password"

#define SERVER_URL  "https://florasense-1s7u.onrender.com/api/readings"
#define API_KEY     "change-me-soil-key"
// device id is derived automatically from the chip's MAC address (see deriveDeviceId() in the .ino)

#define SEND_EVERY_MS  5000

// This is the "Funduino red" resistive sensor, which reads the OPPOSITE way
// from a capacitive probe: raw goes UP as it gets wetter, not down.
// Confirmed live from this exact board on GPIO32:
//   dry air  -> raw 0 (flat, no circuit)
//   in soil  -> raw ~1391-1457
//   in water -> raw ~2111-2176
// map() handles this fine either way, so just plug in the real numbers.
#define DRY_VALUE  0
#define WET_VALUE  2170
