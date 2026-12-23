import { useEffect, useState, useMemo, lazy, Suspense } from "react";

import HoloView from "./HoloView.jsx";
import GardenMap from "./GardenMap.jsx";
import SensorsPage from "./SensorsPage.jsx";
import Dashboard, { AlertList } from "./Dashboard.jsx";
import TrackerDashboard from "./TrackerDashboard.jsx";
import Icon from "./icons.jsx";
import { ago } from "./metrics.js";
import { OFFLINE_AFTER, devOnlineAt, computeAlerts, useWeather } from "./garden.js";

const ARView = lazy(() => import("./ARView.jsx"));

// Add a new design here and it shows up in the Visuals menu
const DESIGNS = [
  { id: "classic", name: "Garden Dashboard", desc: "Plant view, map and live analytics" },
  { id: "track",   name: "Tracker",          desc: "Dark sport-tracker: rings, gauges, orb" },
  { id: "holo",    name: "Holo HUD",         desc: "Sci-fi bio-scanner, Jarvis style" },
];
const PAGES = [
  { id: "dash",    label: "Dashboard",  icon: "home" },
  { id: "map",     label: "Garden Map", icon: "map" },
  { id: "sensors", label: "Sensors",    icon: "sensor" },
  { id: "alerts",  label: "Alerts",     icon: "bell" },
];
const MAX_HISTORY = 5000;

