import express from "express";
import cors from "cors";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createAuth } from "./auth.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PORT    = process.env.PORT || 3001;
const API_KEY = process.env.API_KEY || "change-me-soil-key";
const MAX_KEEP = 5000;

const DATA_DIR  = process.env.DATA_DIR || path.join(__dirname, "data");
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
  for (const client of sseClients) {
    if (!visibleTo(client.userId, reading.device)) continue;
    try { client.res.write(data); } catch { sseClients.delete(client); }
  }
}

const FIELDS = ["temp", "ec", "ph", "n", "p", "k", "salinity", "tds"];

const auth = createAuth(DATA_DIR);

const app = express();
app.set("trust proxy", 1); // Render terminates TLS and proxies over HTTP; trust X-Forwarded-Proto
app.use(cors({ origin: true, credentials: true }));
app.use(auth.attachUser);

// A device only shows up in the app once its owner has registered it — being
// unclaimed makes it discoverable (see /api/devices/unclaimed) but not visible.
const visibleTo = (userId, deviceId) => auth.isOwnedBy(deviceId, userId);

// ---- Accounts ----
app.post("/api/auth/register", express.json({ limit: "8kb" }), auth.register);
app.post("/api/auth/login", express.json({ limit: "8kb" }), auth.login);
app.post("/api/auth/logout", auth.logout);
app.get("/api/auth/me", auth.me);
app.get("/api/auth/google", auth.googleAuthStart);
app.get("/api/auth/google/callback", auth.googleAuthCallback);

// ---- Device claiming: a device must be registered to an account to be fully usable ----
app.post("/api/devices/claim", express.json({ limit: "1kb" }), auth.requireAuth, auth.claimDevice);
app.post("/api/devices/release", express.json({ limit: "1kb" }), auth.requireAuth, auth.releaseDevice);
app.get("/api/devices/mine", auth.requireAuth, auth.listMyDevices);
app.get("/api/devices/unclaimed", auth.requireAuth, (req, res) => {
  const seen = new Set(readings.map(r => r.device));
  res.json({ devices: [...seen].filter(id => !auth.isClaimed(id)) });
});

// ---- Garden designer plans (beds, plants, sensor spots), metres on a flat plan ----
// Registered before the global JSON parser so a big plan can use a larger body limit.
const PLAN_FILE = path.join(DATA_DIR, "plan.json");
const num = (v, lo, hi, d = 0) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const str = (v, n, d = "") => String(v ?? d).slice(0, n);
function cleanPlan(p) {
  const gardens = (Array.isArray(p?.gardens) ? p.gardens : []).slice(0, 10).map(g => {
    const w = num(g.w, 1, 200, 10), h = num(g.h, 1, 200, 6);
    const sensors = {};
    for (const [id, q] of Object.entries(g.sensors && typeof g.sensors === "object" ? g.sensors : {}).slice(0, 50))
      sensors[str(id, 32)] = { x: num(q?.x, 0, w), y: num(q?.y, 0, h) };
    return {
      id: str(g.id, 20), name: str(g.name, 40, "Garden"), w, h,
      beds: (Array.isArray(g.beds) ? g.beds : []).slice(0, 150).map(b => ({
        id: str(b.id, 20), name: str(b.name, 40, "Bed"), x: num(b.x, 0, w), y: num(b.y, 0, h), w: num(b.w, 0.1, w, 1), h: num(b.h, 0.1, h, 1), ...(b.shape === "round" ? { shape: "round" } : {}),
      })),
      plants: (Array.isArray(g.plants) ? g.plants : []).slice(0, 4000).map(q => ({
        id: str(q.id, 20), type: str(q.type, 24), x: num(q.x, 0, w), y: num(q.y, 0, h), s: num(q.s, 0.05, 20, 0.5),
      })),
      sensors,
      shape: str(g.shape, 12, "rect"),
      ...(Array.isArray(g.outline) && g.outline.length >= 3
        ? { outline: g.outline.slice(0, 300).map(q => [num(q?.[0], 0, w), num(q?.[1], 0, h)]) } : {}),
      ...(Number.isFinite(+g.geo?.lat) && Number.isFinite(+g.geo?.lng) && Math.abs(g.geo.lat) <= 85 && Math.abs(g.geo.lng) <= 180
        ? { geo: { lat: +g.geo.lat, lng: +g.geo.lng } } : {}),
    };
  });
  return { gardens, current: str(p?.current, 20) };
}
app.get("/api/plan", (req, res) => {
  try { res.json(JSON.parse(fs.readFileSync(PLAN_FILE, "utf8"))); }
  catch { res.json({ gardens: [], current: "" }); }
});
app.put("/api/plan", express.json({ limit: "512kb" }), (req, res) => {
  const plan = cleanPlan(req.body);
  fs.writeFile(PLAN_FILE, JSON.stringify(plan), () => {});
  res.json({ ok: true });
});

app.use(express.json({ limit: "64kb" }));

