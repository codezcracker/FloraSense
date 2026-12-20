// Copy this file to config.h and fill it in. config.h is git-ignored.
#pragma once

#define WIFI_SSID   "your-wifi"
#define WIFI_PASS   "your-password"

#define SERVER_URL  "https://florasense-1s7u.onrender.com/api/readings"
#define API_KEY     "same-key-as-the-server"
#define DEVICE_ID   "moist-2"      // unique per node: moist-2, moist-3, ...

#define SEND_EVERY_MS  5000

// Calibrate each probe: raw value in dry air and in a glass of water.
#define DRY_VALUE  790
#define WET_VALUE  390
