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

const TILES = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const LS_KEY = "fs-layout";
const EMPTY = { center: null, zoom: null, pos: {} };

// sensors with no saved spot are spread around a point until you drag them
const spot = (c, i, n) => ({ lat: c.lat + (i % 2 ? -1 : 1) * 0.00003, lng: c.lng + (i - (n - 1) / 2) * 0.00008 });

// keep only well-formed positions (older versions saved x/y on a drawn plan)
function clean(l) {
  const pos = {};
  for (const [id, p] of Object.entries(l?.pos ?? {})) if (Number.isFinite(p?.lat) && Number.isFinite(p?.lng)) pos[id] = { lat: p.lat, lng: p.lng };
  return { center: l?.center ?? null, zoom: l?.zoom ?? null, pos };
}

function pinHtml(s) {
  const c = s.online ? rgb(s.moisture) : "#6b6b6b";
  const num = s.online ? `${Math.round(s.moisture)}<small>%</small>` : "–";
  return `<div class="gpin${s.online ? "" : " off"}" style="--c:${c}"><b>${num}</b><span>${esc(s.id)}</span></div>`;
}

export default function GardenMap({ sensors, now, offlineAfter, garden }) {
  const [layout, setLayout] = useState(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [edit, setEdit] = useState(false);
  const [zones, setZones] = useState(true);
  const [err, setErr] = useState("");
  const [query, setQuery] = useState("");
  const boxRef = useRef(null);
  const mapRef = useRef(null);
  const marks = useRef({});   // id -> { marker, circle, html }
  const layoutRef = useRef(layout);
  const dragging = useRef(null);
  layoutRef.current = layout;

  const placed = sensors.map(s => ({ ...s, online: now - s.time < offlineAfter }));
  const live = placed.filter(s => s.online);

  // ---- layout storage: server (shared) + this browser (survives server restarts) ----
  const push = next => fetch("/api/layout", {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next),
  }).then(r => setErr(r.ok ? "" : "Could not save layout")).catch(() => setErr("Could not save layout"));

  const save = next => {
    setLayout(next);
    try { localStorage.setItem(LS_KEY, JSON.stringify(next)); } catch {}
    push(next);
  };

  useEffect(() => {
    let local = null;
    try { local = clean(JSON.parse(localStorage.getItem(LS_KEY))); } catch {}
    fetch("/api/layout").then(r => r.json()).then(s => {
      const server = clean(s);
      const serverHas = server.center || Object.keys(server.pos).length > 0;
      const localHas = local && (local.center || Object.keys(local.pos).length > 0);
      if (!serverHas && localHas) { setLayout(local); push(local); }   // server was wiped: restore it
      else { setLayout(server); try { localStorage.setItem(LS_KEY, JSON.stringify(server)); } catch {} }
    }).catch(() => { if (local) setLayout(local); }).finally(() => setLoaded(true));
  }, []);

  // ---- create the map once ----
  useEffect(() => {
    const m = L.map(boxRef.current, { zoomControl: true, attributionControl: true, maxZoom: 21 }).setView([20, 0], 2);
    L.tileLayer(TILES, { maxNativeZoom: 19, maxZoom: 21, attribution: "Imagery © Esri, Maxar, Earthstar Geographics" }).addTo(m);
    mapRef.current = m;
    setTimeout(() => m.invalidateSize(), 100);
    return () => { m.remove(); mapRef.current = null; marks.current = {}; };
  }, []);

  // jump to the saved view once the layout has loaded
  useEffect(() => {
    const m = mapRef.current;
    if (!loaded || !m || !layout.center) return;
    if (!m._fsViewSet) { m.setView(layout.center, layout.zoom ?? 19); m._fsViewSet = true; }
  }, [loaded, layout.center]);

  // ---- keep pins and moisture zones in step with the data ----
  const key = placed.map(s => `${s.id}:${s.online}:${Math.round(s.moisture)}`).join("|") + `|${edit}|${zones}|${JSON.stringify(layout.pos)}`;
  useEffect(() => {
    const m = mapRef.current;
    if (!m) return;
    const centre = layout.center ? { lat: layout.center[0], lng: layout.center[1] } : m.getCenter();
    const ids = new Set(placed.map(s => s.id));
    for (const id of Object.keys(marks.current)) {
      if (!ids.has(id)) { marks.current[id].marker.remove(); marks.current[id].circle?.remove(); delete marks.current[id]; }
    }
    placed.forEach((s, i) => {
      const p = layout.pos[s.id] ?? spot(centre, i, placed.length);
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
        e = marks.current[s.id] = { marker, circle: null, html: "" };
      }
      if (dragging.current !== s.id) e.marker.setLatLng([p.lat, p.lng]);
      const html = pinHtml(s);
      if (html !== e.html && dragging.current !== s.id) { e.marker.setIcon(L.divIcon({ className: "gpin-wrap", html, iconSize: [0, 0] })); e.html = html; }
      edit ? e.marker.dragging.enable() : e.marker.dragging.disable();

      if (zones && s.online) {
        const c = rgb(s.moisture);
        if (!e.circle) e.circle = L.circle([p.lat, p.lng], { radius: 8, interactive: false, weight: 1 }).addTo(m);
        e.circle.setLatLng([p.lat, p.lng]).setStyle({ color: c, fillColor: c, fillOpacity: 0.35, opacity: 0.8 });
      } else if (e.circle) { e.circle.remove(); e.circle = null; }
    });
  }, [key, loaded]);

  const toggleEdit = () => {
    const m = mapRef.current;
    if (!edit) {
      // pins without a saved spot appear in the middle of what you are looking at
      const c = m.getCenter(), pos = { ...layout.pos };
      placed.forEach((s, i) => { if (!pos[s.id]) pos[s.id] = spot(c, i, placed.length); });
      setLayout({ ...layout, pos });
      setEdit(true);
    } else {
      const c = m.getCenter();
      save({ center: [c.lat, c.lng], zoom: m.getZoom(), pos: layoutRef.current.pos });
      setEdit(false);
    }
  };

  const find = async e => {
    e.preventDefault();
    if (!query.trim()) return;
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

  return (
    <div className="gmap-card glass">
      <div className="gmap-head">
        <div>
          <div className="chart-title">Garden map</div>
          <div className="gmap-sub">Live soil moisture on a satellite view of your garden</div>
        </div>
        <div className="gmap-tools">
          <button className={`rtab${zones ? " active" : ""}`} onClick={() => setZones(z => !z)}>Moisture zones</button>
          <button className={`rtab${edit ? " active" : ""}`} onClick={toggleEdit}>{edit ? "✓ Save layout" : "✥ Place sensors"}</button>
        </div>
      </div>

      {edit && (
        <form className="gfind" onSubmit={find}>
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search your address, then zoom in on your garden…" />
          <button className="rtab" type="submit">Search</button>
          <button className="rtab" type="button" onClick={here}>📍 My location</button>
        </form>
      )}

      <div className="gmap-body">
        <div className={`gmap-wrap${edit ? " editing" : ""}`}>
          <div ref={boxRef} className="gmap" />
          {(edit || !layout.center) && loaded && (
            <div className="gmap-banner">
              {edit ? "✥ Zoom in on your garden, then drag each pin to where that sensor really is. Press “Save layout” when done."
                    : "Press “Place sensors”, find your garden on the map and drag the pins onto it."}
            </div>
          )}
          {placed.length === 0 && <div className="gmap-empty">Waiting for the first sensor to report…</div>}
        </div>

        <div className="gside">
          <div className="gavg" style={{ "--c": garden == null ? "#6b6b6b" : rgb(garden) }}>
            <small>Garden average</small>
            <b>{garden == null ? "–" : garden.toFixed(0)}<em>{garden == null ? "" : "%"}</em></b>
            <span>{garden == null ? "no sensors online" : `${status(garden)} · ${live.length} of ${placed.length} sensors online`}</span>
          </div>
          {placed.map(s => (
            <div key={s.id} className={`grow${s.online ? "" : " off"}`} style={{ "--c": s.online ? rgb(s.moisture) : "#6b6b6b" }}>
              <div className="grow-top">
                <i /><b>{s.id}</b>
                <em>{s.online ? status(s.moisture) : `Offline · ${ago(now - s.time)}`}</em>
                <strong>{s.online ? `${s.moisture.toFixed(0)}%` : "–"}</strong>
              </div>
              <div className="gbar"><u style={{ width: `${s.online ? s.moisture : 0}%` }} /></div>
            </div>
          ))}
          <div className="gkey">
            <span><i style={{ background: rgb(10) }} />Needs water <small>under 30%</small></span>
            <span><i style={{ background: rgb(50) }} />Good <small>30–70%</small></span>
            <span><i style={{ background: rgb(85) }} />Wet <small>over 70%</small></span>
          </div>
          {err && <div className="gerr">{err}</div>}
        </div>
      </div>
    </div>
  );
}
