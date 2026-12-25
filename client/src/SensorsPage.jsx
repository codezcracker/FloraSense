import { useMemo, useState } from "react";
import {
  AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid, ResponsiveContainer,
} from "recharts";
import { METRICS, WINDOWS, GAP_MS, ago, fmt } from "./metrics.js";
import { inside, LS_KEY } from "./GardenMap.jsx";
import { useLabels } from "./labels.js";

const moistureColor = m => (m == null ? "var(--muted)" : m < 30 ? "#e05555" : m < 70 ? "#5cbc7a" : "#38a0f0");

// which drawn area a sensor sits in, from the layout saved by the map page
function areaName(id) {
  try {
    const l = JSON.parse(localStorage.getItem(LS_KEY));
    const p = l?.pos?.[id];
    if (!p) return null;
    return (l.areas ?? []).find(a => Array.isArray(a.pts) && inside(p, a.pts))?.name ?? "placed, outside any area";
  } catch { return null; }
}

export default function SensorsPage({ history, devices, devOnline, now, selected, onSelect, accent }) {
  // a chosen accent colour paints every metric the same; Default keeps one colour per metric
  const [metric, setMetric] = useState("moisture");
  const [win, setWin] = useState(300);
  const [editing, setEditing] = useState(null);
  const { label, rename } = useLabels();

  const dev = devices.find(d => d.id === selected) ?? devices[0];
  const rows = useMemo(() => (dev ? history.filter(r => r.device === dev.id) : []), [history, dev?.id]);
  const has = METRICS.filter(m => rows.some(r => r[m.key] != null)).map(m => (accent ? { ...m, color: accent } : m));
  const sel = has.find(m => m.key === metric) ?? has[0];
  const last = rows[rows.length - 1];

  if (!dev) {
    return <div className="content"><div className="glass sp-empty">No sensors have reported yet. Power one on and it will show up here.</div></div>;
  }

  const on = devOnline(dev);
  const from = now - win * 1000;
  const chart = [], vals = [];
  if (sel) rows.forEach(r => {
    if (r.time < from || r[sel.key] == null) return;
    const prev = chart[chart.length - 1];
    if (prev && r.time - prev.time > GAP_MS) chart.push({ time: prev.time + 1, value: null });
    chart.push({ time: r.time, value: r[sel.key] });
    vals.push(r[sel.key]);
  });
  const stat = vals.length ? {
    min: Math.min(...vals), max: Math.max(...vals),
    avg: vals.reduce((a, b) => a + b, 0) / vals.length,
  } : null;
  const area = areaName(dev.id);

  return (
    <div className="content">
      <div className="sp">
        {/* list of every sensor */}
        <div className="sp-list glass">
          <div className="chart-title">Sensors · {devices.length}</div>
          {devices.map(d => {
            const o = devOnline(d);
            return (
              <button key={d.id} className={`sp-item${d.id === dev.id ? " active" : ""}${o ? " on" : ""}`} onClick={() => onSelect(d.id)}>
                <i />
                <span>
                  <b>{label(d.id)}</b>
                  <small>{d.full ? "Full soil sensor" : "Moisture sensor"} · {o ? "live" : ago(now - d.time)}</small>
                </span>
                <strong style={{ color: !o ? "var(--muted)" : accent ?? moistureColor(d.moisture) }}>
                  {d.moisture == null ? "–" : `${Math.round(d.moisture)}%`}
                </strong>
              </button>
            );
          })}
        </div>

        {/* everything about the selected sensor */}
        <div className="sp-detail">
          <div className={`sp-head glass${on ? " on" : ""}`}>
            <div>
              {editing === dev.id ? (
                <input
                  className="sp-rename"
                  autoFocus
                  defaultValue={label(dev.id) === dev.id ? "" : label(dev.id)}
                  placeholder={dev.id}
                  onBlur={e => { rename(dev.id, e.target.value); setEditing(null); }}
                  onKeyDown={e => {
                    if (e.key === "Enter") e.target.blur();
                    if (e.key === "Escape") setEditing(null);
                  }}
                />
              ) : (
                <div className="sp-name" onClick={() => setEditing(dev.id)} title="Click to rename">
                  {label(dev.id)} <span className="sp-edit">✎</span>
                </div>
              )}
              <div className="sp-meta">
                <span className="sp-id">ID: {dev.id}</span>
                <span className="sp-type">{dev.full ? "Full soil sensor · RS485" : "Moisture sensor"}</span>
                <span>{rows.length} readings</span>
                {rows[0] && <span>since {fmt(rows[0].time)}</span>}
                {area && <span>📍 {area}</span>}
              </div>
            </div>
            <div className={`badge${on ? " on" : " off"}`}>
              <div className="bdot" />{on ? "Live" : `Offline · ${ago(now - dev.time)}`}
            </div>
          </div>

          <div className="sp-tiles">
            {has.map(m => (
              <button key={m.key} className={`sp-tile glass${sel?.key === m.key ? " active" : ""}`} style={{ "--c": m.color }} onClick={() => setMetric(m.key)}>
                <small>{m.label}</small>
                <b>{last?.[m.key] == null ? "–" : last[m.key].toFixed(m.digits)}<em>{m.unit}</em></b>
              </button>
            ))}
          </div>

          {sel && (
            <div className="chart-card glass">
              <div className="chart-head">
                <div>
                  <div className="chart-title">
                    {sel.label}{sel.unit ? ` (${sel.unit})` : ""}
                    {on && <span className="live-tag"><i />LIVE</span>}
                  </div>
                  <div className="metric-tabs">
                    {has.map(m => (
                      <button key={m.key} className={`mtab${sel.key === m.key ? " active" : ""}`}
                        style={sel.key === m.key ? { background: `${m.color}22`, borderColor: m.color, color: m.color } : {}}
                        onClick={() => setMetric(m.key)}>{m.label}</button>
                    ))}
                  </div>
                </div>
                <div className="range-tabs">
                  {WINDOWS.map(([label, sec]) => (
                    <button key={sec} className={`rtab${win === sec ? " active" : ""}`} onClick={() => setWin(sec)}>{label}</button>
                  ))}
                </div>
              </div>
              <div className="chart-stats">
                {[["Now", last?.[sel.key]], ["Min", stat?.min], ["Average", stat?.avg], ["Max", stat?.max]].map(([label, val]) => (
                  <div key={label} className="chart-stat">
                    <span>{label}</span>
                    <b style={label === "Now" ? { color: sel.color } : {}}>{val == null ? "–" : val.toFixed(sel.digits)}</b>
                  </div>
                ))}
              </div>
              <div className="chart-wrap">
                {chart.length === 0 ? (
                  <div className="sp-nochart">No readings in this time range</div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chart} margin={{ top: 8, right: 14, bottom: 0, left: 0 }}>
                      <defs>
                        <linearGradient id="spfill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={sel.color} stopOpacity={0.4} />
                          <stop offset="100%" stopColor={sel.color} stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                      <XAxis dataKey="time" type="number" scale="time" domain={[from, now]} allowDataOverflow
                        tickCount={6} tickFormatter={fmt} stroke="rgba(255,255,255,0.15)" tick={{ fontSize: 10, fill: "var(--muted)" }} />
                      <YAxis stroke="rgba(255,255,255,0.15)" tick={{ fontSize: 10, fill: "var(--muted)" }} width={44}
                        domain={sel.key === "moisture" ? [0, 100] : ["auto", "auto"]} tickFormatter={v => Number(v).toFixed(sel.digits)} />
                      <Tooltip labelFormatter={fmt} formatter={val => [`${Number(val).toFixed(sel.digits)} ${sel.unit}`, sel.label]}
                        contentStyle={{ background: "rgba(20,15,8,0.95)", border: "1px solid rgba(255,220,160,0.2)", borderRadius: 10, color: "#f0ede8", fontSize: 12 }} />
                      <Area type="monotone" dataKey="value" stroke={sel.color} strokeWidth={2.5} fill="url(#spfill)"
                        dot={false} connectNulls={false} isAnimationActive={false} activeDot={{ r: 5, strokeWidth: 0, fill: sel.color }} />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>
          )}

          <div className="glass sp-table-card">
            <div className="chart-title">Latest readings</div>
            <div className="sp-table-scroll">
              <table className="sp-table">
                <thead><tr><th>Time</th>{has.map(m => <th key={m.key}>{m.label}{m.unit ? ` (${m.unit})` : ""}</th>)}</tr></thead>
                <tbody>
                  {rows.slice(-20).reverse().map(r => (
                    <tr key={r.time}>
                      <td>{fmt(r.time)}</td>
                      {has.map(m => <td key={m.key}>{r[m.key] == null ? "–" : r[m.key].toFixed(m.digits)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
