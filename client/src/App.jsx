import { useEffect, useState, useRef, useMemo, lazy, Suspense } from "react";
import {
  AreaChart, Area, XAxis, YAxis, Tooltip,
  CartesianGrid, ResponsiveContainer, ReferenceArea, ReferenceDot,
} from "recharts";

import HoloView from "./HoloView.jsx";
import GardenMap from "./GardenMap.jsx";

const ARView = lazy(() => import("./ARView.jsx"));

// Add a new design here and it shows up in the Visuals menu
const DESIGNS = [
  { id: "classic", name: "Classic Dashboard", desc: "Glass cards and live charts" },
  { id: "holo",    name: "Holo HUD",          desc: "Sci-fi bio-scanner, Jarvis style" },
];

const MAX_HISTORY    = 2000;
const WINDOWS = [["1m", 60], ["5m", 300], ["15m", 900], ["1h", 3600]];
const GAP_MS = 10000; // a longer silence is drawn as a break in the line
const SPARK_W = 340, SPARK_H = 50, SPARK_MS = 300000;
const OK_RANGE = { ph: [5.5, 7.0], temp: [15, 32] };
const OFFLINE_AFTER  = 8000; // 8 s — ESP32 sends every 2 s

const METRICS = [
  { key: "moisture", label: "Moisture",    unit: "%",     digits: 1, color: "#38bdf8" },
  { key: "temp",     label: "Temp",        unit: "°C",    digits: 1, color: "#5b9bd5" },
  { key: "ec",       label: "EC",          unit: "µS/cm", digits: 0, color: "#e09244" },
  { key: "ph",       label: "pH",          unit: "",      digits: 1, color: "#e8c44a" },
  { key: "n",        label: "N",           unit: "mg/kg", digits: 0, color: "#5cbc7a" },
  { key: "p",        label: "P",           unit: "mg/kg", digits: 0, color: "#a78bfa" },
  { key: "k",        label: "K",           unit: "mg/kg", digits: 0, color: "#fb923c" },
  { key: "salinity", label: "Salinity",    unit: "mg/L",  digits: 0, color: "#38bdf8" },
  { key: "tds",      label: "TDS",         unit: "mg/L",  digits: 0, color: "#f472b6" },
];

function ago(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60)   return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  return `${Math.round(s / 3600)}h ago`;
}
function fmt(ms) {
  return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}
function health(r) {
  if (!r) return { label: "No data", color: "var(--muted)" };
  if (r.ec === 0) return { label: "Dry / Check probes", color: "var(--amber)" };
  if (r.ph >= 5.5 && r.ph <= 7.0 && r.temp >= 15 && r.temp <= 32)
    return { label: "Healthy ✓", color: "var(--green)" };
  return { label: "Needs attention", color: "var(--amber)" };
}

