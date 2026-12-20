import { useEffect, useRef, useState } from "react";
import "./holo.css";

const GAUGES = [
  { key: "moisture", label: "MOISTURE",  unit: "%",     max: 100,  digits: 1, color: "#38e8ff" },
  { key: "temp",     label: "SOIL TEMP", unit: "°C",    max: 50,   digits: 1, color: "#ffb454" },
  { key: "ec",       label: "EC",        unit: "µS/cm", max: 2000, digits: 0, color: "#ff6ad5" },
  { key: "ph",       label: "pH",        unit: "",      max: 14,   digits: 1, color: "#b6ff5c" },
];
const NPK = [
  { key: "n", label: "NITROGEN",   color: "#b6ff5c" },
  { key: "p", label: "PHOSPHORUS", color: "#a78bfa" },
  { key: "k", label: "POTASSIUM",  color: "#ffb454" },
];
const METERS = [
  { key: "tds",      label: "TDS",      unit: "mg/L", max: 1000, color: "#38e8ff" },
  { key: "salinity", label: "SALINITY", unit: "mg/L", max: 1000, color: "#ff6ad5" },
];
const TICKS = Array.from({ length: 72 }, (_, i) => i);
const clock = ms => new Date(ms).toLocaleTimeString([], { hour12: false });

function healthScore(r) {
  if (!r) return null;
  const checks = [r.ec > 0, r.ph >= 5.5 && r.ph <= 7, r.temp >= 15 && r.temp <= 32];
  if (r.moisture != null) checks.push(r.moisture >= 30 && r.moisture <= 80);
  return Math.round((checks.filter(Boolean).length / checks.length) * 100);
}

// Glowing motes drifting upward, like the forest in Avatar
function Particles({ lost }) {
  const ref = useRef(null);
  const lostRef = useRef(lost);
  lostRef.current = lost;

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas.getContext("2d");
    let w, h, frame;
    const resize = () => {
      const box = canvas.getBoundingClientRect();
      w = canvas.width = box.width;
      h = canvas.height = box.height;
    };
    resize();
    window.addEventListener("resize", resize);

    const dots = Array.from({ length: 45 }, () => ({
      x: Math.random(), y: Math.random(), r: 1 + Math.random() * 2.2,
      speed: 0.03 + Math.random() * 0.08, phase: Math.random() * 6.28, color: Math.floor(Math.random() * 3),
    }));
    const normal = [[56, 232, 255], [182, 255, 92], [255, 106, 213]];
    const alarm  = [[255, 77, 94], [255, 150, 90], [255, 77, 94]];

    const draw = t => {
      ctx.clearRect(0, 0, w, h);
      const palette = lostRef.current ? alarm : normal;
      for (const d of dots) {
        d.y -= d.speed * 0.004;
        if (d.y < -0.02) { d.y = 1.02; d.x = Math.random(); }
        const [r, g, b] = palette[d.color];
        ctx.beginPath();
        ctx.arc(d.x * w + Math.sin(t / 2000 + d.phase) * 14, d.y * h, d.r, 0, 7);
        ctx.fillStyle = `rgba(${r},${g},${b},${0.25 + 0.55 * Math.abs(Math.sin(t / 1200 + d.phase))})`;
        ctx.shadowColor = `rgb(${r},${g},${b})`;
        ctx.shadowBlur = 12;
        ctx.fill();
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("resize", resize); };
  }, []);

  return <canvas ref={ref} className="holo-particles" />;
}

function Gauge({ g, value, active, onClick }) {
  const R = 46, C = 2 * Math.PI * R, ARC = C * 0.75; // 270-degree arc
  const frac = value == null ? 0 : Math.min(1, Math.max(0, value / g.max));
  return (
    <button className={`hg${active ? " active" : ""}`} style={{ "--c": g.color }} onClick={onClick}>
      <svg viewBox="0 0 120 120">
        <circle className="hg-track" cx="60" cy="60" r={R} strokeDasharray={`${ARC} ${C}`} transform="rotate(135 60 60)" />
        <circle className="hg-bar" cx="60" cy="60" r={R} strokeDasharray={`${ARC} ${C}`}
          strokeDashoffset={ARC * (1 - frac)} transform="rotate(135 60 60)" />
        <text x="60" y="63" className="hg-val">{value == null ? "--" : value.toFixed(g.digits)}</text>
        <text x="60" y="80" className="hg-unit">{g.unit}</text>
      </svg>
      <span className="hg-label">{g.label}</span>
    </button>
  );
}

