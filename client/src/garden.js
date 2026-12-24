import { useEffect, useState } from "react";
import { LS_KEY } from "./GardenMap.jsx";

// --- real-world distance/bearing, for AR: "am I standing where a sensor is placed?" ---
const R_EARTH = 6371000;
const rad = d => (d * Math.PI) / 180;
export function distanceM(a, b) {
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(s)));
}
export function bearingDeg(a, b) {
  const dLng = rad(b.lng - a.lng), y = Math.sin(dLng) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(dLng);
  return (THREE_deg(Math.atan2(y, x)) + 360) % 360;
}
const THREE_deg = r => (r * 180) / Math.PI;

// sensor positions placed on the Garden map (same ones AR looks for)
export function loadLayoutPos() {
  try { const p = JSON.parse(localStorage.getItem(LS_KEY))?.pos; return p && typeof p === "object" ? p : {}; } catch { return {}; }
}
export async function fetchLayoutPos() {
  try {
    const p = (await (await fetch("/api/layout")).json())?.pos;
    return p && typeof p === "object" ? p : loadLayoutPos();
  } catch { return loadLayoutPos(); }
}


export const OFFLINE_AFTER = 8000;
export const devOnlineAt = now => d => now - d.time < (d.full ? OFFLINE_AFTER : OFFLINE_AFTER * 2);

export const moistState = m => (m == null ? "none" : m < 30 ? "dry" : m <= 70 ? "good" : "wet");
export const moistLabel = m => ({ none: "No data", dry: "Needs water", good: "Good", wet: "Wet" }[moistState(m)]);

const SEV = { critical: 0, warning: 1, info: 2 };

// everything worth telling the gardener, worked out from the live readings
export function computeAlerts(devices, latest, online, now) {
  const out = [];
  for (const d of devices) {
    if (!online(d)) {
      const gone = now - d.time;
      out.push({ id: `off-${d.id}`, sev: gone > 600000 ? "critical" : "warning", icon: "wifioff",
        title: "Sensor offline", where: d.id, at: d.time });
      continue;
    }
    if (d.moisture != null && d.moisture < 30)
      out.push({ id: `dry-${d.id}`, sev: d.moisture < 15 ? "critical" : "warning", icon: "drop",
        title: `Soil moisture low · ${Math.round(d.moisture)}%`, where: d.id, at: d.time });
    else if (d.moisture != null && d.moisture > 85)
      out.push({ id: `wet-${d.id}`, sev: "info", icon: "drop",
        title: `Soil very wet · ${Math.round(d.moisture)}%`, where: d.id, at: d.time });
  }
  const main = devices.find(d => d.full);
  if (latest && main && online(main)) {
    if (latest.ec === 0)
      out.push({ id: "ec0", sev: "warning", icon: "flask", title: "EC is zero · probes may be dry", where: latest.device, at: latest.time });
    else if (latest.ph != null && (latest.ph < 5.5 || latest.ph > 7.0))
      out.push({ id: "ph", sev: "warning", icon: "flask", title: `pH out of range · ${latest.ph.toFixed(1)}`, where: latest.device, at: latest.time });
    if (latest.temp != null && latest.temp > 32)
      out.push({ id: "hot", sev: "warning", icon: "thermo", title: `High soil temperature · ${latest.temp.toFixed(1)}°C`, where: latest.device, at: latest.time });
    else if (latest.temp != null && latest.temp < 10)
      out.push({ id: "cold", sev: "warning", icon: "thermo", title: `Low soil temperature · ${latest.temp.toFixed(1)}°C`, where: latest.device, at: latest.time });
  }
  return out.sort((a, b) => SEV[a.sev] - SEV[b.sev] || b.at - a.at);
}

// garden location saved by the map page
export function gardenCenter() {
  try { const c = JSON.parse(localStorage.getItem(LS_KEY))?.center; return Array.isArray(c) ? c : null; } catch { return null; }
}

const WMO = { 0: "Clear", 1: "Mostly clear", 2: "Partly cloudy", 3: "Cloudy", 45: "Fog", 48: "Fog", 51: "Drizzle", 53: "Drizzle", 55: "Drizzle",
  61: "Rain", 63: "Rain", 65: "Heavy rain", 71: "Snow", 73: "Snow", 75: "Snow", 80: "Showers", 81: "Showers", 82: "Showers", 95: "Storm", 96: "Storm", 99: "Storm" };

// outdoor weather at the garden (Open-Meteo, free, no key), refreshed every 15 min
export function useWeather() {
  const [w, setW] = useState(null);
  useEffect(() => {
    let stop = false;
    const load = async () => {
      let c = gardenCenter();
      if (!c) try { c = (await (await fetch("/api/layout")).json())?.center; } catch {}
      if (!Array.isArray(c)) return;
      const [lat, lng] = c.map(v => v.toFixed(3));
      try {
        const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m,is_day`);
        const cur = (await r.json()).current;
        const key = `fs-place-${lat},${lng}`;
        const show = place => { if (!stop && cur) setW({ temp: cur.temperature_2m, hum: cur.relative_humidity_2m, wind: cur.wind_speed_10m,
          day: cur.is_day === 1, sky: WMO[cur.weather_code] ?? "", place }); };
        show(localStorage.getItem(key) || "Garden");
        if (!localStorage.getItem(key)) {   // look up the town name once, then remember it
          try {
            const g = await (await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&zoom=10&lat=${lat}&lon=${lng}`, { signal: AbortSignal.timeout(6000) })).json();
            const a = g.address ?? {};
            const place = a.city || a.town || a.village || a.county || a.state;
            if (place) { localStorage.setItem(key, place); show(place); }
          } catch {}
        }
      } catch {}
    };
    load();
    const id = setInterval(load, 900000);
    return () => { stop = true; clearInterval(id); };
  }, []);
  return w;
}

// average values into n time buckets so long windows stay light to draw
export function buckets(rows, from, to, n, keys) {
  const size = (to - from) / n;
  const acc = Array.from({ length: n }, (_, i) => ({ time: from + size * (i + 0.5), _c: {} }));
  for (const r of rows) {
    if (r.time < from || r.time > to) continue;
    const b = acc[Math.min(n - 1, Math.floor((r.time - from) / size))];
    for (const k of keys) {
      const v = r[k];
      if (v == null) continue;
      b[k] = (b[k] ?? 0) + v; b._c[k] = (b._c[k] ?? 0) + 1;
    }
  }
  return acc.map(b => {
    const o = { time: b.time };
    for (const k of keys) o[k] = b._c[k] ? b[k] / b._c[k] : null;
    return o;
  });
}
