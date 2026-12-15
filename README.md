# Soil monitor

ESP32 + RS485 soil sensor -> WiFi -> Node server -> React dashboard.

```
esp32/soil_sensor/soil_sensor.ino   Arduino sketch (upload to the ESP32)
server/                             Node + Express API (receives and stores data)
client/                             React (Vite) dashboard
```

## 1. Run the server and dashboard on your computer

Needs Node.js 18 or newer (https://nodejs.org).

```bash
cd client
npm install
npm run build        # builds the dashboard into client/dist

cd ../server
npm install
API_KEY=my-secret-key npm start      # Windows PowerShell: $env:API_KEY="my-secret-key"; npm start
```

Open http://localhost:3001 on your computer. The server also serves the dashboard,
so other devices on your WiFi can open http://YOUR-COMPUTER-IP:3001 (for example from your phone).

To find your computer's IP: macOS `ipconfig getifaddr en0`, Windows `ipconfig`, Linux `hostname -I`.
If other devices cannot connect, allow port 3001 in your computer's firewall.

### Developing the dashboard
Run the server as above, then in another terminal:
```bash
cd client
npm run dev          # http://localhost:5173, proxies /api to the server
```

## 2. Upload the ESP32 sketch

Open `esp32/soil_sensor/soil_sensor.ino` in the Arduino IDE (board: DOIT ESP32 DEVKIT V1) and edit:

- `WIFI_SSID` and `WIFI_PASS` - your 2.4 GHz WiFi (the ESP32 does not support 5 GHz)
- `SERVER_URL` - `http://YOUR-COMPUTER-IP:3001/api/readings`
- `API_KEY` - the same value you gave the server

Upload, open Serial Monitor at 115200 baud. You should see sensor readings and `POST -> 200`.
The ESP32 reads every 2 seconds and sends every 10 seconds.

## 3. Using it away from home (optional)

Deploy the `server` folder (with the built `client/dist` next to it) to any Node host
(Render, Railway, Fly.io, a VPS). Then set `SERVER_URL` in the sketch to the public address.
For an https address the sketch needs `WiFiClientSecure`; ask for that change if you go this way.
Always set a strong `API_KEY` before exposing the server online.

## API

| Method | Path | Notes |
|---|---|---|
| POST | /api/readings | Header `x-api-key`. JSON body: device, temp, ec, ph, n, p, k, salinity, tds |
| GET | /api/latest | Newest reading |
| GET | /api/readings?limit=200 | Recent history (max 5000) |
| GET | /api/health | Basic status |

Readings are stored in `server/data/readings.jsonl` (the latest 5000 are kept).

## Notes
- This sensor model does not report moisture, so the dashboard does not show it.
- pH, N, P and K are only meaningful when the probes are in wet soil; the dashboard shows a dash and a notice when EC is 0.
- GET endpoints are open to anyone who can reach the server. Keep it on your local network unless you add login.
