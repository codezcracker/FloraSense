import { useEffect, useMemo, useRef, useState } from "react";
import { LineChart, Line, XAxis, YAxis, ResponsiveContainer, LabelList, CartesianGrid } from "recharts";
import GardenMap from "./GardenMap.jsx";
import Icon from "./icons.jsx";
import { ago } from "./metrics.js";
import { buckets, moistState, moistLabel, OFFLINE_AFTER } from "./garden.js";

const C = { green: "#25e05a", teal: "#1fd1a0", blue: "#1a9bf0", slate: "#7fa3bd", yellow: "#ffd000", orange: "#ff9b1a", red: "#ff3b4e", purple: "#9a6cff" };
const STATE = { dry: C.orange, good: C.green, wet: C.blue, none: "#5b636b" };
const scoreColor = s => (s == null ? "#5b636b" : s >= 67 ? C.green : s >= 34 ? C.yellow : C.red);

const lerp = (a, b, t) => a + (b - a) * t;
function mix(stops, t) {   // stops: [[t, [r,g,b]], ...]
  for (let i = 1; i < stops.length; i++) if (t <= stops[i][0]) {
    const [a, ca] = stops[i - 1], [b, cb] = stops[i], k = (t - a) / (b - a || 1);
    return `rgb(${ca.map((c, j) => Math.round(lerp(c, cb[j], k))).join(",")})`;
  }
  return `rgb(${stops[stops.length - 1][1].join(",")})`;
}
const hms = ms => {
  const s = Math.max(0, Math.round(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return <>{h}:{String(m).padStart(2, "0")}<small>:{String(x).padStart(2, "0")}</small></>;
};

// ---------- widgets ----------
function Ring({ pct, color, value, unit, label, onClick }) {
  const p = Math.max(0, Math.min(100, pct ?? 0));
  return (
    <button className="t-ring" onClick={onClick}>
      <div className="t-ring-box">
        <svg viewBox="0 0 120 120">
          <circle cx="60" cy="60" r="50" className="t-ring-track" />
          {p > 0 && <circle cx="60" cy="60" r="50" className="t-ring-val" stroke={color} pathLength="100" strokeDasharray={`${p} 100`} transform="rotate(-90 60 60)" />}
        </svg>
        <div><b>{value}</b>{unit && <em>{unit}</em>}</div>
      </div>
      <span>{label} <Icon name="chev" size={12} stroke={2.6} /></span>
    </button>
  );
}

// glowing particle sphere; colour follows the garden's state
function Orb({ color, value, unit, label, sub, subColor }) {
  const ref = useRef(null);
  useEffect(() => {
    const cv = ref.current, ctx = cv.getContext("2d");
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    let raf, w = 0;
    const dots = Array.from({ length: 1100 }, () => {
      const rim = Math.random() < 0.72;
      const r = rim ? 0.62 + Math.pow(Math.random(), 0.6) * 0.38 : Math.sqrt(Math.random()) * 0.62;
      return { a: Math.random() * Math.PI * 2, r, s: 0.4 + Math.random() * (rim ? 1.9 : 1.1), p: Math.random() * 6.3, v: 0.4 + Math.random() * 1.6 };
    });
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const draw = t => {
      const size = cv.clientWidth;
      if (size !== w) { w = size; cv.width = cv.height = size * dpr; }
      const R = (cv.width / 2) * 0.96, cx = cv.width / 2;
      ctx.clearRect(0, 0, cv.width, cv.height);
      const g = ctx.createRadialGradient(cx, cx, R * 0.2, cx, cx, R);
      g.addColorStop(0, "rgba(0,0,0,0.95)"); g.addColorStop(0.62, "rgba(0,0,0,0.6)"); g.addColorStop(1, color + "55");
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cx, R, 0, 7); ctx.fill();
      ctx.fillStyle = color; ctx.shadowColor = color; ctx.shadowBlur = 6 * dpr;
      const rot = still ? 0 : t / 60000;
      for (const d of dots) {
        ctx.globalAlpha = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(d.p + (still ? 0 : t / 1000) * d.v)) * (0.35 + d.r * 0.65);
        const a = d.a + rot * (1.2 - d.r);
        ctx.beginPath(); ctx.arc(cx + Math.cos(a) * d.r * R, cx + Math.sin(a) * d.r * R, d.s * dpr, 0, 7); ctx.fill();
      }
      ctx.globalAlpha = 1; ctx.shadowBlur = 0;
      if (!still) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [color]);
  return (
    <div className="t-orb">
      <canvas ref={ref} />
      <div>
        <b>{value}<em>{unit}</em></b>
        <span>{label}</span>
        <small style={{ color: subColor }}>{sub}</small>
      </div>
    </div>
  );
}

// curved gauge with a colour sweep and a marker
function Gauge({ value, min, max, stops, title, big, sub, subColor, lo, hi }) {
  const A0 = 215, A1 = -35, N = 70, R = 92, cx = 120, cy = 118;
  const pt = (deg, r = R) => [cx + r * Math.cos((deg * Math.PI) / 180), cy - r * Math.sin((deg * Math.PI) / 180)];
  const segs = Array.from({ length: N }, (_, i) => {
    const a = lerp(A0, A1, i / N), b = lerp(A0, A1, (i + 1) / N) + 0.6;
    const [x1, y1] = pt(a), [x2, y2] = pt(b);
    return <path key={i} d={`M${x1},${y1} A${R},${R} 0 0 1 ${x2},${y2}`} stroke={mix(stops, i / N)} strokeWidth="7" fill="none" />;
  });
  const t = value == null ? null : Math.max(0, Math.min(1, (value - min) / (max - min)));
  const ma = t == null ? null : lerp(A0, A1, t);
  return (
    <div className="t-gauge">
      <svg viewBox="0 0 240 190">
        <path d={`M${pt(A0)[0]},${pt(A0)[1]} A${R},${R} 0 1 1 ${pt(A1)[0]},${pt(A1)[1]}`} stroke="#262a2f" strokeWidth="7" fill="none" />
        {segs}
        {ma != null && <>
          <line x1={pt(ma, R - 16)[0]} y1={pt(ma, R - 16)[1]} x2={pt(ma, R + 7)[0]} y2={pt(ma, R + 7)[1]} stroke="#fff" strokeWidth="5" strokeLinecap="round" />
          <circle cx={pt(ma, R)[0]} cy={pt(ma, R)[1]} r="11" fill="#fff" opacity=".12" />
        </>}
        <text x={pt(A0, R)[0] + 4} y="184" className="t-gauge-end">{lo}</text>
        <text x={pt(A1, R)[0] - 4} y="184" textAnchor="end" className="t-gauge-end">{hi}</text>
      </svg>
      <div>
        <span>{title}</span>
        <b>{big}</b>
        <small style={{ color: subColor }}>{sub}</small>
      </div>
    </div>
  );
}

// tick-mark slider: is the soil drying out or getting wetter?
function TickSlider({ value, range = 10 }) {
  const N = 61, t = value == null ? 0.5 : Math.max(0, Math.min(1, (value + range) / (2 * range)));
  const at = Math.round(t * (N - 1));
  return (
    <div className="t-ticks">
      <div className="t-ticks-top">
        <span><i className="dot" />Drying</span>
        <b>{value == null ? "–" : `${value > 0 ? "+" : ""}${value.toFixed(1)}`}<small>%/h</small></b>
        <span>Wetting <Icon name="drop" size={14} /></span>
      </div>
      <div className="t-ticks-bar">
        {Array.from({ length: N }, (_, i) => {
          const d = Math.abs(i - at);
          return <i key={i} className={i === at ? "now" : d <= 3 ? "near" : i === (N - 1) / 2 ? "mid" : ""} />;
        })}
      </div>
      <div className="t-ticks-scale"><span>-{range}</span><span>0</span><span>+{range}</span></div>
    </div>
  );
}

// striped bar growing left or right from the middle
function DevBar({ label, diff }) {
  const pos = diff >= 0, w = Math.min(50, (Math.abs(diff) / 50) * 50);
  return (
    <div className="t-dev">
      <div><span>{label}</span><b style={{ color: pos ? C.teal : C.orange }}>{pos ? "+" : "−"}{Math.abs(diff).toFixed(0)}%</b></div>
      <div className="t-hatch">
        <u style={{ left: pos ? "50%" : `${50 - w}%`, width: `${w}%`, background: pos ? C.teal : C.orange }} />
        <i style={{ left: "50%" }} />
      </div>
    </div>
  );
}

function ZoneBar({ label, pct, ms, color }) {
  return (
    <div className="t-zone">
      <div><span>{label} <em style={{ color }}>{Math.round(pct)}%</em></span><b>{hms(ms)}</b></div>
      <div className="t-hatch"><u style={{ left: 0, width: `${pct}%`, background: color }} /></div>
    </div>
  );
}

// ---------- page ----------
export default function TrackerDashboard({ history, devices, devOnline, latest, sensors, garden, alerts, now, onOpenSensor, onPage }) {
  const [range, setRange] = useState(3600);
  const online = devices.filter(devOnline);
  const main = devices.find(d => d.full);
  const L = main && devOnline(main) ? latest : null;

  // soil checks: drive the score, the monitor card and the checklist
  const checks = [
    garden != null && { label: "Moisture in good range", ok: garden >= 30 && garden <= 70, detail: `${Math.round(garden)}%` },
    L?.ph != null && { label: "pH in range (5.5–7.0)", ok: L.ph >= 5.5 && L.ph <= 7.0, detail: L.ph.toFixed(1) },
    L?.temp != null && { label: "Soil temperature normal", ok: L.temp >= 15 && L.temp <= 32, detail: `${L.temp.toFixed(1)}°C` },
    L?.ec != null && { label: "Conductivity detected", ok: L.ec > 0, detail: `${Math.round(L.ec)} µS` },
    devices.length > 0 && { label: "All sensors reporting", ok: online.length === devices.length, detail: `${online.length}/${devices.length}` },
  ].filter(Boolean);
  const passed = checks.filter(c => c.ok).length;
  const score = checks.length ? Math.round((passed / checks.length) * 100) : null;
  const allOk = checks.length > 0 && passed === checks.length;

  // moisture trend over the last hour (least squares, % per hour)
  const trendB = useMemo(() => buckets(history, now - 3600000, now, 12, ["moisture"]), [history, Math.floor(now / 10000)]);
  const slope = useMemo(() => {
    const p = trendB.filter(b => b.moisture != null).map(b => [(b.time - now) / 3600000, b.moisture]);
    if (p.length < 3) return null;
    const mx = p.reduce((a, q) => a + q[0], 0) / p.length, my = p.reduce((a, q) => a + q[1], 0) / p.length;
    const den = p.reduce((a, q) => a + (q[0] - mx) ** 2, 0);
    return den ? p.reduce((a, q) => a + (q[0] - mx) * (q[1] - my), 0) / den : null;
  }, [trendB]);
  const dryIn = garden != null && slope != null && slope < -0.2 && garden > 30 ? (garden - 30) / -slope : null;
  const orbSub = garden == null ? "waiting for sensors"
    : garden < 30 ? "water now" : dryIn != null ? `dry in ~${dryIn < 1 ? Math.round(dryIn * 60) + " min" : dryIn.toFixed(1) + " h"}`
    : slope != null && slope > 0.2 ? "getting wetter" : "holding steady";

  // time in each moisture zone, last hour
  const zones = useMemo(() => {
    const rs = history.filter(r => r.moisture != null && r.time > now - 3600000);
    const span = rs.length ? Math.min(3600000, now - rs[0].time) : 0;
    const n = rs.length || 1;
    const c = { wet: 0, good: 0, dry: 0 };
    rs.forEach(r => { c[moistState(r.moisture)]++; });
    return ["wet", "good", "dry"].map(k => ({ k, pct: (c[k] / n) * 100, ms: (c[k] / n) * span }));
  }, [history, Math.floor(now / 5000)]);

  const chart = useMemo(() => buckets(history, now - range * 1000, now, 8, ["moisture", "temp"]).map(b => ({
    ...b, moisture: b.moisture == null ? null : +b.moisture.toFixed(0), temp: b.temp == null ? null : +b.temp.toFixed(1),
  })), [history, range, Math.floor(now / 15000)]);

  const liveSensors = devices.filter(d => devOnline(d) && d.moisture != null);
  const npk = L ? [["N", L.n, C.teal], ["P", L.p, C.blue], ["K", L.k, C.slate]] : [];
  const npkMax = Math.max(1, ...npk.map(x => x[1] ?? 0));
  const phOk = L?.ph != null && L.ph >= 5.5 && L.ph <= 7.0;

  const top = alerts[0];
  const insight = top ? { title: top.title.split(" · ")[0], text: `${top.where}: ${top.title}. ${top.icon === "drop" && top.title.includes("low") ? "That spot needs water soon." : top.icon === "wifioff" ? "Check its power and Wi-Fi." : "Keep an eye on it."}` }
    : garden != null ? { title: "Garden in balance", text: `Average moisture is ${Math.round(garden)}% and ${orbSub}. Nothing needs doing right now.` }
    : { title: "Waiting for data", text: "Power on a sensor and its readings will appear here within seconds." };

  return (
    <div className="content trk">
      <div className="t-day">
        <button onClick={() => onPage("alerts")}><Icon name="bell" size={16} />{alerts.length}</button>
        <div className="t-day-pill">TODAY</div>
        <div className="t-day-batt"><i className={online.length ? "on" : ""} />{online.length}/{devices.length} live</div>
      </div>

      <div className="t-grid">
        <section className="t-card t-rings">
          <Ring pct={devices.length ? (online.length / devices.length) * 100 : 0} color={C.slate} value={`${online.length}/${devices.length}`} label="Online" onClick={() => onPage("sensors")} />
          <Ring pct={score} color={scoreColor(score)} value={score ?? "–"} unit={score == null ? "" : "%"} label="Soil score" onClick={() => main && onOpenSensor(main.id)} />
          <Ring pct={L?.temp != null ? (L.temp / 45) * 100 : 0} color={C.blue} value={L?.temp != null ? L.temp.toFixed(1) : "–"} label="Soil temp" onClick={() => main && onOpenSensor(main.id)} />
        </section>

        <section className="t-card t-orbcard">
          <Orb color={STATE[moistState(garden)]} value={garden == null ? "–" : Math.round(garden)} unit={garden == null ? "" : "%"}
            label="Garden moisture" sub={orbSub} subColor={STATE[moistState(garden)]} />
          <TickSlider value={slope} />
        </section>

        <section className="t-card t-insight">
          <div className="t-insight-box">
            <div><b>{insight.title}</b><p>{insight.text}</p></div>
            <span className="t-count"><Icon name="check" size={14} stroke={2.6} />{alerts.length}</span>
          </div>
          <div className="t-monitors">
            <button className="t-mon" onClick={() => main && onOpenSensor(main.id)}>
              <span>Soil monitor <Icon name="chev" size={13} /></span>
              <div><i className={!checks.length ? "" : allOk ? "ok" : "warn"}>{!checks.length ? "–" : allOk ? "✓" : "!"}</i>
                <p><b style={{ color: !checks.length ? "#8b949c" : allOk ? C.green : C.yellow }}>{!checks.length ? "No data" : allOk ? "Within range" : "Check soil"}</b>{checks.length ? `${passed}/${checks.length} metrics` : "waiting"}</p></div>
            </button>
            <button className="t-mon" onClick={() => onPage("alerts")}>
              <span>Alerts <Icon name="chev" size={13} /></span>
              <div><i className={alerts.length ? "warn" : "ok"}>{alerts.length || "✓"}</i>
                <p><b style={{ color: alerts.length ? C.orange : C.green }}>{alerts.length ? (alerts.some(a => a.sev === "critical") ? "Critical" : "Warning") : "All clear"}</b>{top ? ago(now - top.at) : "nothing new"}</p></div>
            </button>
          </div>
        </section>

        <section className="t-card t-gaugecard">
          <Gauge value={L?.ph} min={4} max={9} title="Soil pH" big={L?.ph != null ? L.ph.toFixed(1) : "–"} lo="4.0" hi="9.0"
            stops={[[0, [255, 59, 78]], [0.25, [255, 155, 26]], [0.4, [37, 224, 90]], [0.6, [37, 224, 90]], [0.8, [255, 208, 0]], [1, [154, 108, 255]]]}
            sub={L?.ph == null ? "no main sensor" : phOk ? "OPTIMAL" : L.ph < 5.5 ? "ACIDIC" : "ALKALINE"} subColor={phOk ? C.green : C.orange} />
        </section>

        <section className="t-card t-chartcard">
          <div className="t-head">
            <span>Moisture &amp; temperature</span>
            <div className="t-tabs">{[["1H", 3600], ["6H", 21600], ["24H", 86400]].map(([l, s]) => <button key={s} className={range === s ? "on" : ""} onClick={() => setRange(s)}>{l}</button>)}</div>
          </div>
          <div className="t-chart">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chart} margin={{ top: 24, right: 28, bottom: 0, left: 28 }}>
                <CartesianGrid vertical={false} stroke="#262a2f" />
                <XAxis dataKey="time" type="number" domain={["dataMin", "dataMax"]} ticks={chart.map(b => b.time)} axisLine={false} tickLine={false}
                  tickFormatter={t => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} tick={{ fontSize: 11, fill: "#8b949c" }} />
                <YAxis yAxisId="m" domain={[-35, 100]} hide />
                <YAxis yAxisId="t" domain={[d => d - 2, d => d + 14]} hide />
                <Line yAxisId="m" dataKey="moisture" stroke={C.green} strokeWidth={2} isAnimationActive={false} connectNulls
                  dot={{ r: 5, fill: "#16191c", stroke: C.green, strokeWidth: 2.5 }}>
                  <LabelList dataKey="moisture" position="top" offset={10} formatter={v => (v == null ? "" : `${v}%`)} fill={C.green} fontSize={12} fontWeight={700} />
                </Line>
                <Line yAxisId="t" dataKey="temp" stroke={C.blue} strokeWidth={2} isAnimationActive={false} connectNulls
                  dot={{ r: 5, fill: "#16191c", stroke: C.blue, strokeWidth: 2.5 }}>
                  <LabelList dataKey="temp" position="bottom" offset={10} formatter={v => (v == null ? "" : v)} fill={C.blue} fontSize={12} fontWeight={700} />
                </Line>
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="t-legend"><span><i style={{ background: C.green }} />Moisture %</span><span><i style={{ background: C.blue }} />Soil temp °C</span></div>
        </section>

        <section className="t-card">
          <div className="t-head"><span>Vs garden average</span></div>
          {liveSensors.map(d => <DevBar key={d.id} label={d.id} diff={d.moisture - (garden ?? d.moisture)} />)}
          {!liveSensors.length && <p className="t-empty">No sensors live right now.</p>}
        </section>

        <section className="t-card">
          <div className="t-head"><span>Moisture zones · last hour</span></div>
          <ZoneBar label="Wet (>70%)" pct={zones[0].pct} ms={zones[0].ms} color={C.blue} />
          <ZoneBar label="Good (30–70%)" pct={zones[1].pct} ms={zones[1].ms} color={C.green} />
          <ZoneBar label="Dry (<30%)" pct={zones[2].pct} ms={zones[2].ms} color={C.orange} />
        </section>

        <section className="t-card t-acts">
          <div className="t-head"><span>Your sensors</span><button onClick={() => onPage("sensors")}><Icon name="expand" size={15} /></button></div>
          {devices.map(d => {
            const on = devOnline(d), st = on ? moistState(d.moisture) : "none";
            return (
              <button key={d.id} className="t-act" onClick={() => onOpenSensor(d.id)}>
                <span className="t-chip" style={{ background: STATE[st] }}><Icon name={d.full ? "chip" : "drop"} size={16} />{d.moisture == null ? "–" : Math.round(d.moisture)}</span>
                <b>{d.id}</b>
                <small>{on ? moistLabel(d.moisture) : "Offline"}<br />{ago(now - d.time)}</small>
                <i style={{ background: STATE[st] }} />
              </button>
            );
          })}
          <div className="t-actbtns">
            <button onClick={() => onPage("map")}><Icon name="plus" size={15} />Add sensor</button>
            <button onClick={() => onPage("map")}><Icon name="map" size={15} />Open map</button>
          </div>
        </section>

        <section className="t-card t-checks">
          <div className="t-head"><span>Soil report</span><small>{L ? `${main.id} · ${ago(now - latest.time)}` : ""}</small></div>
          {checks.map(c => (
            <div key={c.label} className="t-check">
              <i className={c.ok ? "ok" : "bad"}>{c.ok ? "✓" : "!"}</i><span>{c.label}</span><b>{c.detail}</b>
            </div>
          ))}
          {!checks.length && <p className="t-empty">No readings yet.</p>}
        </section>

        <section className="t-card t-npk">
          <div className="t-head"><span>Nutrients</span><small>mg/kg</small></div>
          <div className="t-bars">
            {npk.length ? npk.map(([k, v, col]) => (
              <div key={k}>
                <small>{v ?? "–"}</small>
                <div><u style={{ height: `${Math.max(4, ((v ?? 0) / npkMax) * 100)}%`, background: `linear-gradient(180deg, ${col}, ${col}66)` }} /></div>
                <span>{k}</span>
              </div>
            )) : <p className="t-empty">Main sensor offline.</p>}
          </div>
        </section>

        <section className="t-card t-mapcard">
          <div className="t-head"><span>Garden map</span><button onClick={() => onPage("map")}>Edit <Icon name="chev" size={13} /></button></div>
          <div className="t-mapbox"><GardenMap compact sensors={sensors} now={now} offlineAfter={OFFLINE_AFTER * 2} garden={garden} /></div>
        </section>
      </div>
    </div>
  );
}
