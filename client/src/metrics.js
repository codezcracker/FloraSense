// shared between the dashboard and the sensors page
export const WINDOWS = [["1m", 60], ["5m", 300], ["15m", 900], ["1h", 3600]];
export const GAP_MS = 10000; // a longer silence is drawn as a break in the line

export const METRICS = [
  { key: "moisture", label: "Moisture",    unit: "%",     digits: 1, color: "#38bdf8" },
  { key: "temp",     label: "Temp",        unit: "°C",    digits: 1, color: "#5b9bd5" },
  { key: "ec",       label: "EC",          unit: "µS/cm", digits: 0, color: "#e09244" },
  { key: "ph",       label: "pH",          unit: "",      digits: 1, color: "#e8c44a" },
  { key: "n",        label: "N",           unit: "mg/kg", digits: 0, color: "#5cbc7a" },
  { key: "p",        label: "P",           unit: "mg/kg", digits: 0, color: "#a78bfa" },
  { key: "k",        label: "K",           unit: "mg/kg", digits: 0, color: "#fb923c" },
  { key: "salinity", label: "Salinity",    unit: "mg/L",  digits: 0, color: "#38bdf8" },
  { key: "tds",      label: "TDS",         unit: "mg/L",  digits: 0, color: "#f472b6" },
];

export function ago(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60)   return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  return `${Math.round(s / 3600)}h ago`;
}
export function fmt(ms) {
  return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}
