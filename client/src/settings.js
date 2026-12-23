import { useEffect, useState } from "react";

// Every appearance option in one place. Saved in this browser.
export const THEMES = [
  { id: "track",   label: "Tracker", desc: "Dark · droplet, blocks, segmented gauge" },
  { id: "pulse",   label: "Pulse",   desc: "Dark · sphere, striped bars, smooth gauge" },
  { id: "classic", label: "Garden",  desc: "Light · plant view and soft cards" },
];
export const ACCENTS = [
  { id: "green",  label: "Leaf",   color: "#3ee07f" },
  { id: "mint",   label: "Mint",   color: "#2fe0c0" },
  { id: "cyan",   label: "Sky",    color: "#30b8ff" },
  { id: "violet", label: "Violet", color: "#a07bff" },
  { id: "amber",  label: "Sun",    color: "#ffb020" },
  { id: "rose",   label: "Bloom",  color: "#ff6fa8" },
];
export const RINGS = [
  { id: "gradient", label: "Gradient" },
  { id: "neon",     label: "Neon" },
  { id: "sync",     label: "Sync" },
  { id: "outline",  label: "Outline" },
];
export const ORBS = [
  { id: "drop",   label: "Droplet" },
  { id: "leaf",   label: "Leaf" },
  { id: "ripple", label: "Ripple" },
  { id: "galaxy", label: "Galaxy" },
  { id: "sphere", label: "Sphere" },
];
const LOOKS = [{ id: "gradient", label: "Gradient" }, { id: "neon", label: "Neon" }, { id: "sync", label: "Sync" }, { id: "outline", label: "Outline" }];
export const BARS = [{ id: "blocks", label: "Blocks" }, { id: "striped", label: "Striped" }, ...LOOKS];
export const GAUGES = [{ id: "segmented", label: "Segmented" }, { id: "smooth", label: "Smooth" }, ...LOOKS];
export const MOTION = [{ id: "on", label: "On" }, { id: "off", label: "Off" }];

// picking a theme also sets its matching look; each part can still be changed afterwards
export const PRESETS = {
  track: { orb: "drop", bars: "blocks", gauge: "segmented" },
  pulse: { orb: "sphere", bars: "striped", gauge: "smooth" },
  classic: {},
};

const DEFAULTS = { theme: "track", accent: "green", ring: "gradient", orb: "drop", bars: "blocks", gauge: "segmented", motion: "on" };
const KEY = "fs-settings";
const valid = (list, v) => list.some(o => o.id === v);

function load() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(KEY)) || {}; } catch {}
  // bring over choices made before the settings page existed
  const old = { theme: localStorage.getItem("fs-view"), ring: localStorage.getItem("fs-ring"), orb: localStorage.getItem("fs-orb") };
  const q = new URLSearchParams(location.search);
  const pick = (k, list) => [q.get(k === "theme" ? "view" : k), s[k], old[k], DEFAULTS[k]].find(v => valid(list, v));
  return {
    theme: pick("theme", THEMES), accent: pick("accent", ACCENTS), ring: pick("ring", RINGS), orb: pick("orb", ORBS),
    bars: pick("bars", BARS), gauge: pick("gauge", GAUGES), motion: pick("motion", MOTION),
  };
}

export function useSettings() {
  const [s, setS] = useState(load);
  useEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {}
    const b = document.body;
    b.classList.toggle("track", s.theme !== "classic");
    b.classList.toggle("still", s.motion === "off");
    const acc = ACCENTS.find(a => a.id === s.accent)?.color;
    if (s.theme !== "classic" && acc) b.style.setProperty("--accent", acc); else b.style.removeProperty("--accent");
  }, [s]);
  const set = (k, v) => setS(p => (k === "theme" ? { ...p, theme: v, ...PRESETS[v] } : { ...p, [k]: v }));
  const reset = () => setS({ ...DEFAULTS });
  return [s, set, reset];
}