export default function HoloView({ latest, history, online, now }) {
  const [active, setActive] = useState("ec");
  const lost = !online && latest != null;
  const age = latest ? now - latest.time : null;
  const val = key => (latest && latest[key] != null ? latest[key] : null);
  const score = healthScore(latest);
  const sel = GAUGES.find(g => g.key === active);

  const points = history.filter(r => r[active] != null).slice(-80);
  let scope = null;
  if (points.length > 1) {
    const vals = points.map(r => r[active]);
    const lo = Math.min(...vals), span = Math.max(...vals) - lo || 1;
    scope = points
      .map((r, i) => `${((i / (points.length - 1)) * 600).toFixed(1)},${(70 - ((r[active] - lo) / span) * 60).toFixed(1)}`)
      .join(" ");
  }

  const status = online ? "SYSTEM ONLINE" : latest ? "SIGNAL LOST" : "AWAITING SIGNAL";

  return (
    <div className={`holo${lost ? " lost" : ""}${online ? " online" : ""}`}>
      <Particles lost={lost} />
      <div className="holo-floor" />
      <div className="holo-scan" />

      <header className="holo-top">
        <div>
          <div className="holo-title">FLORASENSE // BIO-SCAN</div>
          <div className="holo-sub">SOIL NODE {latest?.device?.toUpperCase() ?? "SOIL-1"}</div>
        </div>
        <div className="holo-status"><i />{status}</div>
        <div className="holo-clock">
          <b>{clock(now)}</b>
          <span>{age == null ? "NO DATA" : `LAST PACKET ${Math.round(age / 1000)}S AGO`}</span>
        </div>
      </header>

      <section className="holo-left">
        <div className="hp">
          <h4>VITAL SIGNS</h4>
          <div className="hg-grid">
            {GAUGES.map(g => (
              <Gauge key={g.key} g={g} value={val(g.key)} active={active === g.key} onClick={() => setActive(g.key)} />
            ))}
          </div>
        </div>
      </section>

      <section className="holo-core">
        <svg viewBox="0 0 520 520">
          <defs>
            <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="3.5" result="b" />
              <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
            </filter>
            <radialGradient id="coreGlow"><stop offset="0" stopColor="currentColor" stopOpacity="0.22" /><stop offset="1" stopColor="currentColor" stopOpacity="0" /></radialGradient>
          </defs>
          <circle cx="260" cy="260" r="215" fill="url(#coreGlow)" />
          <g className="spin slow" filter="url(#glow)">
            <circle cx="260" cy="260" r="236" className="ring dash" />
          </g>
          <g className="spin rev" filter="url(#glow)">
            {TICKS.map(i => (
              <line key={i} x1="260" y1={i % 6 ? 36 : 28} x2="260" y2="44" className="tick"
                transform={`rotate(${i * 5} 260 260)`} />
            ))}
          </g>
          <g className="spin mid" filter="url(#glow)">
            <circle cx="260" cy="260" r="196" className="ring arcs" />
          </g>
          <circle cx="260" cy="260" r="150" className="ring solid" filter="url(#glow)" />

          <text x="260" y="168" className="core-label">BIO-HEALTH</text>
          <text x="260" y="212" className="core-score">{score == null ? "--" : `${score}%`}</text>

          <g className="plant" filter="url(#glow)">
            <ellipse cx="260" cy="388" rx="78" ry="12" className="ground" />
            <path d="M260 388 C255 340 268 300 260 246" className="stem" />
            <path d="M262 350 C300 345 318 322 322 306 C292 306 266 322 262 350Z" className="leaf l1" />
            <path d="M258 335 C220 332 202 308 198 292 C228 292 254 308 258 335Z" className="leaf l2" />
            <path d="M263 306 C296 298 308 278 310 264 C284 266 266 282 263 306Z" className="leaf l3" />
            <path d="M259 290 C230 284 220 266 218 254 C242 256 256 270 259 290Z" className="leaf l4" />
            <path d="M260 246 C250 232 252 222 260 214 C268 222 270 232 260 246Z" className="leaf l5" />
            <path d="M260 388 C250 410 236 420 224 432 M260 388 C262 414 268 424 270 440 M260 388 C274 408 290 418 302 430" className="root" />
          </g>
        </svg>
        {lost && <div className="holo-alert">⚠ SIGNAL LOST — CHECK POWER AND WIFI</div>}
        {!latest && <div className="holo-alert wait">SCANNING FOR DEVICE…</div>}
      </section>

      <section className="holo-right">
        <div className="hp">
          <h4>NUTRIENTS · mg/kg</h4>
          <div className="npk-bars">
            {NPK.map(b => {
              const v = val(b.key);
              const filled = v == null ? 0 : Math.round(Math.min(1, v / 300) * 12);
              return (
                <div key={b.key} className="nb" style={{ "--c": b.color }}>
                  <div className="nb-seg">
                    {Array.from({ length: 12 }, (_, i) => <i key={i} className={i < filled ? "on" : ""} />)}
                  </div>
                  <b>{v == null ? "--" : v}</b>
                  <span>{b.label}</span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="hp">
          <h4>DISSOLVED</h4>
          {METERS.map(m => {
            const v = val(m.key);
            return (
              <div key={m.key} className="hm" style={{ "--c": m.color }}>
                <div><span>{m.label}</span><b>{v == null ? "--" : `${v} ${m.unit}`}</b></div>
                <div className="hm-bar"><i style={{ width: `${v == null ? 0 : Math.min(100, (v / m.max) * 100)}%` }} /></div>
              </div>
            );
          })}
        </div>

        <div className="hp holo-log">
          <h4>DATA STREAM</h4>
          {history.slice(-6).reverse().map(r => (
            <div key={r.time}>{clock(r.time)} · M {r.moisture?.toFixed(1) ?? "--"} T {r.temp?.toFixed(1) ?? "--"} EC {r.ec == null ? "--" : Math.round(r.ec)} pH {r.ph?.toFixed(1) ?? "--"}</div>
          ))}
          {history.length === 0 && <div>— no packets —</div>}
        </div>
      </section>

      <section className="holo-bottom hp">
        <h4>WAVEFORM · {sel.label} <small>tap a gauge to change</small></h4>
        <svg viewBox="0 0 600 80" preserveAspectRatio="none">
          {[20, 40, 60].map(y => <line key={y} x1="0" x2="600" y1={y} y2={y} className="scope-grid" />)}
          {scope
            ? <polyline points={scope} fill="none" stroke={sel.color} strokeWidth="2" vectorEffect="non-scaling-stroke" filter="url(#glow)" />
            : <text x="300" y="45" className="scope-empty">NO SIGNAL</text>}
        </svg>
      </section>
    </div>
  );
}
