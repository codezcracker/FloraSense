import { useEffect, useState, useRef, useCallback } from "react";
import {
  LineChart, Line, XAxis, YAxis, Tooltip,
  CartesianGrid, ResponsiveContainer,
} from "recharts";

const MAX_HISTORY    = 1000;
const OFFLINE_AFTER  = 15000; // 15 s — ESP32 sends every 10 s

const METRICS = [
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
  const [arMode,    setArMode]    = useState(false);
  const [arPlaced,  setArPlaced]  = useState(false);
  const [arInitPos, setArInitPos] = useState({ left: 0, top: 0 });
  const [arError,   setArError]   = useState("");
  const esRef       = useRef(null);
  const videoRef    = useRef(null);
  const streamRef   = useRef(null);
  const panelRef    = useRef(null);
  // World anchor: the screen position + orientation snapshot at placement time
  const anchorRef   = useRef(null); // { screenX, screenY, alpha, beta, gamma }
  const orientRef   = useRef({ alpha: 0, beta: 0, gamma: 0 });
  const rafRef      = useRef(null);
  // px per degree — tuned to typical 60° phone camera FOV on a ~400px wide screen
  const PX_PER_DEG  = 7;

  const openAR = useCallback(async () => {
    setArError("");
    setArPlaced(false);
    anchorRef.current = null;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 } },
        audio: false,
      });
      streamRef.current = stream;
      setArMode(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 50);
    } catch {
      setArError("Camera access denied. Allow camera permission and try again.");
    }
  }, []);

  const closeAR = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    setArMode(false);
    setArPlaced(false);
    anchorRef.current = null;
  }, []);

  // Start orientation tracking when AR opens
  useEffect(() => {
    if (!arMode) return;

    const handler = (e) => {
      orientRef.current = { alpha: e.alpha || 0, beta: e.beta || 0, gamma: e.gamma || 0 };
    };

    // iOS 13+ requires permission for DeviceOrientationEvent
    if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") {
      DeviceOrientationEvent.requestPermission().then(state => {
        if (state === "granted") window.addEventListener("deviceorientation", handler);
      }).catch(() => {});
    } else {
      window.addEventListener("deviceorientation", handler);
    }

    return () => window.removeEventListener("deviceorientation", handler);
  }, [arMode]);

  // rAF loop: update panel position based on orientation delta from anchor
  useEffect(() => {
    if (!arMode) return;

    const tick = () => {
      rafRef.current = requestAnimationFrame(tick);
      const el = panelRef.current;
      if (!el || !anchorRef.current) return;

      const { screenX, screenY, alpha: a0, beta: b0, gamma: g0 } = anchorRef.current;
      const { alpha, beta, gamma } = orientRef.current;

      // Handle alpha wraparound (0–360)
      let dAlpha = alpha - a0;
      if (dAlpha >  180) dAlpha -= 360;
      if (dAlpha < -180) dAlpha += 360;
      const dBeta  = beta  - b0;
      const dGamma = gamma - g0;

      // Horizontal: alpha (compass yaw) + gamma (tilt)
      const dx = -(dAlpha + dGamma * 0.5) * PX_PER_DEG;
      // Vertical: beta (pitch)
      const dy = -dBeta * PX_PER_DEG;

      const W = el.offsetWidth;
      const H = el.offsetHeight;
      const newX = Math.max(0, Math.min(window.innerWidth  - W, screenX + dx - W / 2));
      const newY = Math.max(0, Math.min(window.innerHeight - H, screenY + dy - H / 2));

      el.style.left = `${newX}px`;
      el.style.top  = `${newY}px`;
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); };
  }, [arMode]);

  // Tap on camera to place/re-place anchor
  const onArTap = useCallback((e) => {
    if (e.target.closest(".ar-panel") || e.target.closest(".ar-exit-btn")) return;

    // touchend → changedTouches (touches[] is empty on end); click → clientX directly
    const t = e.changedTouches?.[0];
    const clientX = t ? t.clientX : e.clientX;
    const clientY = t ? t.clientY : e.clientY;
    if (!clientX && !clientY) return; // safety: ignore malformed events

    const { alpha, beta, gamma } = orientRef.current;
    anchorRef.current = { screenX: clientX, screenY: clientY, alpha, beta, gamma };

    // Compute initial panel position centered on tap immediately (before rAF picks it up)
    const PW = 300, PH = 210;
    setArInitPos({
      left: Math.max(0, Math.min(window.innerWidth  - PW, clientX - PW / 2)),
      top:  Math.max(0, Math.min(window.innerHeight - PH, clientY - PH / 2)),
    });
    setArPlaced(true);
  }, []);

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
    if (!latest) return "–";
    if (dry && ["ph", "n", "p", "k", "salinity", "tds"].includes(key)) return "–";
    return latest[key].toFixed(digits);
  }

  const sel       = METRICS.find(m => m.key === metric);
  const chartData = history.slice(-limit).map(r => ({ time: r.time, value: r[metric] }));

  const badgeClass = online ? " on" : latest ? " off" : "";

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
              <button className="ar-btn" onClick={openAR} title="Open AR View">
                <span>📷</span> AR View
              </button>
              <div className={`badge${badgeClass}`}>
                <div className="bdot" />
                {online ? "Live" : latest ? "Disconnected" : "Waiting…"}
              </div>
            </div>
          </div>

          {arError && (
            <div style={{ margin: "10px 24px 0", padding: "10px 14px", background: "rgba(224,85,85,0.15)", border: "1px solid rgba(224,85,85,0.4)", borderRadius: 10, fontSize: 12, color: "#e05555" }}>
              {arError}
            </div>
          )}

          {/* AR Overlay */}
          {arMode && (
            <div
              className="ar-overlay"
              onPointerUp={onArTap}
            >
              <video ref={videoRef} className="ar-video" autoPlay playsInline muted />

              {/* Crosshair + instruction before placement */}
              {!arPlaced && (
                <div className="ar-crosshair">
                  <div className="ar-crosshair-ring" />
                  <div className="ar-crosshair-dot" />
                  <div className="ar-hint">Tap anywhere to place data in the air</div>
                </div>
              )}

              {/* Re-place hint after placement */}
              {arPlaced && (
                <div className="ar-rehint">Tap anywhere to re-place</div>
              )}

              {/* World-anchored data panel — initial pos from tap, then driven by rAF loop */}
              {arPlaced && (
                <div
                  ref={panelRef}
                  className="ar-panel glass"
                  style={{ position: "absolute", width: 300, left: arInitPos.left, top: arInitPos.top }}
                >
                  <div className="ar-panel-head">
                    <span style={{ fontWeight: 700, fontSize: 13, userSelect: "none" }}>🌿 FloraSense</span>
                    <div className={`badge${badgeClass}`} style={{ fontSize: 10, padding: "2px 8px", marginLeft: "auto" }}>
                      <div className="bdot" style={{ width: 5, height: 5 }} />
                      {online ? "Live" : latest ? "Off" : "–"}
                    </div>
                    <button className="ar-close" onPointerUp={(e) => { e.stopPropagation(); closeAR(); }}>✕</button>
                  </div>

                  <div className="ar-grid">
                    <div className="ar-cell">
                      <div className="ar-label">🌡 Temp</div>
                      <div className="ar-val" style={{ color: "var(--blue)" }}>{v("temp", 1)}°C</div>
                    </div>
                    <div className="ar-cell">
                      <div className="ar-label">💧 EC</div>
                      <div className="ar-val" style={{ color: "var(--amber)" }}>{v("ec")} µS</div>
                    </div>
                    <div className="ar-cell">
                      <div className="ar-label">⚗ pH</div>
                      <div className="ar-val" style={{ color: "var(--yellow)" }}>{v("ph", 1)}</div>
                    </div>
                    <div className="ar-cell">
                      <div className="ar-label">🌱 N</div>
                      <div className="ar-val" style={{ color: "var(--green)" }}>{v("n")}</div>
                    </div>
                    <div className="ar-cell">
                      <div className="ar-label">🔵 P</div>
                      <div className="ar-val" style={{ color: "#a78bfa" }}>{v("p")}</div>
                    </div>
                    <div className="ar-cell">
                      <div className="ar-label">🟠 K</div>
                      <div className="ar-val" style={{ color: "var(--amber)" }}>{v("k")}</div>
                    </div>
                    <div className="ar-cell">
                      <div className="ar-label">🌊 TDS</div>
                      <div className="ar-val" style={{ color: "var(--blue)" }}>{v("tds")}</div>
                    </div>
                    <div className="ar-cell">
                      <div className="ar-label">🧂 Salt</div>
                      <div className="ar-val" style={{ color: "var(--green)" }}>{v("salinity")}</div>
                    </div>
                  </div>

                  <div style={{ marginTop: 8, fontSize: 10, color: "var(--muted)", textAlign: "center", padding: "0 2px" }}>
                    {latest ? `${ago(age)}` : "waiting…"} · <span style={{ color: h.color }}>{h.label}</span>
                  </div>
                </div>
              )}

              {/* Close button always visible */}
              {!arPlaced && (
                <button
                  className="ar-exit-btn"
                  onPointerUp={(e) => { e.stopPropagation(); closeAR(); }}
                >✕ Exit AR</button>
              )}
            </div>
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
