import { useEffect, useState } from "react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ResponsiveContainer,
} from "recharts";

const POLL_MS = 5000;
const OFFLINE_AFTER_MS = 30000;

const METRICS = [
  { key: "temp", label: "Temperature", unit: "°C", digits: 1 },
  { key: "ec", label: "EC", unit: "µS/cm", digits: 0 },
  { key: "ph", label: "pH", unit: "", digits: 1 },
  { key: "n", label: "Nitrogen (N)", unit: "mg/kg", digits: 0 },
  { key: "p", label: "Phosphorus (P)", unit: "mg/kg", digits: 0 },
  { key: "k", label: "Potassium (K)", unit: "mg/kg", digits: 0 },
  { key: "salinity", label: "Salinity", unit: "mg/L", digits: 0 },
  { key: "tds", label: "TDS", unit: "mg/L", digits: 0 },
];

const RANGES = [
  { label: "Last 50", limit: 50 },
  { label: "Last 200", limit: 200 },
  { label: "Last 1000", limit: 1000 },
];

function formatTime(ms) {
  return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function ago(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return `${Math.round(s / 3600)} h ago`;
}

export default function App() {
  const [history, setHistory] = useState([]);
  const [serverTime, setServerTime] = useState(Date.now());
  const [error, setError] = useState(null);
  const [metric, setMetric] = useState("ec");
  const [limit, setLimit] = useState(200);

  useEffect(() => {
    let stop = false;
    async function load() {
      try {
        const res = await fetch(`/api/readings?limit=${limit}`);
        if (!res.ok) throw new Error(`Server returned ${res.status}`);
        const data = await res.json();
        if (stop) return;
        setHistory(data.readings);
        setServerTime(data.serverTime);
        setError(null);
      } catch (e) {
        if (!stop) setError(e.message);
      }
    }
    load();
    const id = setInterval(load, POLL_MS);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [limit]);

  const latest = history[history.length - 1] || null;
  const age = latest ? serverTime - latest.time : null;
  const online = latest && age < OFFLINE_AFTER_MS && !error;
  const dry = latest && latest.ec === 0;
  const selected = METRICS.find((m) => m.key === metric);

  const chartData = history.map((r) => ({ time: r.time, value: r[metric] }));

  return (
    <div className="page">
      <header className="top">
        <div>
          <h1>Soil monitor</h1>
          <p className="sub">
            {latest ? `Device ${latest.device} · updated ${ago(age)}` : "Waiting for the first reading…"}
          </p>
        </div>
        <span className={`status ${online ? "on" : "off"}`}>
          <span className="dot" />
          {error ? "Server unreachable" : online ? "Online" : "Offline"}
        </span>
      </header>

      {dry && (
        <div className="notice">
          Probes look dry (EC is 0). pH, N, P and K are only meaningful when the probes are in wet soil.
        </div>
      )}

      <section className="cards">
        {METRICS.map((m) => {
          const value = latest ? latest[m.key] : null;
          const unmeaningful = dry && ["ph", "n", "p", "k", "salinity", "tds"].includes(m.key);
          return (
            <button
              key={m.key}
              className={`card ${metric === m.key ? "active" : ""}`}
              onClick={() => setMetric(m.key)}
            >
              <span className="label">{m.label}</span>
              <span className="value">
                {value === null || unmeaningful ? "–" : value.toFixed(m.digits)}
                {value !== null && !unmeaningful && <small> {m.unit}</small>}
              </span>
            </button>
          );
        })}
      </section>

      <section className="chart-box">
        <div className="chart-head">
          <h2>
            {selected.label} {selected.unit && <small>({selected.unit})</small>}
          </h2>
          <div className="ranges">
            {RANGES.map((r) => (
              <button
                key={r.limit}
                className={limit === r.limit ? "on" : ""}
                onClick={() => setLimit(r.limit)}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
        <div className="chart">
          {chartData.length === 0 ? (
            <p className="empty">No data yet.</p>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(128,128,128,0.25)" />
                <XAxis
                  dataKey="time"
                  tickFormatter={formatTime}
                  minTickGap={48}
                  stroke="currentColor"
                  tick={{ fontSize: 12 }}
                />
                <YAxis stroke="currentColor" tick={{ fontSize: 12 }} width={48} domain={["auto", "auto"]} />
                <Tooltip
                  labelFormatter={formatTime}
                  formatter={(v) => [`${v} ${selected.unit}`, selected.label]}
                  contentStyle={{ borderRadius: 8 }}
                />
                <Line
                  type="monotone"
                  dataKey="value"
                  stroke="#1d9e75"
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </section>

      <p className="foot">
        Moisture is not shown: this sensor model does not report it. N, P and K are estimates derived from
        EC.
      </p>
    </div>
  );
}