// ---- ESP32 posts here ----
app.post("/api/readings", (req, res) => {
  if (req.get("x-api-key") !== API_KEY)
    return res.status(401).json({ error: "bad api key" });

  const body = req.body || {};
  const reading = { time: Date.now(), device: String(body.device || "soil-1").slice(0, 32) };
  const full = FIELDS.filter(f => body[f] !== undefined);

  // A moisture-only node sends just {device, moisture}.
  // Anything that sends sensor fields must send all of them.
  if (full.length === 0 && !Number.isFinite(Number(body.moisture)))
    return res.status(400).json({ error: "send moisture, or the full set of fields" });
  for (const f of full.length ? FIELDS : []) {
    const v = Number(body[f]);
    if (body[f] === null || !Number.isFinite(v))
      return res.status(400).json({ error: `missing or invalid field: ${f}` });
    reading[f] = v;
  }

  if (body.moisture !== undefined) {
    const m = Number(body.moisture);
    if (!Number.isFinite(m)) return res.status(400).json({ error: "invalid field: moisture" });
    reading.moisture = m;
  }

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
app.get("/api/stream", auth.requireAuth, (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  req.socket.setNoDelay(true);
  res.write("retry: 1000\n\n");
  res.flushHeaders();

  // send the latest visible reading immediately on connect
  const last = [...readings].reverse().find(r => visibleTo(req.userId, r.device));
  if (last) res.write(`data: ${JSON.stringify(last)}\n\n`);

  // keepalive ping every 20s so Render doesn't close the idle connection
  const ping = setInterval(() => { try { res.write(": ping\n\n"); } catch {} }, 20000);

  const client = { res, userId: req.userId };
  sseClients.add(client);
  req.on("close", () => { sseClients.delete(client); clearInterval(ping); });
});

// ---- REST fallbacks ----
app.get("/api/latest", auth.requireAuth, (req, res) => {
  const last = [...readings].reverse().find(r => visibleTo(req.userId, r.device));
  res.json({ reading: last || null, serverTime: Date.now() });
});

app.get("/api/readings", auth.requireAuth, (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit) || 200, 1), MAX_KEEP);
  res.json({ readings: readings.filter(r => visibleTo(req.userId, r.device)).slice(-limit), serverTime: Date.now() });
});

app.get("/api/health", (req, res) => res.json({ ok: true, count: readings.length }));

// ---- Sensor map layout: map view + where each sensor sits (lat/lng) ----
const LAYOUT_FILE = path.join(DATA_DIR, "layout.json");
const emptyLayout = { center: null, zoom: null, pos: {}, areas: [] };
app.get("/api/layout", (req, res) => {
  try { res.json(JSON.parse(fs.readFileSync(LAYOUT_FILE, "utf8"))); }
  catch { res.json(emptyLayout); }
});
app.put("/api/layout", (req, res) => {
  const { center, zoom, pos, areas } = req.body || {};
  if (!pos || typeof pos !== "object") return res.status(400).json({ error: "bad layout" });
  const ok = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  const clean = {};
  for (const [id, p] of Object.entries(pos).slice(0, 50)) {
    const lat = Number(p?.lat), lng = Number(p?.lng);
    if (ok(lat, lng)) clean[id.slice(0, 32)] = { lat, lng };
  }
  const c = Array.isArray(center) && ok(Number(center[0]), Number(center[1])) ? [Number(center[0]), Number(center[1])] : null;
  const z = Number.isFinite(Number(zoom)) ? Math.min(22, Math.max(1, Number(zoom))) : null;
  const cleanAreas = [];
  for (const a of (Array.isArray(areas) ? areas : []).slice(0, 30)) {
    const pts = (Array.isArray(a?.pts) ? a.pts : []).slice(0, 100)
      .map(q => [Number(q?.[0]), Number(q?.[1])]).filter(q => ok(q[0], q[1]));
    if (pts.length >= 3) cleanAreas.push({ id: String(a.id).slice(0, 20), name: String(a.name ?? "Area").slice(0, 40), pts });
  }
  fs.writeFile(LAYOUT_FILE, JSON.stringify({ center: c, zoom: z, pos: clean, areas: cleanAreas }), () => {});
  res.json({ ok: true });
});

// ---- Custom sensor names: system device id (e.g. FS-3A9F2C) -> user-chosen label ----
const LABELS_FILE = path.join(DATA_DIR, "labels.json");
app.get("/api/labels", (req, res) => {
  try { res.json(JSON.parse(fs.readFileSync(LABELS_FILE, "utf8"))); }
  catch { res.json({}); }
});
app.put("/api/labels", (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const clean = {};
  for (const [id, name] of Object.entries(body).slice(0, 200))
    if (typeof name === "string" && name.trim()) clean[String(id).slice(0, 32)] = name.trim().slice(0, 40);
  fs.writeFile(LABELS_FILE, JSON.stringify(clean), () => {});
  res.json({ ok: true });
});

// ---- Appearance settings: synced per account, so a theme change follows you across devices ----
const SETTINGS_FILE = path.join(DATA_DIR, "settings.json");
const loadAllSettings = () => { try { return JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8")); } catch { return {}; } };
app.get("/api/settings", auth.requireAuth, (req, res) => {
  res.json(loadAllSettings()[req.userId] ?? {});
});
app.put("/api/settings", auth.requireAuth, (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const all = loadAllSettings();
  all[req.userId] = body;
  fs.writeFile(SETTINGS_FILE, JSON.stringify(all), () => {});
  res.json({ ok: true });
});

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
  if (!process.env.SESSION_SECRET)
    console.log("WARNING: using default session secret – set SESSION_SECRET env var.");
});
