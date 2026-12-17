import express from "express";
import cors from "cors";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PORT    = process.env.PORT || 3001;
const API_KEY = process.env.API_KEY || "change-me-soil-key";
const MAX_KEEP = 5000;

const DATA_DIR  = path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "readings.jsonl");
fs.mkdirSync(DATA_DIR, { recursive: true });

// Load persisted readings on startup
let readings = [];
if (fs.existsSync(DATA_FILE)) {
  readings = fs.readFileSync(DATA_FILE, "utf8")
    .split("\n").filter(Boolean)
    .slice(-MAX_KEEP)
    .map(l => { try { return JSON.parse(l); } catch { return null; } })
    .filter(Boolean);
  console.log(`Loaded ${readings.length} stored readings.`);
}
let writesSinceTrim = 0;

// SSE subscribers
const sseClients = new Set();

function broadcast(reading) {
  const data = `data: ${JSON.stringify(reading)}\n\n`;
  for (const res of sseClients) {
    try { res.write(data); } catch { sseClients.delete(res); }
  }
}

const FIELDS = ["temp", "ec", "ph", "n", "p", "k", "salinity", "tds"];

const app = express();
app.use(cors());
app.use(express.json({ limit: "10kb" }));

// ---- ESP32 posts here ----
app.post("/api/readings", (req, res) => {
  if (req.get("x-api-key") !== API_KEY)
    return res.status(401).json({ error: "bad api key" });

  const body = req.body || {};
  const reading = { time: Date.now(), device: String(body.device || "soil-1") };
  for (const f of FIELDS) {
    const v = Number(body[f]);
    if (!Number.isFinite(v))
      return res.status(400).json({ error: `missing or invalid field: ${f}` });
    reading[f] = v;
  }

  // optional: older firmware does not send it
  if (Number.isFinite(body.moisture)) reading.moisture = body.moisture;

  readings.push(reading);
  if (readings.length > MAX_KEEP) readings.shift();

  fs.appendFile(DATA_FILE, JSON.stringify(reading) + "\n", () => {});
  if (++writesSinceTrim >= 1000) {
    writesSinceTrim = 0;
    fs.writeFile(DATA_FILE, readings.map(r => JSON.stringify(r)).join("\n") + "\n", () => {});
  }

  broadcast(reading);
  res.json({ ok: true });
});

// ---- Server-Sent Events: real-time push ----
app.get("/api/stream", (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  req.socket.setNoDelay(true);
  res.write("retry: 1000\n\n");
  res.flushHeaders();

  // send the latest reading immediately on connect
  const last = readings[readings.length - 1];
  if (last) res.write(`data: ${JSON.stringify(last)}\n\n`);

  // keepalive ping every 20s so Render doesn't close the idle connection
  const ping = setInterval(() => { try { res.write(": ping\n\n"); } catch {} }, 20000);

  sseClients.add(res);
  req.on("close", () => { sseClients.delete(res); clearInterval(ping); });
});

// ---- REST fallbacks ----
app.get("/api/latest", (req, res) => {
  res.json({ reading: readings[readings.length - 1] || null, serverTime: Date.now() });
});

app.get("/api/readings", (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit) || 200, 1), MAX_KEEP);
  res.json({ readings: readings.slice(-limit), serverTime: Date.now() });
});

app.get("/api/health", (req, res) => res.json({ ok: true, count: readings.length }));

// ---- Serve built React app ----
const DIST = path.join(__dirname, "..", "client", "dist");
if (fs.existsSync(DIST)) {
  app.use(express.static(DIST));
  app.get("*", (req, res) => res.sendFile(path.join(DIST, "index.html")));
}

app.listen(PORT, "0.0.0.0", () => {
  console.log(`FloraSense server listening on http://0.0.0.0:${PORT}`);
  if (API_KEY === "change-me-soil-key")
    console.log("WARNING: using default API key – set API_KEY env var.");
});
