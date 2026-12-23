import { useId, useMemo, useState } from "react";
import { LineChart, Line, XAxis, YAxis, ResponsiveContainer, LabelList, CartesianGrid } from "recharts";
import GardenMap from "./GardenMap.jsx";
import ParticleOrb, { ORB_STYLES } from "./ParticleOrb.jsx";
import Icon from "./icons.jsx";
import { ago } from "./metrics.js";
import { buckets, moistState, moistLabel, OFFLINE_AFTER } from "./garden.js";

const C = { green: "#3ee07f", teal: "#1fd1a0", blue: "#1a9bf0", slate: "#7fa3bd", yellow: "#ffd000", orange: "#ff9b1a", red: "#ff3b4e", purple: "#9a6cff" };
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
export const RING_STYLES = [
  { id: "segments", label: "Segments" },
  { id: "gradient", label: "Gradient" },
  { id: "split",    label: "Split" },
  { id: "neon",     label: "Neon" },
  { id: "sync",     label: "Sync" },
  { id: "outline",  label: "Outline" },
];

// point on a circle around (60,60); 0° = top, clockwise
const P = (deg, r) => [60 + r * Math.sin((deg * Math.PI) / 180), 60 - r * Math.cos((deg * Math.PI) / 180)];
function arc(from, to, r) {
  if (to - from >= 359.99) to = from + 359.99;
  const [x1, y1] = P(from, r), [x2, y2] = P(to, r);
  return `M${x1},${y1} A${r},${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x2},${y2}`;
}
// fixed specks for the Sync style
const SPECKS = Array.from({ length: 14 }, (_, i) => ({ a: (i * 137.5) % 360, r: 53 + ((i * 7) % 6), o: 0.25 + ((i * 13) % 5) / 10 }));

