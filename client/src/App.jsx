import { useEffect, useState, useRef } from "react";
import {
  LineChart, Line, XAxis, YAxis, Tooltip,
  CartesianGrid, ResponsiveContainer,
} from "recharts";

const POLL_MS = 2000;
const OFFLINE_MS = 30000;

const METRICS = [
  { key: "temp",     label: "Temperature", unit: "°C",    digits: 1, color: "#5b9bd5" },
  { key: "ec",       label: "EC",          unit: "µS/cm", digits: 0, color: "#e09244" },
  { key: "ph",       label: "pH",          unit: "",      digits: 1, color: "#e8c44a" },
  { key: "n",        label: "Nitrogen",    unit: "mg/kg", digits: 0, color: "#5cbc7a" },
  { key: "p",        label: "Phosphorus",  unit: "mg/kg", digits: 0, color: "#a78bfa" },
  { key: "k",        label: "Potassium",   unit: "mg/kg", digits: 0, color: "#fb923c" },
  { key: "salinity", label: "Salinity",    unit: "mg/L",  digits: 0, color: "#38bdf8" },
  { key: "tds",      label: "TDS",         unit: "mg/L",  digits: 0, color: "#f472b6" },
];

const ZONES = ["All Plants", "Tomatoes", "Herbs", "Succulents", "Seedlings", "Orchids"];
const RANGES = [
  { label: "50",   limit: 50 },
  { label: "200",  limit: 200 },
  { label: "1000", limit: 1000 },
];

function ago(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  return `${Math.round(s / 3600)}h ago`;
}
function fmt(ms) {
  return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}
function health(latest) {
  if (!latest) return { label: "No data", color: "var(--muted)" };
  if (latest.ec === 0) return { label: "Dry / Check", color: "var(--accent-amber)" };
  if (latest.ph >= 5.5 && latest.ph <= 7.0 && latest.temp >= 18 && latest.temp <= 30)
    return { label: "Healthy", color: "var(--accent-green)" };
  return { label: "Needs attention", color: "var(--accent-amber)" };
}

