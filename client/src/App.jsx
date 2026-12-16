import { useEffect, useState, useRef, lazy, Suspense } from "react";
import {
  LineChart, Line, XAxis, YAxis, Tooltip,
  CartesianGrid, ResponsiveContainer,
} from "recharts";

const ARView = lazy(() => import("./ARView.jsx"));

const MAX_HISTORY    = 1000;
const OFFLINE_AFTER  = 15000; // 15 s — ESP32 sends every 10 s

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
  const [limit,   setLimit]   = useState(200);
  const [now,     setNow]     = useState(Date.now());
  const [arMode,  setArMode]  = useState(false);
  const esRef       = useRef(null);

  // tick every second so "ago" text and online/offline status update live
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // SSE connection — real-time push from server the moment ESP32 posts
  useEffect(() => {
    // pre-load history from REST
    fetch(`/api/readings?limit=${MAX_HISTORY}`)
      .then(r => r.json())
      .then(d => {
        const rows = d.readings || [];
        setHistory(rows);
        if (rows.length) setLatest(rows[rows.length - 1]);
      })
      .catch(() => {});

    const es = new EventSource("/api/stream");
    esRef.current = es;

    es.onmessage = (e) => {
      try {
        const reading = JSON.parse(e.data);
        setLatest(reading);
        setHistory(prev => {
          const next = [...prev, reading];
          return next.length > MAX_HISTORY ? next.slice(-MAX_HISTORY) : next;
        });
      } catch {}
    };

    return () => es.close();
  }, []);

  // reload history slice when user changes the chart range
  useEffect(() => {
    fetch(`/api/readings?limit=${limit}`)
      .then(r => r.json())
      .then(d => setHistory(d.readings || []))
      .catch(() => {});
  }, [limit]);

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
  const chartData = history.slice(-limit).map(r => ({ time: r.time, value: r[metric] }));

  const badgeClass = online ? " on" : latest ? " off" : "";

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
          <div className="si">☰</div>
          <div className="sep" />
          <div className="si">⌂</div>
          <div className="si active">⊟</div>
          <div className="si">▸</div>
          <div className="si">≡</div>
          <div className="si">···</div>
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
              <button className="ar-btn" onClick={() => setArMode(true)} title="Open AR View">
                <span>📷</span> AR View
              </button>
              <div className={`badge${badgeClass}`}>
                <div className="bdot" />
                {online ? "Live" : latest ? "Disconnected" : "Waiting…"}
              </div>
            </div>
          </div>

          {arMode && (
            <Suspense fallback={null}>
              <ARView data={arData} onClose={() => setArMode(false)} />
            </Suspense>
          )}

          <div className="content">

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
                  <div className="stat-label">Moisture</div>
                  <div className="stat-value">{v("moisture", 1)}%</div>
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
                  <div className="stat-value">{history.length}</div>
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

              {/* Device status */}
              <div className="card glass">
                <div className="card-head">
                  <div className="card-title-row">
                    <span className="card-icon">📡</span>
                    <span className="card-title">ESP32 Sensor</span>
                  </div>
                  <div className={`badge${badgeClass}`} style={{ fontSize: 10, padding: "2px 7px" }}>
                    <div className="bdot" style={{ width: 5, height: 5 }} />
                    {online ? "Live" : latest ? "Off" : "–"}
                  </div>
                </div>
                <div className="dev-status" style={{ color: online ? "var(--green)" : latest ? "#e05555" : "var(--muted)" }}>
                  {online ? "Connected" : latest ? "Disconnected" : "Waiting…"}
                </div>
                <div className="dev-sub">{latest ? `Last seen ${ago(age)}` : "No data yet"}</div>
              </div>

            </div>

            {/* Chart */}
            <div className="chart-card glass">
              <div className="chart-head">
                <div>
                  <div className="chart-title">
                    Sensor History — {sel.label}{sel.unit ? ` (${sel.unit})` : ""}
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
                  {[50, 200, 500].map(n => (
                    <button key={n} className={`rtab${limit === n ? " active" : ""}`} onClick={() => setLimit(n)}>
                      {n}
                    </button>
                  ))}
                </div>
              </div>
              <div className="chart-wrap">
                {chartData.length === 0 ? (
                  <div style={{ textAlign: "center", paddingTop: 70, color: "var(--muted)", fontSize: 13 }}>
                    Waiting for first reading from ESP32…
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartData} margin={{ top: 4, right: 12, bottom: 0, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                      <XAxis dataKey="time" tickFormatter={fmt} minTickGap={70}
                        stroke="rgba(255,255,255,0.15)" tick={{ fontSize: 10, fill: "var(--muted)" }} />
                      <YAxis stroke="rgba(255,255,255,0.15)"
                        tick={{ fontSize: 10, fill: "var(--muted)" }} width={44} domain={["auto", "auto"]} />
                      <Tooltip
                        labelFormatter={fmt}
                        formatter={val => [`${Number(val).toFixed(sel.digits)} ${sel.unit}`, sel.label]}
                        contentStyle={{ background: "rgba(10,20,10,0.95)", border: "1px solid rgba(255,255,255,0.12)", borderRadius: 10, color: "#f0ede8", fontSize: 12 }}
                      />
                      <Line type="monotone" dataKey="value" stroke={sel.color}
                        strokeWidth={2} dot={false} isAnimationActive={false} />
                    </LineChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

          </div>
        </div>
      </div>
    </>
  );
}