function Ring({ kind = "segments", pct, color, value, unit, label, split, onClick }) {
  const p = Math.max(0, Math.min(100, pct ?? 0));
  const id = useId().replace(/:/g, "");
  const glow = (a, b) => ({ filter: `drop-shadow(0 0 ${a}px ${color}) drop-shadow(0 0 ${b}px ${color}88)` });
  let body;

  if (kind === "segments") {
    // segmented 270° meter with a gap at the bottom
    const N = 30, A0 = 225, SPAN = 270, R = 50, on = Math.round((p / 100) * N);
    const seg = i => {
      const a = ((A0 - (i / N) * SPAN) * Math.PI) / 180, b = ((A0 - ((i + 0.68) / N) * SPAN) * Math.PI) / 180;
      return `M${60 + R * Math.cos(a)},${60 - R * Math.sin(a)} A${R},${R} 0 0 1 ${60 + R * Math.cos(b)},${60 - R * Math.sin(b)}`;
    };
    body = <>
      <g>{Array.from({ length: N }, (_, i) => i >= on && <path key={i} d={seg(i)} className="t-ring-seg" stroke="#2b3036" />)}</g>
      <g style={{ filter: `drop-shadow(0 0 4px ${color}66)` }}>{Array.from({ length: N }, (_, i) => i < on && <path key={i} d={seg(i)} className="t-ring-seg" stroke={color} />)}</g>
    </>;
  } else if (kind === "gradient") {
    // raised centre disc, open arc fading from a light tint into the colour
    body = <>
      <defs>
        <linearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity=".85" /><stop offset=".25" stopColor={color} stopOpacity=".7" /><stop offset="1" stopColor={color} />
        </linearGradient>
        <radialGradient id={`d${id}`} cx=".4" cy=".35" r=".75"><stop offset="0" stopColor="#2a2f35" /><stop offset="1" stopColor="#16191c" /></radialGradient>
      </defs>
      <circle cx="60" cy="60" r="57" fill="#1a1d21" />
      <circle cx="60" cy="60" r="39" fill={`url(#d${id})`} style={{ filter: "drop-shadow(0 6px 8px rgba(0,0,0,0.6))" }} />
      {p > 0 && <path d={arc(0, (p / 100) * 360, 48)} stroke={`url(#g${id})`} strokeWidth="6" strokeLinecap="round" fill="none" />}
    </>;
  } else if (kind === "split") {
    // thick arc on a grey track, value over max in the middle
    body = <>
      <circle cx="60" cy="60" r="50" fill="none" stroke="#2b3036" strokeWidth="8" />
      {p > 0 && <path d={arc(0, (p / 100) * 360, 50)} stroke={color} strokeWidth="8" strokeLinecap="round" fill="none" />}
    </>;
  } else if (kind === "neon") {
    // thin neon tube; the lit part glows hard
    body = <>
      <circle cx="60" cy="60" r="46" fill="none" stroke={color} strokeOpacity=".18" strokeWidth="2.5" />
      {p > 0 && <path d={arc(0, (p / 100) * 360, 46)} stroke={color} strokeWidth="3" strokeLinecap="round" fill="none" style={glow(3, 10)} />}
      {p > 0 && <path d={arc(0, (p / 100) * 360, 46)} stroke="#fff" strokeOpacity=".7" strokeWidth="1" strokeLinecap="round" fill="none" />}
    </>;
  } else if (kind === "sync") {
    // glowing arc, dashed inner ring, floating specks
    body = <>
      {SPECKS.map((d, i) => { const [x, y] = P(d.a, d.r); return <circle key={i} cx={x} cy={y} r=".9" fill="#fff" opacity={d.o * 0.5} />; })}
      <circle cx="60" cy="60" r="46" fill="none" stroke="#262a2f" strokeWidth="4" />
      <circle cx="60" cy="60" r="37" fill="none" stroke="#3a4048" strokeWidth="3" strokeDasharray="4 5" />
      {p > 0 && <path d={arc(0, (p / 100) * 360, 46)} stroke={color} strokeWidth="4" strokeLinecap="round" fill="none" style={glow(3, 8)} />}
    </>;
  } else {
    // outline: tinted disc, thin clean arc, coloured number
    body = <>
      <circle cx="60" cy="60" r="54" fill={color} fillOpacity=".07" />
      <circle cx="60" cy="60" r="44" fill="#14171a" style={{ filter: "drop-shadow(0 0 6px rgba(0,0,0,0.7))" }} />
      {p > 0 && <path d={arc(0, (p / 100) * 360, 50)} stroke={color} strokeWidth="3.5" fill="none" />}
    </>;
  }

  return (
    <button className={`t-ring k-${kind}`} onClick={onClick} style={{ "--rc": color }}>
      <div className="t-ring-box">
        <svg viewBox="0 0 120 120">{body}</svg>
        {kind === "split" && split
          ? <div className="t-split"><b>{split[0]}</b><i /><small>{split[1]}</small></div>
          : <div><b>{value}</b>{unit && <em>{unit}</em>}</div>}
      </div>
      <span>{label} <Icon name="chev" size={12} stroke={2.6} /></span>
    </button>
  );
}

// Pulse theme: smooth full ring
function RingFull({ pct, color, value, unit, label, onClick }) {
  const p = Math.max(0, Math.min(100, pct ?? 0));
  return (
    <button className="t-ring" onClick={onClick}>
      <div className="t-ring-box">
        <svg viewBox="0 0 120 120">
          <circle cx="60" cy="60" r="50" className="t-ring-track" />
          {p > 0 && <circle cx="60" cy="60" r="50" className="t-ring-val" stroke={color} style={{ filter: `drop-shadow(0 0 5px ${color}66)` }} pathLength="100" strokeDasharray={`${p} 100`} transform="rotate(-90 60 60)" />}
        </svg>
        <div><b>{value}</b>{unit && <em>{unit}</em>}</div>
      </div>
      <span>{label} <Icon name="chev" size={12} stroke={2.6} /></span>
    </button>
  );
}

