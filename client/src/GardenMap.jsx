import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

// moisture % -> color: dry red, amber, green, wet blue
const STOPS = [
  [0,   [224, 85, 85]],
  [30,  [224, 146, 68]],
  [55,  [92, 188, 122]],
  [85,  [56, 160, 240]],
  [100, [56, 160, 240]],
];
function moistureRGB(m) {
  const x = Math.min(100, Math.max(0, m));
  for (let i = 1; i < STOPS.length; i++) {
    if (x <= STOPS[i][0]) {
      const [a, ca] = STOPS[i - 1], [b, cb] = STOPS[i];
      const t = (x - a) / (b - a);
      return ca.map((c, k) => Math.round(c + (cb[k] - c) * t));
    }
  }
  return STOPS[STOPS.length - 1][1];
}
const rgb = m => `rgb(${moistureRGB(m).join(",")})`;
const status = m => (m < 30 ? "Needs water" : m < 70 ? "Good" : "Wet");
const ago = ms => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)}m ago` : `${Math.round(s / 3600)}h ago`; };
const esc = t => String(t).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services";
const esri = (name, o = {}) => L.tileLayer(`${ESRI}/${name}/MapServer/tile/{z}/{y}/{x}`, { maxNativeZoom: 19, maxZoom: 21, attribution: "© Esri, Maxar, Earthstar Geographics", ...o });
// every map type you can pick from the layer switcher (all free, no key needed)
const baseMaps = () => ({
  "Satellite": esri("World_Imagery"),
  "Satellite (Clarity, sharper)": L.tileLayer("https://clarity.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxNativeZoom: 19, maxZoom: 21, attribution: "© Esri, Maxar" }),
  "Satellite + labels": L.layerGroup([esri("World_Imagery"), esri("Reference/World_Boundaries_and_Places", { maxNativeZoom: 19 }), esri("Reference/World_Transportation", { maxNativeZoom: 19 })]),
  "Streets": L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxNativeZoom: 19, maxZoom: 21, attribution: "© OpenStreetMap contributors" }),
  "Terrain": L.tileLayer("https://tile.opentopomap.org/{z}/{x}/{y}.png", { maxNativeZoom: 17, maxZoom: 21, attribution: "© OpenTopoMap, OpenStreetMap" }),
  "Dark": L.tileLayer("https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png", { maxNativeZoom: 19, maxZoom: 21, attribution: "© CARTO, OpenStreetMap contributors" }),
});

export const LS_KEY = "fs-layout";
const EMPTY = { center: null, zoom: null, pos: {}, areas: [] };
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

// is the point inside the polygon? (ray casting)
export function inside(pt, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [yi, xi] = poly[i], [yj, xj] = poly[j];
    if ((yi > pt.lat) !== (yj > pt.lat) && pt.lng < ((xj - xi) * (pt.lat - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
const centroid = pts => [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];

// keep only well-formed data (older versions saved x/y on a drawn plan)
function clean(l) {
  const pos = {};
  for (const [id, p] of Object.entries(l?.pos ?? {})) if (Number.isFinite(p?.lat) && Number.isFinite(p?.lng)) pos[id] = { lat: p.lat, lng: p.lng };
  const areas = (Array.isArray(l?.areas) ? l.areas : [])
    .filter(a => a && Array.isArray(a.pts) && a.pts.length >= 3 && a.pts.every(q => Array.isArray(q) && Number.isFinite(q[0]) && Number.isFinite(q[1])))
    .map(a => ({ id: String(a.id), name: String(a.name ?? "Area"), pts: a.pts.map(q => [q[0], q[1]]) }));
  return { center: l?.center ?? null, zoom: l?.zoom ?? null, pos, areas };
}

function pinHtml(s) {
  const c = s.online ? rgb(s.moisture) : "#6b6b6b";
  const num = s.online ? `${Math.round(s.moisture)}<small>%</small>` : "–";
  return `<div class="gpin${s.online ? "" : " off"}" style="--c:${c}"><b>${num}</b><span>${esc(s.id)}</span></div>`;
}
function tipHtml(s, now) {
  const row = (k, v) => `<div><i></i>${k}: <b>${v}</b></div>`;
  return `<div class="gtip-in"><div class="gtip-h"><u class="${s.online ? "on" : ""}"></u>${esc(s.id)}</div>`
    + row("Moisture", s.online ? `${Math.round(s.moisture)}% · ${status(s.moisture)}` : "–")
    + (s.temp != null ? row("Temp", `${s.temp.toFixed(1)}°C`) : "")
    + (s.ph != null ? row("pH", s.ph.toFixed(1)) : "")
    + row("Status", s.online ? "Live" : `Offline · ${ago(now - s.time)}`) + "</div>";
}

// full = the dedicated Garden Map page (set up area + sensors); otherwise a read-only card
export default function GardenMap({ sensors, now, offlineAfter, garden, full = false, compact = false, onSetup }) {
  const [layout, setLayout] = useState(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [zones, setZones] = useState(true);
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState("");
  const [query, setQuery] = useState("");
  const [drawing, setDrawing] = useState(false);
  const [dpts, setDpts] = useState([]);
  const [placing, setPlacing] = useState(null);   // id of the sensor waiting for a click on the map
  const [big, setBig] = useState(false);          // map fills the whole screen for easy editing
  const boxRef = useRef(null);
  const mapRef = useRef(null);
  const marks = useRef({});   // id -> { marker, circle, html }
  const layoutRef = useRef(layout);
  const dragging = useRef(null);
  const vdrag = useRef(false);
  const areaLayer = useRef(null);
  const drawLayer = useRef(null);
  const clickRef = useRef(() => {});
  const moveRef = useRef(() => {});
  const ready = useRef(false);
  layoutRef.current = layout;
  const edit = full;

  const placed = sensors.map(s => ({ ...s, online: now - s.time < offlineAfter }));
  const live = placed.filter(s => s.online);

  // ---- layout storage: server (shared) + this browser (survives server restarts) ----
  const push = next => {
    setSaved("Saving…");
    return fetch("/api/layout", {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next),
    }).then(r => { setSaved(r.ok ? "Saved ✓" : ""); setErr(r.ok ? "" : "Could not save layout"); })
      .catch(() => { setSaved(""); setErr("Could not save layout"); });
  };
  const save = next => {
    setLayout(next);
    try { localStorage.setItem(LS_KEY, JSON.stringify(next)); } catch {}
    push(next);
  };

  useEffect(() => {
    let local = null;
    try { local = clean(JSON.parse(localStorage.getItem(LS_KEY))); } catch {}
    const has = l => l && (l.center || Object.keys(l.pos).length > 0 || l.areas.length > 0);
    fetch("/api/layout").then(r => r.json()).then(s => {
      const server = clean(s);
      if (!has(server) && has(local)) { setLayout(local); push(local); }   // server was wiped: restore it
      else { setLayout(server); try { localStorage.setItem(LS_KEY, JSON.stringify(server)); } catch {} }
    }).catch(() => { if (local) setLayout(local); }).finally(() => setLoaded(true));
  }, []);

  // ---- create the map once ----
  useEffect(() => {
    const m = L.map(boxRef.current, { zoomControl: true, attributionControl: true, maxZoom: 21 }).setView([20, 0], 2);
    const bases = baseMaps();
    const savedBase = localStorage.getItem("fs-basemap");
    (bases[savedBase] ?? bases["Satellite"]).addTo(m);
    L.control.layers(bases, null, { position: "topright", collapsed: !full }).addTo(m);
    m.on("baselayerchange", e => { try { localStorage.setItem("fs-basemap", e.name); } catch {} });
    m.on("click", e => clickRef.current(e));
    m.on("moveend", () => moveRef.current());
    mapRef.current = m;
    setTimeout(() => m.invalidateSize(), 100);
    return () => { m.remove(); mapRef.current = null; marks.current = {}; areaLayer.current = null; drawLayer.current = null; ready.current = false; };
  }, []);

  // the map box changed size: let Leaflet re-measure, keeping the same spot centred
  useEffect(() => {
    const m = mapRef.current;
    if (!m) return;
    const c = m.getCenter();
    const t = setTimeout(() => { m.invalidateSize(); m.setView(c, m.getZoom(), { animate: false }); }, 60);
    const esc = e => { if (e.key === "Escape") { setDrawing(false); setDpts([]); setPlacing(null); setBig(false); } };
    if (big) window.addEventListener("keydown", esc);
    return () => { clearTimeout(t); window.removeEventListener("keydown", esc); };
  }, [big]);

  // jump to the saved view once the layout has loaded; only then start remembering where you pan
  useEffect(() => {
    const m = mapRef.current;
    if (!loaded || !m) return;
    if (layout.center && !m._fsViewSet) { m.setView(layout.center, layout.zoom ?? 19); m._fsViewSet = true; }
    setTimeout(() => { ready.current = true; }, 700);
  }, [loaded, layout.center]);

  moveRef.current = () => {
    if (!full || !ready.current) return;
    clearTimeout(moveRef.timer);
    moveRef.timer = setTimeout(() => {
      const m = mapRef.current;
      if (!m) return;
      const c = m.getCenter();
      save({ ...layoutRef.current, center: [c.lat, c.lng], zoom: m.getZoom() });
    }, 900);
  };

  clickRef.current = e => {
    if (!full) return;
    if (drawing) {
      if (dpts.length >= 3) {   // clicking the first point closes the shape
        const a = mapRef.current.latLngToContainerPoint(dpts[0]), b = mapRef.current.latLngToContainerPoint(e.latlng);
        if (a.distanceTo(b) < 14) { finish(); return; }
      }
      setDpts([...dpts, [e.latlng.lat, e.latlng.lng]]);
    } else if (placing) {
      save({ ...layout, pos: { ...layout.pos, [placing]: { lat: e.latlng.lat, lng: e.latlng.lng } } });
      setPlacing(null);
    }
  };

  // ---- sensor pins and moisture zones ----
  const key = placed.map(s => `${s.id}:${s.online}:${Math.round(s.moisture)}:${s.temp?.toFixed(1)}:${s.ph?.toFixed(1)}`).join("|") + `|${full}|${zones}|${JSON.stringify(layout.pos)}`;
  useEffect(() => {
    const m = mapRef.current;
    if (!m) return;
    const ids = new Set(placed.filter(s => layout.pos[s.id]).map(s => s.id));
    for (const id of Object.keys(marks.current)) {
      if (!ids.has(id)) { marks.current[id].marker.remove(); marks.current[id].circle?.remove(); delete marks.current[id]; }
    }
    placed.forEach(s => {
      const p = layout.pos[s.id];
      if (!p) return;   // not placed yet: it shows up in the list, not on the map
      let e = marks.current[s.id];
      if (!e) {
        const marker = L.marker([p.lat, p.lng], { draggable: false, icon: L.divIcon({ className: "gpin-wrap", html: "", iconSize: [0, 0] }) }).addTo(m);
        marker.on("dragstart", () => { dragging.current = s.id; });
        marker.on("drag", () => marks.current[s.id]?.circle?.setLatLng(marker.getLatLng()));
        marker.on("dragend", () => {
          dragging.current = null;
          const ll = marker.getLatLng();
          save({ ...layoutRef.current, pos: { ...layoutRef.current.pos, [s.id]: { lat: ll.lat, lng: ll.lng } } });
        });
        marker.bindTooltip("", { direction: "top", offset: [0, -40], className: "gtip", opacity: 1 });
        e = marks.current[s.id] = { marker, circle: null, html: "" };
      }
      if (dragging.current !== s.id) e.marker.setLatLng([p.lat, p.lng]);
      const html = pinHtml(s);
      if (html !== e.html && dragging.current !== s.id) { e.marker.setIcon(L.divIcon({ className: "gpin-wrap", html, iconSize: [0, 0] })); e.html = html; }
      e.marker.setTooltipContent(tipHtml(s, now));
      full ? e.marker.dragging.enable() : e.marker.dragging.disable();

      if (zones && s.online) {
        const c = rgb(s.moisture);
        if (!e.circle) e.circle = L.circle([p.lat, p.lng], { radius: 8, interactive: false, weight: 1 }).addTo(m);
        e.circle.setLatLng([p.lat, p.lng]).setStyle({ color: c, fillColor: c, fillOpacity: 0.35, opacity: 0.8 });
      } else if (e.circle) { e.circle.remove(); e.circle = null; }
    });
  }, [key, loaded]);

  // ---- areas ----
  const areaOf = s => { const p = layout.pos[s.id]; return p ? layout.areas.find(a => inside(p, a.pts)) : null; };
  const areaStats = layout.areas.map(a => {
    const inn = live.filter(s => layout.pos[s.id] && inside(layout.pos[s.id], a.pts));
    return { ...a, n: inn.length, avg: inn.length ? inn.reduce((t, s) => t + s.moisture, 0) / inn.length : null };
  });
  const areaKey = JSON.stringify(areaStats.map(a => [a.id, a.name, a.pts, a.avg == null ? null : Math.round(a.avg)])) + full;
  useEffect(() => {
    const m = mapRef.current;
    if (!m || vdrag.current) return;
    if (!areaLayer.current) areaLayer.current = L.layerGroup().addTo(m);
    const g = areaLayer.current;
    g.clearLayers();
    areaStats.forEach(a => {
      const col = a.avg == null ? "#5cbc7a" : rgb(a.avg);
      const poly = L.polygon(a.pts, { color: "#7dffa8", weight: 2.5, fillColor: col, fillOpacity: a.avg == null ? 0.1 : 0.28, interactive: false }).addTo(g);
      L.marker([Math.max(...a.pts.map(q => q[0])), centroid(a.pts)[1]], { interactive: false, icon: L.divIcon({ className: "garea-wrap", iconSize: [0, 0],
        html: `<div class="garea"><b>${esc(a.name)}</b>${a.avg == null ? "" : `<span style="--c:${col}">${Math.round(a.avg)}%</span>`}</div>` }) }).addTo(g);
      if (full) a.pts.forEach((pt, i) => {
        const h = L.marker(pt, { draggable: true, icon: L.divIcon({ className: "gvert-wrap", html: '<div class="gvert"></div>', iconSize: [0, 0] }) }).addTo(g);
        const moved = () => a.pts.map((q, k) => (k === i ? [h.getLatLng().lat, h.getLatLng().lng] : q));
        h.on("dragstart", () => { vdrag.current = true; });
        h.on("drag", () => poly.setLatLngs(moved()));
        h.on("dragend", () => {
          vdrag.current = false;
          const pts = moved();
          save({ ...layoutRef.current, areas: layoutRef.current.areas.map(x => (x.id === a.id ? { ...x, pts } : x)) });
        });
      });
    });
  }, [areaKey, loaded]);

  // the outline you are drawing right now
  useEffect(() => {
    const m = mapRef.current;
    if (!m) return;
    if (!drawLayer.current) drawLayer.current = L.layerGroup().addTo(m);
    const g = drawLayer.current;
    g.clearLayers();
    if (!dpts.length) return;
    L.polyline(dpts, { color: "#ffffff", weight: 2, dashArray: "6 6", interactive: false }).addTo(g);
    dpts.forEach((pt, i) => L.circleMarker(pt, { radius: i === 0 ? 8 : 5, color: "#7dffa8", fillColor: "#fff", fillOpacity: 1, weight: 3, interactive: false }).addTo(g));
  }, [dpts]);

  const startDraw = () => { setPlacing(null); setDrawing(true); setDpts([]); setErr(""); setBig(true); };
  const finish = () => {
    if (dpts.length < 3) { setErr("Click at least 3 points around the area"); return; }
    const name = `Plot ${LETTERS[layout.areas.length % 26]}`;
    save({ ...layout, areas: [...layout.areas, { id: Date.now().toString(36), name, pts: dpts }] });
    setDrawing(false); setDpts([]); setErr("");
  };
  const cancelDraw = () => { setDrawing(false); setDpts([]); setErr(""); };
  const rename = (id, name) => setLayout(l => ({ ...l, areas: l.areas.map(a => (a.id === id ? { ...a, name } : a)) }));
  const removeArea = id => save({ ...layout, areas: layout.areas.filter(a => a.id !== id) });
  const startPlace = id => { cancelDraw(); setPlacing(id); setErr(""); setBig(true); };
  const unplace = id => { const pos = { ...layout.pos }; delete pos[id]; save({ ...layout, pos }); };

  const find = async e => {
    e.preventDefault();
    if (!query.trim()) return;
    const ll = query.match(/^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/);   // "25.2048, 55.2708"
    if (ll) { mapRef.current.setView([+ll[1], +ll[2]], 19); setErr(""); return; }
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`);
      const [hit] = await r.json();
      if (hit) { mapRef.current.setView([+hit.lat, +hit.lon], 19); setErr(""); } else setErr("Address not found");
    } catch { setErr("Search failed"); }
  };
  const here = () => navigator.geolocation?.getCurrentPosition(
    p => mapRef.current.setView([p.coords.latitude, p.coords.longitude], 20),
    () => setErr("Could not get your location"),
  );

  const placingName = placing;
  const banner = drawing ? `Click each corner of the area (${dpts.length} so far). Click the first point or press “Finish area” to close it.`
    : placing ? `Click the map where “${placingName}” is installed`
    : !full && !layout.center && loaded ? "Open “Map setup” to find your garden and place your sensors."
    : "";

  // ---------- the pieces ----------
  const sensorRow = s => {
    const pos = layout.pos[s.id], area = areaOf(s);
    return (
      <div key={s.id} className={`grow${s.online ? "" : " off"}${placing === s.id ? " picking" : ""}`} style={{ "--c": s.online ? rgb(s.moisture) : "#6b6b6b" }}>
        <div className="grow-top">
          <i /><b>{s.id}</b>
          <em>{s.online ? status(s.moisture) : `Offline · ${ago(now - s.time)}`}</em>
          <strong>{s.online ? `${s.moisture.toFixed(0)}%` : "–"}</strong>
        </div>
        <div className="gbar"><u style={{ width: `${s.online ? s.moisture : 0}%` }} /></div>
        {full ? (
          <div className="gplace">
            <span>{!pos ? "⚠ not placed yet" : area ? `in ${area.name}` : "placed · not inside an area"}</span>
            {placing === s.id
              ? <button className="gbtn on" onClick={() => setPlacing(null)}>Click the map… (cancel)</button>
              : <>
                  <button className="gbtn" onClick={() => startPlace(s.id)}>{pos ? "↻ Move" : "📍 Place on map"}</button>
                  {pos && <button className="gbtn" onClick={() => unplace(s.id)} title="Remove from map">✕</button>}
                </>}
          </div>
        ) : !pos && <div className="gplace"><span>⚠ not placed on the map yet</span></div>}
      </div>
    );
  };
  const areaRow = a => (
    <div key={a.id} className="grow area" style={{ "--c": a.avg == null ? "#7dffa8" : rgb(a.avg) }}>
      <div className="grow-top">
        <i />
        {full
          ? <input className="gname" value={a.name} onChange={e => rename(a.id, e.target.value)} onBlur={() => save(layoutRef.current)} />
          : <b>{a.name}</b>}
        <em>{a.avg == null ? "no sensor inside" : `${status(a.avg)} · ${a.n} sensor${a.n > 1 ? "s" : ""}`}</em>
        {full ? <button className="gdel" onClick={() => removeArea(a.id)} title="Delete area">✕</button>
              : <strong>{a.avg == null ? "–" : `${a.avg.toFixed(0)}%`}</strong>}
      </div>
    </div>
  );
  const avgBox = (
    <div className="gavg" style={{ "--c": garden == null ? "#6b6b6b" : rgb(garden) }}>
      <small>Garden average</small>
      <b>{garden == null ? "–" : garden.toFixed(0)}<em>{garden == null ? "" : "%"}</em></b>
      <span>{garden == null ? "no sensors online" : `${status(garden)} · ${live.length} of ${placed.length} sensors online`}</span>
    </div>
  );
  const legend = (
    <div className="gkey">
      <span><i style={{ background: rgb(10) }} />Needs water <small>under 30%</small></span>
      <span><i style={{ background: rgb(50) }} />Good <small>30–70%</small></span>
      <span><i style={{ background: rgb(85) }} />Wet <small>over 70%</small></span>
    </div>
  );
  // floating tools shown on top of the large view
  const bigBar = full && big && (
    <div className="gbig-bar">
      <div className="gbig-group">
        <b className="gbig-title">Garden setup</b>
        {!drawing
          ? <button className="rtab active" onClick={startDraw}>▢ Draw area</button>
          : <>
              <button className="rtab active" onClick={finish}>✓ Finish area</button>
              <button className="rtab" onClick={() => setDpts(p => p.slice(0, -1))}>↶ Undo</button>
              <button className="rtab" onClick={cancelDraw}>✕ Cancel</button>
            </>}
      </div>
      {placed.length > 0 && (
        <div className="gbig-group">
          <small>Place sensor:</small>
          {placed.map(s => (
            <button key={s.id} className={`rtab${placing === s.id ? " active" : ""}`}
              onClick={() => (placing === s.id ? setPlacing(null) : startPlace(s.id))}>
              {layout.pos[s.id] ? "↻" : "📍"} {s.id}
            </button>
          ))}
        </div>
      )}
      <span className="gsaved">{saved}</span>
      <button className="rtab gbig-close" onClick={() => { cancelDraw(); setPlacing(null); setBig(false); }}>✕ Close large view</button>
    </div>
  );
  const mapBox = (
    <div className={`gmap-wrap${full ? " editing" : ""}${drawing || placing ? " drawing" : ""}${big ? " gbig" : ""}`}>
      <div ref={boxRef} className="gmap" />
      {bigBar}
      {full && !big && <button className="gbig-open" onClick={() => setBig(true)}>⛶ Large view</button>}
      {banner && <div className="gmap-banner">{banner}</div>}
      {big && err && <div className="gmap-banner gerr-banner">{err}</div>}
      {placed.length === 0 && <div className="gmap-empty">Waiting for the first sensor to report…</div>}
    </div>
  );

  // ---------- just the map (dashboard card) ----------
  if (compact) return mapBox;

  // ---------- dedicated page ----------
  if (full) {
    return (
      <div className="gpage">
        <div className="gpanel glass">
          <div className="gpanel-head">
            <div className="chart-title">Garden map setup</div>
            <span className="gsaved">{saved}</span>
          </div>

          <div className="gstep">
            <div className="gstep-title"><span>1</span>Find your garden</div>
            <form className="gfind" onSubmit={find}>
              <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Address, place, or 25.2048, 55.2708" />
              <button className="rtab" type="submit">Search</button>
              <button className="rtab" type="button" onClick={here}>📍 Me</button>
            </form>
            <small className="ghelp">Zoom in until you see your garden. Change the map type in the box on the map.</small>
          </div>

          <div className="gstep">
            <div className="gstep-title"><span>2</span>Outline your areas</div>
            <div className="gbtns">
              {!drawing
                ? <button className="rtab active" onClick={startDraw}>▢ Draw area</button>
                : <>
                    <button className="rtab active" onClick={finish}>✓ Finish area</button>
                    <button className="rtab" onClick={() => setDpts(p => p.slice(0, -1))}>↶ Undo</button>
                    <button className="rtab" onClick={cancelDraw}>✕ Cancel</button>
                  </>}
            </div>
            <small className="ghelp">Click the corners of each bed or plot on the map. Drag a white corner to adjust it.</small>
            {areaStats.map(areaRow)}
          </div>

          <div className="gstep">
            <div className="gstep-title"><span>3</span>Place your sensors</div>
            <small className="ghelp">Press “Place on map”, then click where that sensor is installed. You can drag a pin afterwards.</small>
            {placed.length === 0 && <small className="ghelp">No sensors have reported yet. Power them on and they will appear here.</small>}
            {placed.map(sensorRow)}
          </div>

          <div className="gstep">
            {avgBox}
            <button className={`rtab${zones ? " active" : ""}`} onClick={() => setZones(z => !z)} style={{ marginTop: 8 }}>Moisture zones around pins</button>
            {legend}
            {err && <div className="gerr">{err}</div>}
            <small className="ghelp">Everything saves automatically.</small>
          </div>
        </div>
        {mapBox}
      </div>
    );
  }

  // ---------- compact card on the dashboard ----------
  return (
    <div className="gmap-card glass">
      <div className="gmap-head">
        <div>
          <div className="chart-title">Garden map</div>
          <div className="gmap-sub">Live soil moisture across your garden</div>
        </div>
        <div className="gmap-tools">
          <button className={`rtab${zones ? " active" : ""}`} onClick={() => setZones(z => !z)}>Moisture zones</button>
          <button className="rtab active" onClick={onSetup}>✎ Map setup</button>
        </div>
      </div>
      <div className="gmap-body">
        {mapBox}
        <div className="gside">
          {avgBox}
          {areaStats.length > 0 && <div className="gside-title">Areas</div>}
          {areaStats.map(areaRow)}
          {placed.length > 0 && <div className="gside-title">Sensors</div>}
          {placed.map(sensorRow)}
          {legend}
        </div>
      </div>
    </div>
  );
}
