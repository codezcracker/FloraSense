// Garden location: a map picker, and a satellite underlay synced to the plan's pan/zoom.
import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

const SAT = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const satLayer = () => L.tileLayer(SAT, { maxNativeZoom: 19, maxZoom: 23, attribution: "© Esri, Maxar" });
const M_PER_DEG = 111320;
// metres per pixel at zoom z: 156543.03 · cos(lat) / 2^z  →  zoom for k px/metre
const zoomFor = (lat, k) => Math.log2(156543.03 * Math.cos((lat * Math.PI) / 180) * k);
// garden-local metres (origin top-left, x east, y south) → lat/lng; geo is the garden centre
export function toLatLng(geo, g, x, y) {
  const dx = x - g.w / 2, dy = y - g.h / 2;
  return [geo.lat - dy / M_PER_DEG, geo.lng + dx / (M_PER_DEG * Math.cos((geo.lat * Math.PI) / 180))];
}

// satellite imagery behind the SVG plan
export function SatUnderlay({ geo, g, view, box }) {
  const el = useRef(null), map = useRef(null);
  useEffect(() => {
    map.current = L.map(el.current, { zoomControl: false, attributionControl: true, dragging: false, scrollWheelZoom: false, doubleClickZoom: false,
      boxZoom: false, keyboard: false, touchZoom: false, zoomSnap: 0, fadeAnimation: false, zoomAnimation: false, inertia: false });
    satLayer().addTo(map.current);
    return () => map.current.remove();
  }, []);
  useEffect(() => {
    const b = box.current, m = map.current;
    if (!b || !m) return;
    m.invalidateSize({ animate: false });
    const W = b.clientWidth, H = b.clientHeight;
    const cx = (W / 2 - view.x) / view.k, cy = (H / 2 - view.y) / view.k;   // metres at the canvas centre
    m.setView(toLatLng(geo, g, cx, cy), zoomFor(geo.lat, view.k), { animate: false });
  }, [geo.lat, geo.lng, g.w, g.h, view.k, view.x, view.y]);
  return <div ref={el} className="dz-sat" aria-hidden="true" />;
}

// full-screen picker: move the map so the dashed garden outline sits on your plot
export function GeoPicker({ g, geo, onSave, onClose }) {
  const el = useRef(null), map = useRef(null);
  const [q, setQ] = useState(""), [msg, setMsg] = useState(""), [z, setZ] = useState(0);
  useEffect(() => {
    const m = L.map(el.current, { zoomSnap: 0.25, maxZoom: 23 });
    map.current = m;
    satLayer().addTo(m);
    L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}", { maxNativeZoom: 19, maxZoom: 23 }).addTo(m);
    if (geo) m.setView([geo.lat, geo.lng], 19);
    else {
      m.setView([20, 0], 2);
      navigator.geolocation?.getCurrentPosition(p => m.setView([p.coords.latitude, p.coords.longitude], 19), () => {}, { timeout: 8000 });
    }
    const upd = () => setZ(m.getZoom());
    m.on("zoom move", upd); upd();
    return () => m.remove();
  }, []);
  const m = map.current;
  // garden outline size on screen, in px
  const c = m?.getCenter();
  const kpx = c ? 1 / (156543.03 * Math.cos((c.lat * Math.PI) / 180) / 2 ** z) : 0;
  const ow = g.w * kpx, oh = g.h * kpx;
  const search = async e => {
    e.preventDefault();
    if (!q.trim()) return;
    setMsg("Searching…");
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`);
      const [hit] = await r.json();
      if (!hit) return setMsg("No place found");
      map.current.setView([+hit.lat, +hit.lon], 18); setMsg("");
    } catch { setMsg("Search failed"); }
  };
  const mine = () => {
    setMsg("Finding you…");
    navigator.geolocation?.getCurrentPosition(p => { map.current.setView([p.coords.latitude, p.coords.longitude], 19); setMsg(""); },
      () => setMsg("Location not allowed"), { timeout: 10000 });
  };
  return (
    <div className="dz-geo" role="dialog" aria-label="Garden location">
      <div className="dz-geo-box">
        <div className="dz-geo-top">
          <form onSubmit={search}><input className="dz-input" placeholder="Search address or place…" value={q} onChange={e => setQ(e.target.value)} /></form>
          <button className="dz-tog" onClick={mine}>My location</button>
          <span className="dz-hint">{msg || `Move and zoom the map so the dashed ${g.w} × ${g.h} m outline covers your garden.`}</span>
        </div>
        <div className="dz-geo-map">
          <div ref={el} />
          {ow > 4 && <div className="dz-geo-outline" style={{ width: ow, height: oh }}><span>{g.name}</span>
            <svg viewBox={`0 0 ${g.w} ${g.h}`} preserveAspectRatio="none"><polygon points={(g.outline ?? [[0, 0], [g.w, 0], [g.w, g.h], [0, g.h]]).map(p => p.join(",")).join(" ")} vectorEffect="non-scaling-stroke" /></svg></div>}
          {ow <= 4 && <div className="dz-geo-pin">📍 zoom in</div>}
        </div>
        <div className="dz-geo-bot">
          {geo && <button className="dz-link" onClick={() => onSave(null)}>Remove location</button>}
          <span style={{ flex: 1 }} />
          <button className="dz-tog" onClick={onClose}>Cancel</button>
          <button className="dz-tog on" onClick={() => { const p = map.current.getCenter(); onSave({ lat: +p.lat.toFixed(7), lng: +p.lng.toFixed(7) }); }}>Use this spot</button>
        </div>
      </div>
    </div>
  );
}
