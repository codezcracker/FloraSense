import { useMemo, useState } from "react";
import { AreaChart, Area, XAxis, Tooltip, ResponsiveContainer, YAxis } from "recharts";
import GardenMap from "./GardenMap.jsx";
import GardenPlanPreview from "./GardenPlanPreview.jsx";
import { useLabels } from "./labels.js";
import PlantHero from "./PlantHero.jsx";
import Icon from "./icons.jsx";
import { ago } from "./metrics.js";
import { buckets, moistState, moistLabel, OFFLINE_AFTER } from "./garden.js";

const RANGES = [["1H", 3600], ["6H", 21600], ["24H", 86400], ["7D", 604800]];
const STATE_COLOR = { dry: "#d9822b", good: "#5a9e2f", wet: "#2f8fd0", none: "#8a978f" };
const SEV_LABEL = { critical: "Critical", warning: "Warning", info: "Info" };

function clock(ms, span) {
  const d = new Date(ms);
  return span > 86400 ? d.toLocaleDateString([], { weekday: "short" }).toLowerCase()
    : d.toLocaleTimeString([], { hour: "numeric", minute: span <= 3600 ? "2-digit" : undefined }).toLowerCase();
}

// tiny line chart for cards
export function Spark({ values, color, w = 110, h = 34 }) {
  const pts = values.filter(v => v != null).map((v, i) => [i, v]);
  if (pts.length < 2) return <svg className="spk" width={w} height={h} />;
  const lo = Math.min(...pts.map(p => p[1])), hi = Math.max(...pts.map(p => p[1]));
  const span = hi - lo || 1, n = pts.length - 1;
  const line = pts.map(([i, v], k) => `${k ? "L" : "M"}${((i / n) * w).toFixed(1)},${(h - 4 - ((v - lo) / span) * (h - 8)).toFixed(1)}`).join(" ");
  return (
    <svg className="spk" width={w} height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
      <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Tip({ active, payload }) {
  if (!active || !payload?.length || payload[0].value == null) return null;
  return <div className="l-tip">● {Math.round(payload[0].value)}%</div>;
}

export default function Dashboard({ history, devices, devOnline, latest, sensors, garden, alerts, now, onOpenSensor, onPage }) {
  const [range, setRange] = useState(3600);
  const { label } = useLabels();

  const online = devices.filter(devOnline);
  const main = devices.find(d => d.full);
  const mainOn = main && devOnline(main);
  const L = mainOn ? latest : null;
  const state = moistState(garden);

  const chart = useMemo(() => buckets(history, now - range * 1000, now, 48, ["moisture"]),
    [history, range, Math.floor(now / 15000)]);
  const devSpark = useMemo(() => {
    const out = {};
    for (const d of devices) out[d.id] = buckets(history.filter(r => r.device === d.id), now - 1800000, now, 24, ["moisture"]).map(b => b.moisture);
    return out;
  }, [history, devices.length, Math.floor(now / 10000)]);
  // waveform: every recent moisture reading as a bar
  const wave = useMemo(() => history.filter(r => r.moisture != null).slice(-64).map(r => r.moisture), [history]);

  const tempOk = L?.temp != null && L.temp >= 15 && L.temp <= 32;
  const phOk = L?.ph != null && L.ph >= 5.5 && L.ph <= 7.0;
  const phText = L?.ph == null ? "–" : `${L.ph.toFixed(1)} · ${phOk ? "Optimal" : L.ph < 5.5 ? "Acidic" : "Alkaline"}`;
  const tempText = L?.temp == null ? "–" : `${L.temp.toFixed(1)}°C`;

  const crit = alerts.filter(a => a.sev === "critical").length;
  const subtitle = !devices.length ? "Waiting for your sensors to report…"
    : crit ? "Some plants need water right now."
    : alerts.length ? "Mostly healthy, a few things to watch."
    : "Lush and healthy, everything in range.";

  const callouts = [
    { label: "Soil moisture", value: garden == null ? "–" : `${Math.round(garden)}% · ${moistLabel(garden)}`, x: 800, y: 150 },
    { label: "Soil health", value: !L ? "No main sensor" : L.ec === 0 ? "Dry · check probes" : phOk && tempOk ? "Balanced" : "Needs attention", x: 790, y: 455 },
    { label: "Soil temperature", value: tempText, x: 150, y: 520 },
  ];

  return (
    <div className="content lt">
      <div className="l-top">
        {/* hero */}
        <div className="l-hero">
          <PlantHero state={state} garden={garden} title={moistLabel(garden)} subtitle={subtitle} callouts={callouts}
            chips={<>
              <button className="l-chip" onClick={() => onPage("sensors")}><i className={online.length ? "on" : ""} />{online.length} of {devices.length} sensors live</button>
              <button className={`l-chip${alerts.length ? " warn" : ""}`} onClick={() => onPage("alerts")}>{alerts.length ? `${alerts.length} alert${alerts.length > 1 ? "s" : ""}` : "No alerts"}</button>
            </>} />
        </div>

        {/* right column */}
        <div className="l-side">
          <div className="l-card l-growth">
            <div className="l-head">
              <div><h3>Moisture Analysis</h3><p>Garden average over the last {RANGES.find(r => r[1] === range)[0].toLowerCase()}</p></div>
              <select value={range} onChange={e => setRange(+e.target.value)} className="l-select">
                {RANGES.map(([l, s]) => <option key={s} value={s}>{l}</option>)}
              </select>
            </div>
            <div className="l-growth-chart">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chart} margin={{ top: 30, right: 0, bottom: 0, left: 0 }}>
                  <defs>
                    <linearGradient id="lgf" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0" stopColor="#ffffff" stopOpacity=".75" /><stop offset="1" stopColor="#ffffff" stopOpacity=".15" />
                    </linearGradient>
                  </defs>
                  <YAxis hide domain={[0, 100]} />
                  <XAxis dataKey="time" type="number" domain={[now - range * 1000, now]} tickCount={6} tickFormatter={t => clock(t, range)}
                    padding={{ left: 24, right: 36 }} axisLine={false} tickLine={false} tick={{ fontSize: 13, fill: "rgba(30,50,20,0.55)" }} />
                  <Tooltip content={<Tip />} cursor={false} />
                  <Area type="monotone" dataKey="moisture" stroke="rgba(255,255,255,0.9)" strokeWidth={2} fill="url(#lgf)" connectNulls
                    dot={false} isAnimationActive={false} activeDot={{ r: 7, fill: "#111", stroke: "#fff", strokeWidth: 3 }} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="l-card">
            <div className="l-head">
              <div><h3>Soil Details</h3><p>Real-time conditions</p></div>
              <button className="l-round" onClick={() => onPage("sensors")} title="Open sensors"><Icon name="arrow" size={18} style={{ transform: "rotate(-45deg)" }} /></button>
            </div>
            <div className="l-tiles">
              <div className="l-tile"><Icon name="drop" size={20} /><b>Moisture</b><span>{garden == null ? "–" : `${Math.round(garden)}% · ${moistLabel(garden)}`}</span></div>
              <div className="l-tile"><Icon name="thermo" size={20} /><b>Temperature</b><span>{tempText}{L?.temp != null ? (tempOk ? " · Ideal" : " · Off") : ""}</span></div>
              <div className="l-tile"><Icon name="flask" size={20} /><b>Soil pH</b><span>{phText}</span></div>
              <div className="l-tile"><Icon name="leaf" size={20} /><b>Nutrients</b><span>{L ? `N ${L.n ?? "–"} · P ${L.p ?? "–"} · K ${L.k ?? "–"}` : "–"}</span></div>
            </div>
          </div>

          <div className="l-card l-mon">
            <div className="l-head">
              <div><h3>Sensors Monitored</h3><p>{online.length} of {devices.length} reporting live</p></div>
              <button className="l-play" onClick={() => onPage("sensors")} title="Open sensors"><Icon name="chev" size={20} stroke={2.6} /></button>
            </div>
            <div className="l-wave">
              {wave.map((m, i) => <i key={i} style={{ height: `${12 + m * 0.88}%`, opacity: 0.45 + (i / wave.length) * 0.55 }} className={i % 5 === 0 ? "g" : ""} />)}
              {!wave.length && <span>No readings yet</span>}
            </div>
            <div className="l-mon-foot">
              <span><i className={online.length ? "on" : ""} />{online.length ? "Live" : "Offline"}</span>
              <span>{history.length ? `last reading ${ago(now - history[history.length - 1].time)}` : ""}</span>
            </div>
          </div>
        </div>
      </div>

      {/* map + alerts */}
      <div className="l-row">
        <div className="l-card l-mapcard">
          <div className="l-head">
            <div><h3>Garden Map</h3><p>Hover a pin for its readings</p></div>
            <button className="l-round" onClick={() => onPage("designer")} title="Edit map"><Icon name="arrow" size={18} style={{ transform: "rotate(-45deg)" }} /></button>
          </div>
          <div className="l-map">
            <GardenMap compact sensors={sensors} now={now} offlineAfter={OFFLINE_AFTER * 2} garden={garden} />
          </div>
        </div>
        <div className="l-card">
          <div className="l-head">
            <div><h3>Recent Alerts</h3><p>Worked out live from your sensors</p></div>
            <button className="l-round" onClick={() => onPage("alerts")} title="All alerts"><Icon name="arrow" size={18} style={{ transform: "rotate(-45deg)" }} /></button>
          </div>
          <AlertList alerts={alerts.slice(0, 4)} now={now} onOpen={onOpenSensor} />
        </div>
      </div>

      {/* sensors */}
      <div className="l-card">
        <div className="l-head">
          <div><h3>Your Sensors</h3><p>Tap one for all its data</p></div>
        </div>
        <div className="l-sens-row">
          {devices.map(d => {
            const on = devOnline(d), st = on ? moistState(d.moisture) : "none";
            return (
              <button key={d.id} className="l-sens" onClick={() => onOpenSensor(d.id)}>
                <span className="l-sens-ic" style={{ "--c": STATE_COLOR[st] }}><Icon name={d.full ? "chip" : "drop"} size={24} /></span>
                <span className="l-sens-txt">
                  <b>{label(d.id)}</b>
                  <small><i style={{ background: on ? STATE_COLOR[st] : "#d9534f" }} />
                    {on ? `${d.moisture == null ? "–" : Math.round(d.moisture) + "%"} · ${moistLabel(d.moisture)}` : `Offline · ${ago(now - d.time)}`}</small>
                  <Spark values={devSpark[d.id] ?? []} color={STATE_COLOR[st]} w={120} h={22} />
                </span>
                <Icon name="chev" className="l-chev" />
              </button>
            );
          })}
          <button className="l-sens add" onClick={() => onPage("designer")}>
            <span className="l-sens-ic"><Icon name="plus" size={24} /></span>
            <span className="l-sens-txt"><b>Add sensor</b><small>Power it on, then place it on the map</small></span>
          </button>
        </div>
      </div>

      {/* custom garden design */}
      <GardenPlanPreview onOpen={() => onPage("designer")} />
    </div>
  );
}

export function AlertList({ alerts, now, onOpen }) {
  if (!alerts.length) {
    return (
      <div className="l-alerts">
        <div className="l-alert"><span className="l-al-ic info"><Icon name="check" size={18} /></span>
          <span><b>All good</b><small>Nothing needs your attention</small></span></div>
      </div>
    );
  }
  return (
    <div className="l-alerts">
      {alerts.map(a => (
        <button key={a.id} className="l-alert" onClick={() => onOpen?.(a.where)}>
          <span className={`l-al-ic ${a.sev}`}><Icon name={a.icon} size={18} /></span>
          <span><b>{a.title}</b><small>{a.where} · {ago(now - a.at)}</small></span>
          <em className={`l-sev ${a.sev}`}>{SEV_LABEL[a.sev]}</em>
          <Icon name="chev" className="l-chev" />
        </button>
      ))}
    </div>
  );
}