export default function App() {
  const [history, setHistory]   = useState([]);
  const [serverTime, setST]     = useState(Date.now());
  const [error, setError]       = useState(null);
  const [metric, setMetric]     = useState("ec");
  const [limit, setLimit]       = useState(200);
  const [zone, setZone]         = useState("Tomatoes");

  useEffect(() => {
    let stop = false;
    async function load() {
      try {
        const r = await fetch(`/api/readings?limit=${limit}`);
        if (!r.ok) throw new Error(`${r.status}`);
        const d = await r.json();
        if (stop) return;
        setHistory(d.readings);
        setST(d.serverTime);
        setError(null);
      } catch (e) {
        if (!stop) setError(e.message);
      }
    }
    load();
    const id = setInterval(load, POLL_MS);
    return () => { stop = true; clearInterval(id); };
  }, [limit]);

  const latest  = history[history.length - 1] || null;
  const age     = latest ? serverTime - latest.time : null;
  const online  = !error && latest && age < OFFLINE_MS;
  const dry     = latest && latest.ec === 0;
  const sel     = METRICS.find(m => m.key === metric);
  const h       = health(latest);
  const chartData = history.map(r => ({ time: r.time, value: r[metric] }));

  function val(key, digits = 0) {
    if (!latest) return "–";
    if (dry && ["ph","n","p","k","salinity","tds"].includes(key)) return "–";
    return latest[key].toFixed(digits);
  }

  return (
    <>
      <div className="bg-photo" />

      {/* Sidebar */}
      <nav className="sidebar">
        <div className="sidebar-icon">☰</div>
        <div className="sidebar-sep" />
        <div className="sidebar-icon">⌂</div>
        <div className="sidebar-icon active">⊟</div>
        <div className="sidebar-icon">▶</div>
        <div className="sidebar-icon">≡</div>
        <div className="sidebar-icon">···</div>
        <div className="sidebar-bottom">
          <div className="sidebar-icon">✉</div>
          <div className="sidebar-icon">⚙</div>
        </div>
      </nav>

      <div className="main">
        {/* Topbar */}
        <div className="topbar">
          <div className="topbar-brand">
            <div className="brand-icon">🌿</div>
            <span className="brand-title">FloraSense</span>
            {latest && <span className="brand-sub">Device {latest.device} · {ago(age)}</span>}
          </div>
          <div className="topbar-actions">
            <div className={`online-badge${online ? " on" : ""}`}>
              <div className="online-dot" />
              {error ? "Unreachable" : online ? "Online" : "Offline"}
            </div>
          </div>
        </div>

        {/* Zone tabs */}
        <div className="room-tabs">
          {ZONES.map(z => (
            <div key={z} className={`tab${zone === z ? " active" : ""}`} onClick={() => setZone(z)}>
              {z}
            </div>
          ))}
        </div>

        <div className="content">
          {/* Stat row 1 */}
          <div className="stat-row">
            <div className="stat-card">
              <div className="stat-icon" style={{ color: "var(--accent-blue)" }}>💧</div>
              <div>
                <div className="stat-label">Soil EC</div>
                <div className="stat-value">{val("ec")} <span style={{fontSize:11,color:"var(--muted)"}}>µS/cm</span></div>
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-icon" style={{ color: "var(--accent-amber)" }}>🌡</div>
              <div>
                <div className="stat-label">Temperature</div>
                <div className="stat-value">{val("temp",1)}°C</div>
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-icon" style={{ color: "var(--accent-yellow)" }}>⚗</div>
              <div>
                <div className="stat-label">pH Level</div>
                <div className="stat-value">{val("ph",1)}</div>
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-icon" style={{ color: h.color }}>🌱</div>
              <div>
                <div className="stat-label">Plant Health</div>
                <div className="stat-value" style={{ color: h.color }}>{h.label}</div>
              </div>
            </div>
          </div>

          {/* Stat row 2 */}
          <div className="stat-row">
            <div className="stat-card">
              <div className="stat-icon" style={{ color: "var(--accent-blue)" }}>🌊</div>
              <div>
                <div className="stat-label">TDS</div>
                <div className="stat-value">{val("tds")} <span style={{fontSize:11,color:"var(--muted)"}}>mg/L</span></div>
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-icon" style={{ color: "var(--accent-green)" }}>🌿</div>
              <div>
                <div className="stat-label">Salinity</div>
                <div className="stat-value">{val("salinity")} <span style={{fontSize:11,color:"var(--muted)"}}>mg/L</span></div>
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-icon" style={{ color: "var(--accent-amber)" }}>📊</div>
              <div>
                <div className="stat-label">Readings</div>
                <div className="stat-value">{history.length}</div>
              </div>
            </div>
          </div>

          {/* Device grid */}
          <div className="device-grid">

            {/* Grow Environment — tall card */}
            <div className="device-card card-climate">
              <div className="card-header">
                <div className="card-title-group">
                  <span className="card-icon">🌡</span>
                  <span className="card-title">Grow Environment</span>
                </div>
                <div className={`online-badge${online ? " on" : ""}`} style={{fontSize:11,padding:"3px 8px"}}>
                  <div className="online-dot" style={{width:6,height:6}} />
                  {online ? "Live" : "Offline"}
                </div>
              </div>

              <div className="env-temps">
                <div>
                  <div style={{fontSize:11,color:"var(--muted)",marginBottom:2}}>Temperature</div>
                  <div className="temp-now">{val("temp",1)}°C</div>
                </div>
                <div className="temp-divider" />
                <div>
                  <div className="temp-set-label">pH</div>
                  <div className="temp-set-val">{val("ph",1)}</div>
                </div>
                <div className="temp-divider" />
                <div>
                  <div className="temp-set-label">EC</div>
                  <div className="temp-set-val" style={{fontSize:20}}>{val("ec")}</div>
                </div>
              </div>

              {/* NPK */}
              <div className="npk-row">
                <div className="npk-pill">
                  <div className="npk-label">NITROGEN</div>
                  <div className="npk-val" style={{color:"var(--accent-green)"}}>{val("n")}</div>
                </div>
                <div className="npk-pill">
                  <div className="npk-label">PHOSPHORUS</div>
                  <div className="npk-val" style={{color:"#a78bfa"}}>{val("p")}</div>
                </div>
                <div className="npk-pill">
                  <div className="npk-label">POTASSIUM</div>
                  <div className="npk-val" style={{color:"var(--accent-amber)"}}>{val("k")}</div>
                </div>
              </div>

              <div className="env-status" style={{marginTop:16}}>
                <span>🌿</span>
                <span>Sensor: soil-{latest?.device || "1"} · Modbus RS485</span>
              </div>
            </div>

            {/* EC card */}
            <div className="device-card">
              <div className="card-header" style={{marginBottom:8}}>
                <div />
                <div style={{width:10,height:10,borderRadius:"50%",background: dry ? "#e09244" : "var(--accent-green)"}} />
              </div>
              <div className="device-icon-wrap" style={{color:"var(--accent-blue)"}}>💧</div>
              <div className="card-title" style={{marginBottom:4}}>Soil EC</div>
              <div className={`device-status${dry ? " amber" : ""}`}>{val("ec")} µS/cm</div>
              <div className="device-sub">{dry ? "Probes may be dry" : "Conductivity OK"}</div>
            </div>

            {/* pH card */}
            <div className="device-card">
              <div className="card-header" style={{marginBottom:8}}>
                <div />
                <div style={{width:10,height:10,borderRadius:"50%",background:"var(--accent-yellow)"}} />
              </div>
              <div className="device-icon-wrap" style={{color:"var(--accent-yellow)"}}>⚗</div>
              <div className="card-title" style={{marginBottom:4}}>pH Level</div>
              <div className="device-status" style={{color:"var(--accent-yellow)"}}>{val("ph",1)}</div>
              <div className="device-sub">
                {!latest ? "–" : latest.ph < 5.5 ? "Too acidic" : latest.ph > 7.0 ? "Too alkaline" : "Optimal range"}
              </div>
            </div>

            {/* TDS card */}
            <div className="device-card">
              <div className="card-header">
                <div className="card-title-group">
                  <span className="card-icon">🌊</span>
                  <span className="card-title">TDS</span>
                </div>
              </div>
              <div className="device-status">{val("tds")} mg/L</div>
              <div className="device-sub">Total dissolved solids</div>
            </div>

            {/* Salinity card */}
            <div className="device-card">
              <div className="card-header">
                <div className="card-title-group">
                  <span className="card-icon" style={{color:"var(--accent-green)"}}>🌿</span>
                  <span className="card-title">Salinity</span>
                </div>
              </div>
              <div className="device-status green">{val("salinity")} mg/L</div>
              <div className="device-sub">Soil salt content</div>
            </div>

            {/* Device info card */}
            <div className="device-card">
              <div className="card-header">
                <div className="card-title-group">
                  <span className="card-icon">📡</span>
                  <span className="card-title">ESP32 Sensor</span>
                </div>
                <div className={`online-badge${online ? " on" : ""}`} style={{fontSize:11,padding:"3px 8px"}}>
                  <div className="online-dot" style={{width:6,height:6}} />
                  {online ? "Live" : "–"}
                </div>
              </div>
              <div className="device-status" style={{color: online ? "var(--accent-green)" : "var(--muted)"}}>
                {online ? "Connected" : "Waiting…"}
              </div>
              <div className="device-sub">
                {latest ? `Last: ${ago(age)}` : "No data yet"}
              </div>
              <div className="water-controls" style={{marginTop:12}}>
                <button className="water-btn" title="Refresh" onClick={() => window.location.reload()}>↻</button>
              </div>
            </div>

          </div>

          {/* Chart card */}
          <div className="chart-card">
            <div className="chart-head">
              <div>
                <div className="chart-title">Sensor History</div>
                <div className="metric-tabs" style={{marginTop:8}}>
                  {METRICS.map(m => (
                    <button key={m.key} className={`metric-tab${metric === m.key ? " active" : ""}`}
                      style={metric === m.key ? {background:`${m.color}22`,borderColor:m.color,color:m.color} : {}}
                      onClick={() => setMetric(m.key)}>
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="range-tabs">
                {RANGES.map(r => (
                  <button key={r.limit} className={`range-tab${limit === r.limit ? " active" : ""}`}
                    onClick={() => setLimit(r.limit)}>
                    Last {r.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="chart-area">
              {chartData.length === 0 ? (
                <div style={{textAlign:"center",paddingTop:80,color:"var(--muted)"}}>
                  {error ? `Server error: ${error}` : "Waiting for first reading from ESP32…"}
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData} margin={{top:8,right:16,bottom:0,left:0}}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis dataKey="time" tickFormatter={fmt} minTickGap={60}
                      stroke="rgba(255,255,255,0.2)" tick={{fontSize:11,fill:"var(--muted)"}} />
                    <YAxis stroke="rgba(255,255,255,0.2)" tick={{fontSize:11,fill:"var(--muted)"}}
                      width={48} domain={["auto","auto"]} />
                    <Tooltip labelFormatter={fmt}
                      formatter={v => [`${v.toFixed(sel.digits)} ${sel.unit}`, sel.label]}
                      contentStyle={{background:"rgba(20,25,20,0.95)",border:"1px solid rgba(255,255,255,0.1)",borderRadius:10,color:"#f0ede8"}} />
                    <Line type="monotone" dataKey="value" stroke={sel.color}
                      strokeWidth={2} dot={false} isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>

        </div>
      </div>
    </>
  );
}
