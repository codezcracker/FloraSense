import { useEffect, useRef, useState } from "react";

// Every appearance option in one place. Saved in this browser.
export const THEMES = [
  { id: "track",   label: "Tracker", desc: "Droplet, blocks, segmented gauge · black or white" },
  { id: "pulse",   label: "Pulse",   desc: "Sphere, striped bars, smooth gauge · black or white" },
  { id: "classic", label: "Garden",  desc: "Light · plant view and soft cards" },
];
export const ACCENTS = [
  { id: "default", label: "Default", color: "#3ee07f", multi: true },
  { id: "green",  label: "Leaf",   color: "#3ee07f" },
  { id: "lime",   label: "Lime",   color: "#a3e635" },
  { id: "mint",   label: "Mint",   color: "#2fe0c0" },
  { id: "teal",   label: "Teal",   color: "#14b8a6" },
  { id: "cyan",   label: "Sky",    color: "#30b8ff" },
  { id: "ocean",  label: "Ocean",  color: "#3b82f6" },
  { id: "indigo", label: "Indigo", color: "#6366f1" },
  { id: "violet", label: "Violet", color: "#a07bff" },
  { id: "plum",   label: "Plum",   color: "#d946ef" },
  { id: "rose",   label: "Bloom",  color: "#ff6fa8" },
  { id: "coral",  label: "Coral",  color: "#ff6b5b" },
  { id: "amber",  label: "Sun",    color: "#ffb020" },
  { id: "gold",   label: "Gold",   color: "#eab308" },
  { id: "slate",  label: "Slate",  color: "#94a3b8" },
  { id: "custom", label: "Custom", color: "#3ee07f", custom: true },
]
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
export const GLASS = [{ id: "off", label: "Off" }, { id: "on", label: "Glass" }];
// what shows through the glass; "A" means the accent colour
export const GLASS_BGS = [
  { id: "aurora", label: "Aurora", c: ["A", "#7c5cff", "#00aaff", "#ff8050"] },
  { id: "accent", label: "Accent", c: ["A", "A", "A", "A"] },
  { id: "sunset", label: "Sunset", c: ["#ff5e62", "#ff9966", "#ffcc33", "#c04080"] },
  { id: "ocean", label: "Ocean", c: ["#00c6ff", "#0072ff", "#00e0c0", "#3a4fff"] },
  { id: "forest", label: "Forest", c: ["#3ddc84", "#1f8a4c", "#a8e063", "#0fa3a3"] },
  { id: "candy", label: "Candy", c: ["#ff6ec7", "#a17bff", "#6ee7ff", "#ffd36e"] },
  { id: "ember", label: "Ember", c: ["#ff3d00", "#ff8a00", "#b0002a", "#ffb347"] },
  { id: "plain", label: "Plain", c: [] },
];
export const MODES = [{ id: "dark", label: "Black" }, { id: "white", label: "White" }];

// picking a theme also sets its matching look; each part can still be changed afterwards
export const PRESETS = {
  track: { orb: "drop", bars: "blocks", gauge: "segmented" },
  pulse: { orb: "sphere", bars: "striped", gauge: "smooth" },
  classic: {},
};

const DEFAULTS = { theme: "track", mode: "dark", accent: "default", custom: "#ff7a45", glass: "off", glassAlpha: 45, glassBg: "aurora", ring: "gradient", orb: "drop", bars: "blocks", gauge: "segmented", motion: "on" };
const KEY = "fs-settings";
const valid = (list, v) => list.some(o => o.id === v);

function load() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(KEY)) || {}; } catch {}
  // before "Default" existed, Leaf was the default; keep those people on the familiar look
  if (s.v !== 2 && s.accent === "green") s.accent = "default";
  // bring over choices made before the settings page existed
  const old = { theme: localStorage.getItem("fs-view"), ring: localStorage.getItem("fs-ring"), orb: localStorage.getItem("fs-orb") };
  const q = new URLSearchParams(location.search);
  const pick = (k, list) => [q.get(k === "theme" ? "view" : k), s[k], old[k], DEFAULTS[k]].find(v => valid(list, v));
  return {
    theme: pick("theme", THEMES), mode: pick("mode", MODES), accent: pick("accent", ACCENTS), ring: pick("ring", RINGS), orb: pick("orb", ORBS),
    bars: pick("bars", BARS), gauge: pick("gauge", GAUGES), motion: pick("motion", MOTION), v: 2,
    custom: /^#[0-9a-f]{6}$/i.test(s.custom ?? "") ? s.custom : DEFAULTS.custom,
    glass: pick("glass", GLASS), glassBg: pick("glassBg", GLASS_BGS),
    glassAlpha: Number.isFinite(+(q.get("glassAlpha") ?? s.glassAlpha)) ? Math.min(100, Math.max(0, +(q.get("glassAlpha") ?? s.glassAlpha))) : DEFAULTS.glassAlpha,
  };
}

