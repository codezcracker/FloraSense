import express from "express";
import cors from "cors";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PORT = process.env.PORT || 3001;
const API_KEY = process.env.API_KEY || "change-me-soil-key";
const MAX_KEEP = 5000; // readings kept in memory and on disk

const DATA_DIR = path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "readings.jsonl");
fs.mkdirSync(DATA_DIR, { recursive: true });

// ---- load previous readings (last MAX_KEEP lines) ----
let readings = [];
if (fs.existsSync(DATA_FILE)) {
  const lines = fs.readFileSync(DATA_FILE, "utf8").split("\n").filter(Boolean);
  readings = lines
    .slice(-MAX_KEEP)
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}
let writesSinceTrim = 0;

const FIELDS = ["temp", "ec", "ph", "n", "p", "k", "salinity", "tds"];

const app = express();
app.use(cors());
app.use(express.json({ limit: "10kb" }));

// ---- ESP32 posts here ----
app.post("/api/readings", (req, res) => {
  if (req.get("x-api-key") !== API_KEY) {
    return res.status(401).json({ error: "bad api key" });
  }
  const body = req.body || {};
  const reading = { time: Date.now(), device: String(body.device || "soil-1") };
  for (const f of FIELDS) {
    const v = Number(body[f]);
    if (!Number.isFinite(v)) {
      return res.status(400).json({ error: `missing or invalid field: ${f}` });
    }
    reading[f] = v;
  }

  readings.push(reading);
  if (readings.length > MAX_KEEP) readings.shift();
  fs.appendFile(DATA_FILE, JSON.stringify(reading) + "\n", () => {});

  // keep the file from growing forever
  if (++writesSinceTrim >= 1000) {
    writesSinceTrim = 0;
    fs.writeFile(DATA_FILE, readings.map((r) => JSON.stringify(r)).join("\n") + "\n", () => {});
  }
  res.json({ ok: true });
});

// ---- dashboard reads from here ----
app.get("/api/latest", (req, res) => {
  const last = readings[readings.length - 1] || null;
  res.json({ reading: last, serverTime: Date.now() });
});

app.get("/api/readings", (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit) || 200, 1), MAX_KEEP);
  res.json({ readings: readings.slice(-limit), serverTime: Date.now() });
});

app.get("/api/health", (req, res) => res.json({ ok: true, count: readings.length }));

// ---- serve the built React app if it exists ----
const DIST = path.join(__dirname, "..", "client", "dist");
if (fs.existsSync(DIST)) {
  app.use(express.static(DIST));
  app.get("*", (req, res) => res.sendFile(path.join(DIST, "index.html")));
}

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Soil monitor server on http://0.0.0.0:${PORT}`);
  if (API_KEY === "change-me-soil-key") {
    console.log("Warning: using the default API key. Set API_KEY before exposing this online.");
  }
});