function Orb({ style, color, value, unit, label, sub, subColor }) {
  return (
    <div className={`t-orb s-${style}`}>
      <ParticleOrb style={style} color={color} />
      <div>
        <b>{value}<em>{unit}</em></b>
        <span>{label}</span>
        <small style={{ color: subColor }}>{sub}</small>
      </div>
    </div>
  );
}

// curved gauge with a colour sweep and a marker
function Gauge({ value, min, max, stops, title, big, sub, subColor, lo, hi, smooth }) {
  const A0 = 215, A1 = -35, N = smooth ? 70 : 40, R = 92, cx = 120, cy = 118;
  const pt = (deg, r = R) => [cx + r * Math.cos((deg * Math.PI) / 180), cy - r * Math.sin((deg * Math.PI) / 180)];
  const segs = Array.from({ length: N }, (_, i) => {
    const a = lerp(A0, A1, i / N), b = lerp(A0, A1, (i + (smooth ? 1.08 : 0.7)) / N);
    const [x1, y1] = pt(a), [x2, y2] = pt(b);
    return <path key={i} d={`M${x1},${y1} A${R},${R} 0 0 1 ${x2},${y2}`} stroke={mix(stops, i / N)} strokeWidth={smooth ? 7 : 10} fill="none" />;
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

// row of blocks: from the middle out for +/- differences
const BLOCKS = 24;
function Blocks({ from, to, color }) {
  return (
    <div className="t-blocks">
      {Array.from({ length: BLOCKS }, (_, i) => {
        const lit = i >= from && i < to;
        return <i key={i} style={lit ? { background: color, boxShadow: `0 0 6px ${color}55` } : undefined} />;
      })}
    </div>
  );
}

function DevBar({ label, diff }) {
  const pos = diff >= 0, n = Math.min(BLOCKS / 2, Math.round((Math.abs(diff) / 50) * (BLOCKS / 2)));
  const half = BLOCKS / 2;
  return (
    <div className="t-dev">
      <div><span>{label}</span><b style={{ color: pos ? C.teal : C.orange }}>{pos ? "+" : "−"}{Math.abs(diff).toFixed(0)}%</b></div>
      <div className="t-blocks-wrap">
        <Blocks from={pos ? half : half - n} to={pos ? half + n : half} color={pos ? C.teal : C.orange} />
        <u className="t-blocks-mid" />
      </div>
    </div>
  );
}

// Pulse theme: striped bars
function HatchDev({ label, diff }) {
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
function HatchZone({ label, pct, ms, color }) {
  return (
    <div className="t-zone">
      <div><span>{label} <em style={{ color }}>{Math.round(pct)}%</em></span><b>{hms(ms)}</b></div>
      <div className="t-hatch"><u style={{ left: 0, width: `${pct}%`, background: color }} /></div>
    </div>
  );
}

function ZoneBar({ label, pct, ms, color }) {
  return (
    <div className="t-zone">
      <div><span>{label} <em style={{ color }}>{Math.round(pct)}%</em></span><b>{hms(ms)}</b></div>
      <Blocks from={0} to={Math.round((pct / 100) * BLOCKS)} color={color} />
    </div>
  );
}

// ---------- page ----------
export default function TrackerDashboard({ variant = "track", history, devices, devOnline, latest, sensors, garden, alerts, now, onOpenSensor, onPage }) {
  const [range, setRange] = useState(3600);
  const [orbStyle, setOrbStyle] = useState(() => {
    const s = new URLSearchParams(location.search).get("orb") || localStorage.getItem("fs-orb");
    return ORB_STYLES.some(o => o.id === s) ? s : "drop";
  });
  const pickOrb = id => { setOrbStyle(id); try { localStorage.setItem("fs-orb", id); } catch {} };
  // Pulse = the earlier look: smooth rings, plain sphere, striped bars, no effect options
  const pulse = variant === "pulse";
  const R_ = pulse ? RingFull : Ring, Dev = pulse ? HatchDev : DevBar, Zone = pulse ? HatchZone : ZoneBar;
  const orbNow = pulse ? "sphere" : orbStyle;
  const [ringStyle, setRingStyle] = useState(() => {
    const s = new URLSearchParams(location.search).get("ring") || localStorage.getItem("fs-ring");
    return RING_STYLES.some(o => o.id === s) ? s : "segments";
  });
  const pickRing = id => { setRingStyle(id); try { localStorage.setItem("fs-ring", id); } catch {} };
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
        <div className="t-day-pill">Today · {new Date(now).toLocaleDateString([], { month: "short", day: "numeric" })}</div>
        <div className="t-day-batt"><i className={online.length ? "on" : ""} />{online.length}/{devices.length} live</div>
      </div>

      <div className="t-grid">
        <section className="t-card t-rings">
          {!pulse && <div className="t-orb-styles t-ring-styles" role="tablist" aria-label="Ring style">
            {RING_STYLES.map(o => (
              <button key={o.id} role="tab" aria-selected={ringStyle === o.id} className={ringStyle === o.id ? "on" : ""} onClick={() => pickRing(o.id)}>{o.label}</button>
            ))}
          </div>}
          <R_ kind={ringStyle} pct={devices.length ? (online.length / devices.length) * 100 : 0} color={C.slate} value={`${online.length}/${devices.length}`}
            split={[online.length, `of ${devices.length}`]} label="Online" onClick={() => onPage("sensors")} />
          <R_ kind={ringStyle} pct={score} color={scoreColor(score)} value={score ?? "–"} unit={score == null ? "" : "%"}
            split={[score == null ? "–" : `${score}%`, "100%"]} label="Soil score" onClick={() => main && onOpenSensor(main.id)} />
          <R_ kind={ringStyle} pct={L?.temp != null ? (L.temp / 45) * 100 : 0} color={C.blue} value={L?.temp != null ? L.temp.toFixed(1) : "–"}
            split={[L?.temp != null ? `${L.temp.toFixed(1)}°` : "–", "45°C"]} label="Soil temp" onClick={() => main && onOpenSensor(main.id)} />
        </section>

        <section className="t-card t-orbcard">
          {!pulse && <div className="t-orb-styles" role="tablist" aria-label="Moisture visual style">
            {ORB_STYLES.map(o => (
              <button key={o.id} role="tab" aria-selected={orbStyle === o.id} className={orbStyle === o.id ? "on" : ""} onClick={() => pickOrb(o.id)}>{o.label}</button>
            ))}
          </div>}
          <Orb style={orbNow} color={STATE[moistState(garden)]} value={garden == null ? "–" : Math.round(garden)} unit={garden == null ? "" : "%"}
            label="Garden moisture" sub={orbSub} subColor={STATE[moistState(garden)]} />
          <TickSlider value={slope} />
        </section>

        <section className="t-card t-insight">
          <div className="t-insight-box">
            <div><b>{insight.title}</b><p>{insight.text}</p></div>
            <span className={`t-count${pulse ? " plain" : ""}`} title={`${alerts.length} alert${alerts.length === 1 ? "" : "s"}`}><Icon name={pulse ? "check" : "leaf"} size={pulse ? 14 : 16} stroke={pulse ? 2.6 : 2.2} />{alerts.length}</span>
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
          <Gauge smooth={pulse} value={L?.ph} min={4} max={9} title="Soil pH" big={L?.ph != null ? L.ph.toFixed(1) : "–"} lo="4.0" hi="9.0"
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
          {liveSensors.map(d => <Dev key={d.id} label={d.id} diff={d.moisture - (garden ?? d.moisture)} />)}
          {!liveSensors.length && <p className="t-empty">No sensors live right now.</p>}
        </section>

        <section className="t-card">
          <div className="t-head"><span>Moisture zones · last hour</span></div>
          <Zone label="Wet (>70%)" pct={zones[0].pct} ms={zones[0].ms} color={C.blue} />
          <Zone label="Good (30–70%)" pct={zones[1].pct} ms={zones[1].ms} color={C.green} />
          <Zone label="Dry (<30%)" pct={zones[2].pct} ms={zones[2].ms} color={C.orange} />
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