function health(r) {
  if (!r) return "No data";
  if (r.ec === 0) return "Dry";
  if (r.ph >= 5.5 && r.ph <= 7.0 && r.temp >= 15 && r.temp <= 32) return "Healthy";
  return "Check";
}
function greeting(h) { return h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"; }

export default function App() {
  const [history, setHistory] = useState([]);
  const [latest,  setLatest]  = useState(null);
  const [now,     setNow]     = useState(Date.now());
  const [ready,   setReady]   = useState(false);
  const [view,    setView]    = useState(() => {
    const saved = new URLSearchParams(location.search).get("view") || localStorage.getItem("fs-view");
    return DESIGNS.some(d => d.id === saved) ? saved : "track";
  });
  const [menu,    setMenu]    = useState(false);
  const pickView = id => { setView(id); setMenu(false); setPage("dash"); localStorage.setItem("fs-view", id); };
  const [arMode,  setArMode]  = useState(false);
  // page lives in the URL (#sensors, #map…) so it survives a refresh and can be bookmarked
  const fromHash = () => { const h = location.hash.slice(1); return PAGES.some(p => p.id === h) ? h : "dash"; };
  const [page,    setPageState] = useState(fromHash);
  const setPage = id => { setPageState(id); history.replaceState(null, "", id === "dash" ? location.pathname : `#${id}`); };
  useEffect(() => { const f = () => setPageState(fromHash()); addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  const [picked,  setPicked]  = useState(null);     // sensor open on the Sensors page
  const openSensor = id => { setPicked(id); setPage("sensors"); };
  const weather = useWeather();
  // Tracker restyles every page, so it lives on <body>
  useEffect(() => { document.body.classList.toggle("track", view === "track"); }, [view]);

  // tick every second so "ago" text and online/offline status update live
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // SSE connection — real-time push from server the moment a sensor posts
  useEffect(() => {
    const es = new EventSource("/api/stream");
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

  // readings from the main (full) sensor only
  const mainHistory = useMemo(() => history.filter(r => r.ec != null), [history]);
  // newest reading of every device that reports moisture (temp/pH too for the main one)
  const sensors = useMemo(() => {
    const by = {};
    for (const r of history) if (r.moisture != null) by[r.device] = r;
    return Object.values(by).map(r => ({ id: r.device, moisture: r.moisture, time: r.time, temp: r.temp, ph: r.ph }));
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
  const devOnline = devOnlineAt(now);
  const onlineCount = devices.filter(devOnline).length;
  const liveSensors = sensors.filter(s => now - s.time < OFFLINE_AFTER * 2);
  const garden = liveSensors.length
    ? liveSensors.reduce((a, s) => a + s.moisture, 0) / liveSensors.length : null;
  const alerts = computeAlerts(devices, latest, devOnline, now);
  const crit = alerts.filter(a => a.sev === "critical").length;

  const age    = latest ? now - latest.time : null;
  const online = latest != null && age < OFFLINE_AFTER;
  const dry    = latest && latest.ec === 0;
  const v = (key, digits = 0) => {
    if (!latest || latest[key] == null) return "–";
    if (dry && ["ph", "n", "p", "k", "salinity", "tds"].includes(key)) return "–";
    return latest[key].toFixed(digits);
  };
  const hl = health(latest);
  const arData = {
    online, dry: Boolean(dry), healthy: hl === "Healthy",
    values: {
      health: !latest ? "–" : hl,
      temp: v("temp", 1), moisture: v("moisture", 1), ph: v("ph", 1), ec: v("ec"),
      npk: `${v("n")} · ${v("p")} · ${v("k")}`,
      salts: `${v("tds")} · ${v("salinity")}`,
    },
    footer: !latest ? "Waiting for sensor…" : `${online ? "Live" : "Disconnected"} · ${ago(age)}`,
    healthColor: online ? "#5cbc7a" : "#e05555",
  };

  const fullscreen = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.());
  const go = id => { setPage(id); setMenu(false); };

  return (
    <>
      <div className="bg" />
      <div className="shell">

        {/* round tool rail, like the reference */}
        <nav className="rail">
          <button className="rail-logo" onClick={() => go("dash")} title="FloraSense">
            <svg viewBox="0 0 48 48" aria-hidden="true">
              <path d="M24 42V20" stroke="#4c8b35" strokeWidth="3" strokeLinecap="round" />
              <path d="M24 24C24 13 30 6 40 5c0 11-6 18-16 19z" fill="#7cc24a" />
              <path d="M24 29C24 20 18 14 8 13c0 10 6 16 16 16z" fill="#4c9a35" />
            </svg>
          </button>
          <div className="rail-mid">
            {PAGES.map(p => (
              <button key={p.id} className={`rail-btn${page === p.id ? " active" : ""}`} onClick={() => go(p.id)} title={p.label}>
                <Icon name={p.icon} size={22} />
                {p.id === "alerts" && alerts.length > 0 && <em className={crit ? "crit" : ""}>{alerts.length}</em>}
              </button>
            ))}
          </div>
          <div className="rail-bottom">
            <button className={`rail-btn${menu ? " active" : ""}`} onClick={() => setMenu(m => !m)} title="Visuals"><Icon name="layers" size={22} /></button>
            <button className="rail-btn" onClick={() => setArMode(true)} title="AR View"><Icon name="camera" size={22} /></button>
          </div>
        </nav>

        <div className="main">
          <div className="topbar">
            <div className="tb-brand"><b>FloraSense</b><small>{greeting(new Date(now).getHours())}</small></div>
            <div className="tb-pills">
              {PAGES.map(p => (
                <button key={p.id} className={page === p.id ? "on" : ""} onClick={() => go(p.id)}>
                  {page === p.id && <i />}{p.label}
                  {p.id === "alerts" && alerts.length > 0 && <em className={crit ? "crit" : ""}>{alerts.length}</em>}
                </button>
              ))}
            </div>
            <div className="topbar-right">
              {weather ? (
                <div className="tb-weather">
                  <span><Icon name={weather.day ? "sun" : "cloud"} size={22} className="sun" /><b>{Math.round(weather.temp)}°C</b><small>{weather.place}</small></span>
                  <span><Icon name="drop" size={20} className="drop" /><b>{Math.round(weather.hum)}%</b><small>Humidity</small></span>
                  <span className="hide-md"><Icon name="wind" size={20} className="wind" /><b>{Math.round(weather.wind)}</b><small>km/h</small></span>
                </div>
              ) : (
                <button className="tb-weather hint" onClick={() => go("map")} title="Set your garden location on the map to see the weather">
                  <span><Icon name="sun" size={22} className="sun" /><small>Set garden location<br />to see weather</small></span>
                </button>
              )}
              <button className="tb-icon" onClick={() => go("alerts")} title="Alerts">
                <Icon name="bell" size={22} />{alerts.length > 0 && <u className={crit ? "crit" : ""} />}
              </button>
              <button className="tb-icon hide-sm" onClick={fullscreen} title="Full screen"><Icon name="expand" size={20} /></button>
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
          ) : page === "sensors" ? (
            <SensorsPage history={history} devices={devices} devOnline={devOnline} now={now}
              selected={picked} onSelect={setPicked} />
          ) : page === "alerts" ? (
            <div className="content">
              <div className="d-card glass alerts-page">
                <div className="d-head">
                  <Icon name="bell" className="d-head-ic" style={{ color: "#ff6b5b" }} />
                  <span className="d-title">Alerts · {alerts.length}</span>
                </div>
                <AlertList alerts={alerts} now={now} />
                <small className="alerts-note">Alerts are worked out live: a sensor going offline, moisture under 30% or over 85%,
                  pH outside 5.5–7.0, soil temperature over 32°C or under 10°C, or EC dropping to zero.</small>
              </div>
            </div>
          ) : view === "holo" ? (
            <HoloView latest={latest} history={mainHistory} online={online} now={now} />
          ) : view === "track" ? (
            <TrackerDashboard history={history} devices={devices} devOnline={devOnline} latest={latest}
              sensors={sensors} garden={garden} alerts={alerts} now={now}
              onOpenSensor={openSensor} onPage={go} />
          ) : (
            <Dashboard history={history} devices={devices} devOnline={devOnline} latest={latest}
              sensors={sensors} garden={garden} alerts={alerts} now={now}
              onOpenSensor={openSensor} onPage={go} />
          )}
        </div>

        {/* phone: floating bottom bar (tracker view) */}
        <div className="wbar">
          <nav>
            {PAGES.map(p => (
              <button key={p.id} className={page === p.id ? "on" : ""} onClick={() => go(p.id)}>
                <Icon name={p.icon} size={22} /><span>{p.label === "Garden Map" ? "Map" : p.label}</span>
                {p.id === "alerts" && alerts.length > 0 && <em>{alerts.length}</em>}
              </button>
            ))}
          </nav>
          <button onClick={() => setMenu(m => !m)} title="Visuals">
            <svg viewBox="0 0 48 48" width="30" height="30" aria-hidden="true">
              <path d="M24 42V20" stroke="#25e05a" strokeWidth="3" strokeLinecap="round" />
              <path d="M24 24C24 13 30 6 40 5c0 11-6 18-16 19z" fill="#25e05a" />
              <path d="M24 29C24 20 18 14 8 13c0 10 6 16 16 16z" fill="#1aa845" />
            </svg>
          </button>
        </div>
      </div>
    </>
  );
}