export function useSettings() {
  const [s, setS] = useState(load);
  const synced = useRef(false); // becomes true once we know the server's copy, so we never push stale local defaults over it

  // pull this account's saved settings from the server once, so a theme change made on one
  // device shows up on another; local state stays the instant-load/offline fallback.
  useEffect(() => {
    fetch("/api/settings", { credentials: "include" }).then(r => r.json()).then(remote => {
      if (remote && typeof remote === "object" && Object.keys(remote).length) setS(p => ({ ...p, ...remote }));
      synced.current = true;
    }).catch(() => { synced.current = true; });
  }, []);

  useEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {}
    if (synced.current) {
      fetch("/api/settings", {
        method: "PUT", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(s),
      }).catch(() => {});
    }
    const b = document.body;
    b.classList.toggle("track", s.theme !== "classic");
    b.classList.toggle("still", s.motion === "off");
    b.classList.toggle("white", s.theme !== "classic" && s.mode === "white");
    // glass: transparency 0 = solid card, 100 = fully clear
    b.classList.toggle("glassy", s.glass === "on");
    b.style.setProperty("--glass-a", (1 - s.glassAlpha / 100).toFixed(2));
    const gb = GLASS_BGS.find(g => g.id === s.glassBg) || GLASS_BGS[0];
    b.classList.toggle("glass-plain", !gb.c.length);
    [0, 1, 2, 3].forEach(i => { const c = gb.c[i]; if (c && c !== "A") b.style.setProperty(`--gb${i + 1}`, c); else b.style.removeProperty(`--gb${i + 1}`); });
    // Default keeps each theme's own accent; a chosen colour applies to every theme
    const acc = accentColor(s);
    if (acc) b.style.setProperty("--accent", acc); else b.style.removeProperty("--accent");
  }, [s]);
  const set = (k, v) => setS(p => (k === "theme" ? { ...p, theme: v, ...PRESETS[v] } : { ...p, [k]: v }));
  const reset = () => setS({ ...DEFAULTS, v: 2 });
  return [s, set, reset];
}

// ---------- colours for charts, rings, bars and gauges ----------
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const toHex = a => "#" + a.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
const blend = (a, b, t) => toHex(hex(a).map((v, i) => v + (hex(b)[i] - v) * t));

const MULTI = {
  multi: true,
  c: { green: "#3ee07f", teal: "#1fd1a0", blue: "#1a9bf0", slate: "#7fa3bd", yellow: "#ffd000", orange: "#ff9b1a", red: "#ff3b4e", purple: "#9a6cff" },
  state: { dry: "#ff9b1a", good: "#3ee07f", wet: "#1a9bf0", none: "#5b636b" },
  pos: "#1fd1a0", neg: "#ff9b1a",
  phStops: [[0, [255, 59, 78]], [0.25, [255, 155, 26]], [0.4, [62, 224, 127]], [0.6, [62, 224, 127]], [0.8, [255, 208, 0]], [1, [154, 108, 255]]],
  metric: null,   // the Sensors page keeps one colour per metric
};

// Default = the usual multi-colour look; any other accent = everything in shades of that colour
// the accent hex for these settings (null = Default multi-colour). Very light colours are
// darkened a touch on white pages so text in that colour stays readable.
export function accentColor(st) {
  const a = ACCENTS.find(x => x.id === st.accent);
  if (!a || a.multi) return null;
  const c = a.custom ? st.custom : a.color;
  const white = st.theme === "classic" || st.mode === "white";
  const [r, g, b] = hex(c), lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return white && lum > 0.62 ? blend(c, "#000000", Math.min(0.4, (lum - 0.5) * 1.1)) : c;
}

export function paletteFor(st) {
  const A = accentColor(st);
  if (!A) return MULTI;
  const w = st.theme === "classic" || st.mode === "white";
  // on a white page the "soft" shades go darker instead of paler, so they stay readable
  const light = blend(A, w ? "#000000" : "#ffffff", w ? 0.3 : 0.45), pale = blend(A, w ? "#000000" : "#ffffff", w ? 0.5 : 0.7);
  const dark = blend(A, w ? "#ffffff" : "#000000", w ? 0.3 : 0.35), dim = blend(A, w ? "#ffffff" : "#000000", w ? 0.5 : 0.55);
  return {
    multi: false,
    c: { green: A, teal: A, blue: light, slate: pale, yellow: light, orange: dark, red: dim, purple: pale },
    state: { dry: dark, good: A, wet: light, none: "#5b636b" },
    pos: A, neg: pale,
    phStops: [[0, hex(dim)], [0.4, hex(A)], [0.6, hex(A)], [1, hex(pale)]],
    metric: A,
  };
}