export default function App() {
  const [history, setHistory] = useState([]);
  const [latest,  setLatest]  = useState(null);
  const [metric,  setMetric]  = useState("ec");
  const [win,     setWin]     = useState(300);
  const [now,     setNow]     = useState(Date.now());
  const [ready,   setReady]   = useState(false);
  const [view,    setView]    = useState(() => {
    const saved = localStorage.getItem("fs-view");
    return DESIGNS.some(d => d.id === saved) ? saved : "classic";
  });
  const [menu,    setMenu]    = useState(false);
  const pickView = id => { setView(id); setMenu(false); localStorage.setItem("fs-view", id); };
  const [arMode,  setArMode]  = useState(false);
  const [page,    setPage]    = useState("dash");   // "dash" | "map"
  const esRef       = useRef(null);

  // tick every second so "ago" text and online/offline status update live
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // SSE connection — real-time push from server the moment ESP32 posts
  useEffect(() => {
    const es = new EventSource("/api/stream");
    esRef.current = es;

    es.onopen = () => setReady(true);
    es.onmessage = (e) => {
      try {
        const reading = JSON.parse(e.data);
        // moisture-only nodes must not replace the main sensor's full reading
        if (reading.ec != null) setLatest(reading);
        setHistory(prev => {
          const next = [...prev, reading];
          return next.length > MAX_HISTORY ? next.slice(-MAX_HISTORY) : next;
        });
      } catch {}
    };

    return () => es.close();
  }, []);

  // initial history
  useEffect(() => {
    fetch(`/api/readings?limit=${MAX_HISTORY}`)
      .then(r => r.json())
      .then(d => {
        const rows = d.readings || [];
        setHistory(prev => {
          const seen = new Set(rows.map(r => r.time));
          return [...rows, ...prev.filter(r => !seen.has(r.time))].slice(-MAX_HISTORY);
        });
        setLatest(prev => prev ?? [...rows].reverse().find(r => r.ec != null) ?? null);
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  // readings from the main (full) sensor only; moisture nodes have their own dots on the map
  const mainHistory = useMemo(() => history.filter(r => r.ec != null), [history]);
  // newest reading of every device that reports moisture
  const sensors = useMemo(() => {
    const byDevice = {};
    for (const r of history) if (r.moisture != null) byDevice[r.device] = r;
    return Object.values(byDevice).map(r => ({ id: r.device, moisture: r.moisture, time: r.time }));
  }, [history]);
  // every device that has ever reported, with its newest reading
  const devices = useMemo(() => {
    const by = {};
    for (const r of history) {
      const d = by[r.device] ?? (by[r.device] = { id: r.device, full: false });
      if (r.ec != null) d.full = true;
      d.time = r.time; d.moisture = r.moisture;
    }
    return Object.values(by).sort((a, b) => b.full - a.full || a.id.localeCompare(b.id));
  }, [history]);
  const devOnline = d => now - d.time < (d.full ? OFFLINE_AFTER : OFFLINE_AFTER * 2);
  const onlineCount = devices.filter(devOnline).length;
  const allOnline = devices.length > 0 && onlineCount === devices.length;
  const liveSensors = sensors.filter(s => now - s.time < OFFLINE_AFTER * 2);
  const garden = liveSensors.length
    ? liveSensors.reduce((a, s) => a + s.moisture, 0) / liveSensors.length : null;

  const h      = health(latest);
  const age    = latest ? now - latest.time : null;
  const online = latest != null && age < OFFLINE_AFTER;
  const dry    = latest && latest.ec === 0;

  function v(key, digits = 0) {
    if (!latest || latest[key] == null) return "–";
    if (dry && ["ph", "n", "p", "k", "salinity", "tds"].includes(key)) return "–";
    return latest[key].toFixed(digits);
  }

  const sel       = METRICS.find(m => m.key === metric);
  const from = now - win * 1000;
  const chartData = [];
  const values = [];
  mainHistory.forEach(r => {
    if (r.time < from || r[metric] == null) return;
    const prev = chartData[chartData.length - 1];
    if (prev && r.time - prev.time > GAP_MS) chartData.push({ time: prev.time + 1, value: null });
    chartData.push({ time: r.time, value: r[metric] });
    values.push(r[metric]);
  });
  const stat = values.length ? {
    min: Math.min(...values),
    max: Math.max(...values),
    avg: values.reduce((a, b) => a + b, 0) / values.length,
    change: values[values.length - 1] - values[0],
  } : null;
  const band = OK_RANGE[metric];
  const lastPoint = latest && latest[metric] != null ? { x: latest.time, y: latest[metric] } : null
  const state = allOnline ? "on" : onlineCount > 0 ? "part" : devices.length ? "off" : "wait";

  const recent = mainHistory.filter(r => r.time >= now - SPARK_MS && r[metric] != null);
  // window grows with the data, from 60 s up to 5 min, so a young graph isn't a sliver
  const sparkSpan = Math.min(SPARK_MS, Math.max(60000, recent.length ? now - recent[0].time : 0));
  const sparkFrom = now - sparkSpan;
  const sparkPts = recent.filter(r => r.time >= sparkFrom);
  let spark = null;
  if (sparkPts.length > 1) {
    const vals = sparkPts.map(r => r[metric]);
    const lo = Math.min(...vals), span = (Math.max(...vals) - lo) || 1;
    const xy = sparkPts.map(r => [
      ((r.time - sparkFrom) / sparkSpan) * SPARK_W,
      SPARK_H - 5 - ((r[metric] - lo) / span) * (SPARK_H - 10),
    ]);
    spark = {
      line: xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" "),
      startX: xy[0][0], endX: xy[xy.length - 1][0], endY: xy[xy.length - 1][1],
    };
  }

  const badgeClass = online ? " on" : latest ? " off" : "";
  const topClass = onlineCount > 0 ? " on" : devices.length ? " off" : "";

  const healthy = h.label.startsWith("Healthy");
  const arData = {
    online,
    dry: Boolean(dry),
    healthy,
    values: {
      health: !latest ? "–" : healthy ? "Healthy" : dry ? "Dry" : "Check",
      temp: v("temp", 1),
      moisture: v("moisture", 1),
      ph: v("ph", 1),
      ec: v("ec"),
      npk: `${v("n")} · ${v("p")} · ${v("k")}`,
      salts: `${v("tds")} · ${v("salinity")}`,
    },
    footer: !latest ? "Waiting for sensor…" : `${online ? "Live" : "Disconnected"} · ${ago(age)}`,
    healthColor: online ? "#5cbc7a" : "#e05555",
  };

  return (
    <>
      <div className="bg" />
      <div className="shell">

        {/* Sidebar */}
        <nav className="sidebar">
          <button className={`si vis${menu ? " active" : ""}`} onClick={() => setMenu(m => !m)} title="Visuals">◐<em>Visuals</em></button>
          <div className="sep" />
          <button className={`si vis${page === "dash" ? " active" : ""}`} onClick={() => setPage("dash")} title="Dashboard">⊟<em>Dashboard</em></button>
          <button className={`si vis${page === "map" ? " active" : ""}`} onClick={() => setPage("map")} title="Garden map setup">🗺<em>Map</em></button>
          <div className="si-bottom">
            <div className="si">✉</div>
            <div className="si">⚙</div>
          </div>
        </nav>

        {/* Main scrollable area */}
        <div className="main">

          {/* Topbar */}
          <div className="topbar">
            <div className="brand">
              <div className="brand-icon">🌿</div>
              <span className="brand-name">FloraSense</span>
              {latest && <span className="brand-sub">· {ago(age)}</span>}
            </div>
            <div className="topbar-right">
              <button className="ar-btn vis-top" onClick={() => setMenu(m => !m)}>◐ Visuals</button>
              <button className="ar-btn" onClick={() => setArMode(true)} title="Open AR View">
                <span>📷</span> AR View
              </button>
              <div className={`badge${topClass}`}>
                <div className="bdot" />
                {onlineCount > 0 ? "Live" : devices.length ? "Disconnected" : ready ? "Waiting…" : "Connecting…"}
              </div>
            </div>
          </div>

          {arMode && (
            <Suspense fallback={null}>
              <ARView data={arData} onClose={() => setArMode(false)} />
            </Suspense>
          )}

          {menu && <div className="vis-backdrop" onClick={() => setMenu(false)} />}
          {menu && (
            <div className="vis-menu glass">
              <div className="vis-title">VISUALS</div>
              {DESIGNS.map((d, i) => (
                <button key={d.id} className={`vis-item${view === d.id ? " active" : ""}`} onClick={() => pickView(d.id)}>
                  <span className={`vis-thumb t-${d.id}`} />
                  <span><b>{i + 1}. {d.name}</b><small>{d.desc}</small></span>
                </button>
              ))}
            </div>
          )}

          {page === "map" ? (
            <div className="content">
              <GardenMap full sensors={sensors} now={now} offlineAfter={OFFLINE_AFTER * 2} garden={garden} />
            </div>
          ) : view === "holo" ? (
            <HoloView latest={latest} history={mainHistory}online={online} now={now} />
          ) : (
          <div className="content">

            {/* ESP32 status — most important thing on the page */}
            <div className={`hero glass ${state}`}>
              <div className="radar">
                <i /><i /><i />
                {onlineCount > 0 && <u className="radar-ping" />}
                <div className="radar-core">📡</div>
              </div>
              <div className="hero-main">
                <div className="hero-label">Devices · {devices.length} connected</div>
                <div className="hero-status">
                  {devices.length === 0 ? (ready ? "Waiting for devices…" : "Connecting…")
                    : allOnline ? "All online" : onlineCount > 0 ? `${onlineCount} of ${devices.length} online` : "All offline"}
                </div>
                <div className="devchips">
                  {devices.map(d => {
                    const on = devOnline(d);
                    return (
                      <div key={d.id} className={`devchip${on ? " on" : ""}`}>
                        <i />
                        <b>{d.id}</b>
                        <small>{d.full ? "full sensor" : "moisture"} · {on ? "live" : ago(now - d.time)}</small>
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="spark">
                <small>{sel.label} · last {sparkSpan >= SPARK_MS ? "5 min" : `${Math.round(sparkSpan / 1000)} s`}</small>
                <svg viewBox={`0 0 ${SPARK_W} ${SPARK_H}`} preserveAspectRatio="none">
                  <defs>
                    <linearGradient id="sparkfill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0" stopColor="currentColor" stopOpacity="0.4" />
                      <stop offset="1" stopColor="currentColor" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  {spark && (
                    <>
                      {online && <path d={`${spark.line} L${spark.endX},${SPARK_H} L${spark.startX},${SPARK_H}Z`} fill="url(#sparkfill)" />}
                      <path d={spark.line} fill="none" stroke="currentColor" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
                      {!online && <line x1={spark.endX} y1={spark.endY} x2={SPARK_W} y2={spark.endY}
                        stroke="currentColor" strokeWidth="2" strokeDasharray="4 5" opacity="0.6" vectorEffect="non-scaling-stroke" />}
                    </>
                  )}
                </svg>
                {!spark && <div className="spark-empty">no data in the last 5 min</div>}
              </div>
            </div>

            {/* Stat row 1 */}
            <div className="stat-row">
              <div className="stat-card glass">
                <div className="stat-icon" style={{ color: "var(--amber)" }}>🌡</div>
                <div>
                  <div className="stat-label">Temperature</div>
                  <div className="stat-value">{v("temp", 1)}°C</div>
                </div>
              </div>
              <div className="stat-card glass">
                <div className="stat-icon" style={{ color: "var(--blue)" }}>💧</div>
                <div>
                  <div className="stat-label">Soil EC</div>
                  <div className="stat-value">{v("ec")} <span style={{ fontSize: 10, color: "var(--muted)" }}>µS</span></div>
                </div>
              </div>
              <div className="stat-card glass">
                <div className="stat-icon" style={{ color: "var(--yellow)" }}>⚗</div>
                <div>
                  <div className="stat-label">pH</div>
                  <div className="stat-value">{v("ph", 1)}</div>
                </div>
              </div>
              <div className="stat-card glass">
                <div className="stat-icon" style={{ color: h.color }}>🌱</div>
                <div>
                  <div className="stat-label">Health</div>
                  <div className="stat-value" style={{ color: h.color, fontSize: 13 }}>{h.label}</div>
                </div>
              </div>
            </div>

            {/* Stat row 2 */}
            <div className="stat-row">
              <div className="stat-card glass">
                <div className="stat-icon" style={{ color: "var(--blue)" }}>💦</div>
                <div>
                  <div className="stat-label">Garden moisture{liveSensors.length > 1 ? ` · ${liveSensors.length} sensors` : ""}</div>
                  <div className="stat-value">{garden == null ? "–" : garden.toFixed(1)}%</div>
                </div>
              </div>
              <div className="stat-card glass">
                <div className="stat-icon" style={{ color: "var(--blue)" }}>🌊</div>
                <div>
                  <div className="stat-label">TDS</div>
                  <div className="stat-value">{v("tds")} <span style={{ fontSize: 10, color: "var(--muted)" }}>mg/L</span></div>
                </div>
              </div>
              <div className="stat-card glass">
                <div className="stat-icon" style={{ color: "var(--green)" }}>🧂</div>
                <div>
                  <div className="stat-label">Salinity</div>
                  <div className="stat-value">{v("salinity")} <span style={{ fontSize: 10, color: "var(--muted)" }}>mg/L</span></div>
                </div>
              </div>
              <div className="stat-card glass">
                <div className="stat-icon" style={{ color: "var(--amber)" }}>📡</div>
                <div>
                  <div className="stat-label">Readings</div>
                  <div className="stat-value">{mainHistory.length}</div>
                </div>
              </div>
            </div>

            {/* Device grid */}
            <div className="grid">

              {/* Grow Environment — tall card */}
              <div className="card card-tall glass">
                <div className="card-head">
                  <div className="card-title-row">
                    <span className="card-icon">🌿</span>
                    <span className="card-title">Grow Environment</span>
                  </div>
                  <div className={`badge${badgeClass}`} style={{ fontSize: 11, padding: "3px 8px" }}>
                    <div className="bdot" style={{ width: 5, height: 5 }} />
                    {online ? "Live" : latest ? "Disconnected" : "–"}
                  </div>
                </div>

                <div className="env-row">
                  <div className="env-cell">
                    <div className="env-label">Temp</div>
                    <div className="env-val" style={{ color: "var(--blue)" }}>{v("temp", 1)}°</div>
                  </div>
                  <div className="env-cell">
                    <div className="env-label">pH</div>
                    <div className="env-val" style={{ color: "var(--yellow)" }}>{v("ph", 1)}</div>
                  </div>
                  <div className="env-cell">
                    <div className="env-label">EC</div>
                    <div className="env-val" style={{ color: "var(--amber)", fontSize: 18 }}>{v("ec")}</div>
                  </div>
                </div>

                <div className="npk">
                  <div className="npk-pill">
                    <div className="npk-label">Nitrogen</div>
                    <div className="npk-val" style={{ color: "var(--green)" }}>{v("n")}</div>
                  </div>
                  <div className="npk-pill">
                    <div className="npk-label">Phosphorus</div>
                    <div className="npk-val" style={{ color: "#a78bfa" }}>{v("p")}</div>
                  </div>
                  <div className="npk-pill">
                    <div className="npk-label">Potassium</div>
                    <div className="npk-val" style={{ color: "var(--amber)" }}>{v("k")}</div>
                  </div>
                </div>

                <div style={{ marginTop: 16, fontSize: 11, color: "var(--muted)" }}>
                  🔌 ESP32 · Modbus RS485 · {latest ? fmt(latest.time) : "waiting…"}
                </div>
              </div>

              {/* EC */}
              <div className="card glass">
                <div className="card-head" style={{ marginBottom: 8 }}>
                  <div />
                  <div style={{ width: 8, height: 8, borderRadius: "50%", background: dry ? "var(--amber)" : "var(--green)" }} />
                </div>
                <span className="dev-icon" style={{ color: "var(--blue)" }}>💧</span>
                <div className="card-title" style={{ marginBottom: 4 }}>Soil EC</div>
                <div className="dev-status" style={{ color: dry ? "var(--amber)" : "var(--blue)" }}>{v("ec")} µS/cm</div>
                <div className="dev-sub">{dry ? "Probes may be dry" : "Conductivity"}</div>
              </div>

              {/* pH */}
              <div className="card glass">
                <div className="card-head" style={{ marginBottom: 8 }}>
                  <div />
                  <div style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--yellow)" }} />
                </div>
                <span className="dev-icon" style={{ color: "var(--yellow)" }}>⚗</span>
                <div className="card-title" style={{ marginBottom: 4 }}>pH Level</div>
                <div className="dev-status" style={{ color: "var(--yellow)" }}>{v("ph", 1)}</div>
                <div className="dev-sub">
                  {!latest ? "–" : latest.ph < 5.5 ? "Too acidic" : latest.ph > 7.0 ? "Too alkaline" : "Optimal 5.5–7.0"}
                </div>
              </div>

              {/* TDS */}
              <div className="card glass">
                <div className="card-head">
                  <div className="card-title-row">
                    <span className="card-icon">🌊</span>
                    <span className="card-title">TDS</span>
                  </div>
                </div>
                <div className="dev-status" style={{ color: "var(--blue)" }}>{v("tds")} mg/L</div>
                <div className="dev-sub">Total dissolved solids</div>
              </div>

              {/* Salinity */}
              <div className="card glass">
                <div className="card-head">
                  <div className="card-title-row">
                    <span className="card-icon" style={{ color: "var(--green)" }}>🧂</span>
                    <span className="card-title">Salinity</span>
                  </div>
                </div>
                <div className="dev-status" style={{ color: "var(--green)" }}>{v("salinity")} mg/L</div>
                <div className="dev-sub">Soil salt content</div>
              </div>


            </div>

            {/* Chart */}
            <div className="chart-card glass">
              <div className="chart-head">
                <div>
                  <div className="chart-title">
                    {sel.label}{sel.unit ? ` (${sel.unit})` : ""}
                    {online && <span className="live-tag"><i />LIVE</span>}
                  </div>
                  <div className="metric-tabs">
                    {METRICS.map(m => (
                      <button
                        key={m.key}
                        className={`mtab${metric === m.key ? " active" : ""}`}
                        style={metric === m.key ? { background: `${m.color}22`, borderColor: m.color, color: m.color } : {}}
                        onClick={() => setMetric(m.key)}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="range-tabs">
                  {WINDOWS.map(([label, sec]) => (
                    <button key={sec} className={`rtab${win === sec ? " active" : ""}`} onClick={() => setWin(sec)}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="chart-stats">
                {[
                  ["Now", latest?.[metric]],
                  ["Min", stat?.min],
                  ["Average", stat?.avg],
                  ["Max", stat?.max],
                  ["Change", stat?.change],
                ].map(([label, val]) => (
                  <div key={label} className="chart-stat">
                    <span>{label}</span>
                    <b style={label === "Now" ? { color: sel.color } : {}}>
                      {val == null ? "–" : `${label === "Change" && val > 0 ? "+" : ""}${val.toFixed(sel.digits)}`}
                    </b>
                  </div>
                ))}
              </div>

              <div className="chart-wrap">
                {chartData.length === 0 ? (
                  <div style={{ textAlign: "center", paddingTop: 110, color: "var(--muted)", fontSize: 13 }}>
                    {latest ? "No readings in this time range" : "Waiting for first reading from ESP32…"}
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartData} margin={{ top: 8, right: 14, bottom: 0, left: 0 }}>
                      <defs>
                        <linearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={sel.color} stopOpacity={0.4} />
                          <stop offset="100%" stopColor={sel.color} stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                      <XAxis dataKey="time" type="number" scale="time" domain={[from, now]} allowDataOverflow
                        tickCount={6} tickFormatter={fmt}
                        stroke="rgba(255,255,255,0.15)" tick={{ fontSize: 10, fill: "var(--muted)" }} />
                      <YAxis stroke="rgba(255,255,255,0.15)" tick={{ fontSize: 10, fill: "var(--muted)" }}
                        width={44} domain={["auto", "auto"]} tickFormatter={v => Number(v).toFixed(sel.digits)} />
                      {band && (
                        <ReferenceArea y1={band[0]} y2={band[1]} fill="#5cbc7a" fillOpacity={0.08}
                          stroke="#5cbc7a" strokeOpacity={0.25} strokeDasharray="4 4" ifOverflow="visible"
                          label={{ value: "ideal range", position: "insideTopRight", fill: "#5cbc7a", fontSize: 10 }} />
                      )}
                      <Tooltip
                        labelFormatter={fmt}
                        formatter={val => [`${Number(val).toFixed(sel.digits)} ${sel.unit}`, sel.label]}
                        contentStyle={{ background: "rgba(20,15,8,0.95)", border: "1px solid rgba(255,220,160,0.2)", borderRadius: 10, color: "#f0ede8", fontSize: 12 }}
                      />
                      <Area type="monotone" dataKey="value" stroke={sel.color} strokeWidth={2.5}
                        fill="url(#fill)" dot={false} connectNulls={false} isAnimationActive={false}
                        activeDot={{ r: 5, strokeWidth: 0, fill: sel.color }} />
                      {lastPoint && online && (
                        <ReferenceDot x={lastPoint.x} y={lastPoint.y} r={5} fill={sel.color}
                          stroke="#fff" strokeWidth={2} ifOverflow="hidden" />
                      )}
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

          </div>
          )}
        </div>
      </div>
    </>
  );
}
