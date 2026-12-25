import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Icon from "./icons.jsx";
import { PLANTS, PLANT_GROUPS, plantById } from "./plants.js";
import { GeoPicker, SatUnderlay } from "./GardenGeo.jsx";
import GardenMap from "./GardenMap.jsx";

// Garden Designer: a flat plan in metres. Draw beds, fill areas with plants at a chosen spacing,
// and pin your live sensors. Saved to the server (shared) and this browser (survives restarts).

const LS_KEY = "fs-plan";
const uid = () => Math.random().toString(36).slice(2, 9);
const newGarden = (name = "My garden") => ({ id: uid(), name, w: 10, h: 6, beds: [], plants: [], sensors: {} });
const TOOLS = [
  { id: "select", label: "Select", icon: "cursor", key: "v", hint: "Click to select, drag to move. Drag empty space to pan. Shift-click adds to the selection." },
  { id: "bed",    label: "Bed",    icon: "square", key: "b", hint: "Drag on the plan to draw a bed." },
  { id: "plant",  label: "Plant",  icon: "leaf",   key: "p", hint: "Pick a plant, then click to place one or drag an area to fill it at your spacing." },
  { id: "sensor", label: "Sensor", icon: "sensor", key: "s", hint: "Pick a sensor from the list, then click where it is installed." },
  { id: "erase",  label: "Erase",  icon: "eraser", key: "e", hint: "Click an item to delete it, or drag over plants to remove them." },
];
const moistColor = m => (m == null ? "#8a949c" : m < 30 ? "#f08c1d" : m <= 70 ? "#3fbf6a" : "#2f8fd8");
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const fmtM = v => `${(Math.round(v * 100) / 100).toString()} m`;

// ---------- garden outline shapes (points in metres, inside w × h) ----------
const SHAPES = [
  { id: "rect", label: "Rectangle", pts: (w, h) => null },
  { id: "L", label: "L-shape", pts: (w, h) => [[0, 0], [w * 0.45, 0], [w * 0.45, h * 0.55], [w, h * 0.55], [w, h], [0, h]] },
  { id: "U", label: "U-shape", pts: (w, h) => [[0, 0], [w * 0.3, 0], [w * 0.3, h * 0.6], [w * 0.7, h * 0.6], [w * 0.7, 0], [w, 0], [w, h], [0, h]] },
  { id: "oval", label: "Round", pts: (w, h) => Array.from({ length: 48 }, (_, i) => { const a = (i / 48) * Math.PI * 2; return [w / 2 + (w / 2) * Math.cos(a), h / 2 + (h / 2) * Math.sin(a)]; }) },
  { id: "tri", label: "Triangle", pts: (w, h) => [[w / 2, 0], [w, h], [0, h]] },
  { id: "trap", label: "Trapezoid", pts: (w, h) => [[w * 0.2, 0], [w * 0.8, 0], [w, h], [0, h]] },
  { id: "hex", label: "Hexagon", pts: (w, h) => [[w * 0.25, 0], [w * 0.75, 0], [w, h / 2], [w * 0.75, h], [w * 0.25, h], [0, h / 2]] },
  { id: "draw", label: "Draw my own", pts: null },
];
const r2 = v => Math.round(v * 100) / 100;
const outlineOf = g => g.outline ?? [[0, 0], [g.w, 0], [g.w, g.h], [0, g.h]];
const ptsAttr = pts => pts.map(p => p.join(",")).join(" ");
function inside(pts, x, y) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
const polyArea = pts => Math.abs(pts.reduce((a, [x, y], i) => { const [x2, y2] = pts[(i + 1) % pts.length]; return a + x * y2 - x2 * y; }, 0)) / 2;

// positions for an area filled at spacing s (metres); staggered rows shift every other row
function fillPositions(x0, y0, x1, y1, s, staggered) {
  const out = [], rowH = staggered ? s * 0.866 : s;
  let row = 0;
  for (let y = y0 + s / 2; y <= y1 - s / 2 + 1e-6; y += rowH, row++) {
    const off = staggered && row % 2 ? s / 2 : 0;
    for (let x = x0 + s / 2 + off; x <= x1 - s / 2 + 1e-6; x += s) out.push([x, y]);
  }
  return out;
}

// plants closer than their spacing allows (spatial hash keeps this quick)
function crowded(plants) {
  const bad = new Set(), cell = 1, grid = new Map();
  let maxS = 0;
  for (const p of plants) {
    maxS = Math.max(maxS, p.s);
    const k = `${Math.floor(p.x / cell)},${Math.floor(p.y / cell)}`;
    (grid.get(k) ?? grid.set(k, []).get(k)).push(p);
  }
  for (const p of plants) {
    const reach = Math.ceil((p.s + maxS) / 2 / cell), cx = Math.floor(p.x / cell), cy = Math.floor(p.y / cell);
    for (let i = -reach; i <= reach && !bad.has(p.id); i++) for (let j = -reach; j <= reach; j++) {
      for (const q of grid.get(`${cx + i},${cy + j}`) ?? []) {
        if (q === p) continue;
        if (Math.hypot(p.x - q.x, p.y - q.y) < ((p.s + q.s) / 2) * 0.85) { bad.add(p.id); bad.add(q.id); break; }
      }
    }
  }
  return bad;
}

// open spots for a plant at spacing s (metres): inside the garden outline, clear of every
// existing plant by that spacing, and clear of each other by the same spacing
function openSpots(g, s, limit = 2000) {
  const ol = outlineOf(g);
  const out = [];
  for (const [x, y] of fillPositions(0, 0, g.w, g.h, s, true)) {
    if (!inside(ol, x, y)) continue;
    if (g.plants.some(p => Math.hypot(p.x - x, p.y - y) < (p.s + s) / 2)) continue;
    out.push([x, y]);
    if (out.length >= limit) break;
  }
  return out;
}

function usePlan() {
  const [plan, setPlan] = useState(null);
  const past = useRef([]), future = useRef([]);
  useEffect(() => {
    let local = null;
    try { local = JSON.parse(localStorage.getItem(LS_KEY)); } catch {}
    const good = p => p && Array.isArray(p.gardens) && p.gardens.length > 0;
    fetch("/api/plan").then(r => r.json()).then(s => {
      if (good(s)) setPlan(s);
      else if (good(local)) setPlan(local);                 // server was wiped: restore from this browser
      else { const g = newGarden(); setPlan({ gardens: [g], current: g.id }); }
    }).catch(() => { const g = newGarden(); setPlan(good(local) ? local : { gardens: [g], current: g.id }); });
  }, []);
  // save shortly after changes stop
  const [saved, setSaved] = useState("");
  const first = useRef(true);
  useEffect(() => {
    if (!plan) return;
    if (first.current) { first.current = false; return; }   // nothing to save right after loading
    try { localStorage.setItem(LS_KEY, JSON.stringify(plan)); } catch {}
    setSaved("Saving…");
    const t = setTimeout(() => {
      fetch("/api/plan", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(plan) })
        .then(r => setSaved(r.ok ? "Saved ✓" : "Saved in this browser")).catch(() => setSaved("Saved in this browser"));
    }, 700);
    return () => clearTimeout(t);
  }, [plan]);
  const commit = useCallback(fn => setPlan(p => { past.current.push(p); if (past.current.length > 80) past.current.shift(); future.current = []; return fn(p); }), []);
  const live = useCallback(fn => setPlan(p => fn(p)), []);           // during a drag: no history entry
  const remember = useCallback(snap => { past.current.push(snap); future.current = []; }, []);
  const undo = useCallback(() => setPlan(p => { const prev = past.current.pop(); if (!prev) return p; future.current.push(p); return prev; }), []);
  const redo = useCallback(() => setPlan(p => { const nxt = future.current.pop(); if (!nxt) return p; past.current.push(p); return nxt; }), []);
  return { plan, commit, live, remember, undo, redo, saved, canUndo: past.current.length > 0, canRedo: future.current.length > 0 };
}

export default function GardenDesigner({ devices, devOnline, sensors = [], now = Date.now(), offlineAfter, weatherGarden }) {
  const { plan, commit, live, remember, undo, redo, saved } = usePlan();
  const [sub, setSub] = useState("plan");  // "plan" | "map"
  const [tool, setTool] = useState("select");
  const [ptype, setPtype] = useState("tomato");
  const [spacing, setSpacing] = useState(plantById.tomato.s);
  const [stagger, setStagger] = useState(false);
  const [snap, setSnap] = useState(true);
  const [group, setGroup] = useState("All");
  const [q, setQ] = useState("");
  const [sensorPick, setSensorPick] = useState(null);
  const [suggestions, setSuggestions] = useState([]);       // [[x,y], ...] metres: open spots for the current plant/spacing
  const [blocked, setBlocked] = useState(false);            // true briefly after a placement is rejected for being too close
  const blockedTimer = useRef(null);
  const [sel, setSel] = useState([]);                       // [{k: "plant"|"bed"|"sensor", id}]
  const [view, setView] = useState({ k: 60, x: 40, y: 40 }); // px per metre + pan
  const [rect, setRect] = useState(null);                   // drag preview, metres
  const [cursor, setCursor] = useState(null);
  const [pickGeo, setPickGeo] = useState(false);
  const [sat, setSat] = useState(true);
  const [drawPts, setDrawPts] = useState(null);           // outline being drawn
  const [editShape, setEditShape] = useState(false);
  const [bedShape, setBedShape] = useState("rect");
  const boxRef = useRef(null), drag = useRef(null), fitted = useRef(false);

  const g = plan ? plan.gardens.find(x => x.id === plan.current) ?? plan.gardens[0] : null;
  const setG = (fn, history = true) => (history ? commit : live)(p => ({
    ...p, gardens: p.gardens.map(x => (x.id === (p.current || p.gardens[0].id) ? fn(x) : x)),
  }));
  const sn = (v, step) => (snap ? Math.round(v / step) * step : v);

  // fit the garden into the canvas
  const fit = useCallback(() => {
    const el = boxRef.current;
    if (!el || !g) return;
    const W = el.clientWidth, H = el.clientHeight, pad = 48;
    const k = Math.max(5, Math.min((W - pad * 2) / g.w, (H - pad * 2) / g.h));
    setView({ k, x: (W - g.w * k) / 2, y: (H - g.h * k) / 2 });
  }, [g?.w, g?.h]);
  useEffect(() => { if (g && !fitted.current) { fitted.current = true; setTimeout(fit, 30); } }, [g, fit]);
  useEffect(() => { fitted.current = false; }, [plan?.current]);

  // wheel zoom around the cursor
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const onWheel = e => {
      e.preventDefault();
      const r = el.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
      setView(v => {
        const k = clamp(v.k * Math.exp(-e.deltaY * 0.0015), 5, 600);
        return { k, x: mx - ((mx - v.x) / v.k) * k, y: my - ((my - v.y) / v.k) * k };
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [g != null]);

  const toPlan = e => {
    const r = boxRef.current.getBoundingClientRect();
    return { x: (e.clientX - r.left - view.x) / view.k, y: (e.clientY - r.top - view.y) / view.k };
  };

  const isSel = (k, id) => sel.some(s => s.k === k && s.id === id);
  const deleteSel = useCallback(() => {
    if (!sel.length) return;
    const ids = k => new Set(sel.filter(s => s.k === k).map(s => s.id));
    const P = ids("plant"), B = ids("bed"), S = ids("sensor");
    setG(x => {
      const sensors = { ...x.sensors };
      S.forEach(id => delete sensors[id]);
      return { ...x, plants: x.plants.filter(p => !P.has(p.id)), beds: x.beds.filter(b => !B.has(b.id)), sensors };
    });
    setSel([]);
  }, [sel]);

  // keyboard: delete, undo/redo, tool keys
  useEffect(() => {
    const onKey = e => {
      if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName)) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); setSel([]); return; }
      if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); return; }
      if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); deleteSel(); return; }
      if (e.key === "Escape") { setDrawPts(null); setEditShape(false); setTool("select"); setSel([]); setRect(null); return; }
      const t = TOOLS.find(t => t.key === e.key.toLowerCase());
      if (t && !mod) setTool(t.id);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [deleteSel, undo, redo]);

  if (!g) return <div className="content"><div className="dz-loading">Loading your garden…</div></div>;

  if (sub === "map") {
    return (
      <div className="content dz">
        <div className="dz-subtabs">
          <button className={sub === "plan" ? "on" : ""} onClick={() => setSub("plan")}><Icon name="plan" size={16} />Plan</button>
          <button className={sub === "map" ? "on" : ""} onClick={() => setSub("map")}><Icon name="map" size={16} />Map</button>
        </div>
        <GardenMap full sensors={sensors} now={now} offlineAfter={offlineAfter} garden={weatherGarden} />
      </div>
    );
  }

  // ---------- pointer handling ----------
  const startMove = (e, item) => {
    const now = isSel(item.k, item.id) ? sel : e.shiftKey ? [...sel, item] : [item];
    setSel(now);
    const p0 = toPlan(e);
    const orig = {
      plants: new Map(g.plants.filter(p => now.some(s => s.k === "plant" && s.id === p.id)).map(p => [p.id, [p.x, p.y]])),
      beds: new Map(g.beds.filter(b => now.some(s => s.k === "bed" && s.id === b.id)).map(b => [b.id, [b.x, b.y]])),
      sensors: new Map(Object.entries(g.sensors).filter(([id]) => now.some(s => s.k === "sensor" && s.id === id)).map(([id, s]) => [id, [s.x, s.y]])),
    };
    drag.current = { mode: "move", p0, orig, snap: plan, moved: false };
    boxRef.current.setPointerCapture(e.pointerId);
  };
  const onItemDown = (e, item) => {
    if (e.button !== 0) return;
    if (tool === "select") { e.stopPropagation(); startMove(e, item); }
    else if (tool === "erase") {
      e.stopPropagation();
      setG(x => {
        if (item.k === "plant") return { ...x, plants: x.plants.filter(p => p.id !== item.id) };
        if (item.k === "bed") return { ...x, beds: x.beds.filter(b => b.id !== item.id) };
        const sensors = { ...x.sensors }; delete sensors[item.id]; return { ...x, sensors };
      });
    }
  };
  const onResizeDown = (e, bed) => {
    e.stopPropagation();
    drag.current = { mode: "resize", id: bed.id, p0: toPlan(e), orig: [bed.w, bed.h], snap: plan };
    boxRef.current.setPointerCapture(e.pointerId);
  };
  const onDown = e => {
    const p = toPlan(e);
    if (drawPts && e.button === 0) {
      const q = [r2(sn(p.x, 0.1)), r2(sn(p.y, 0.1))];
      const first = drawPts[0];
      if (first && drawPts.length >= 3 && Math.hypot(first[0] - q[0], first[1] - q[1]) * view.k < 12) finishDraw(drawPts);
      else if (e.detail === 2) finishDraw(drawPts);
      else setDrawPts([...drawPts, q]);
      return;
    }
    if (e.button === 1 || (tool === "select" && e.button === 0)) {
      if (tool === "select" && !e.shiftKey) setSel([]);
      drag.current = { mode: "pan", sx: e.clientX, sy: e.clientY, v: view };
    } else if (e.button === 0 && (tool === "bed" || tool === "plant" || tool === "erase")) {
      drag.current = { mode: "rect", p0: { x: clamp(p.x, 0, g.w), y: clamp(p.y, 0, g.h) } };
    } else if (e.button === 0 && tool === "sensor" && sensorPick) {
      setG(x => ({ ...x, sensors: { ...x.sensors, [sensorPick]: { x: clamp(sn(p.x, 0.05), 0, x.w), y: clamp(sn(p.y, 0.05), 0, x.h) } } }));
      setSel([{ k: "sensor", id: sensorPick }]);
      return;
    } else return;
    boxRef.current.setPointerCapture(e.pointerId);
  };
  const onMove = e => {
    const p = toPlan(e);
    setCursor(p);
    const d = drag.current;
    if (!d) return;
    if (d.mode === "pan") setView({ ...d.v, x: d.v.x + e.clientX - d.sx, y: d.v.y + e.clientY - d.sy });
    else if (d.mode === "vertex") {
      const o = outlineOf(g);
      const q = [r2(clamp(sn(p.x, 0.1), 0, g.w)), r2(clamp(sn(p.y, 0.1), 0, g.h))];
      setG(x => ({ ...x, shape: "draw", outline: o.map((v, j) => (j === d.i ? q : v)) }), false);
      d.moved = true;
    }
    else if (d.mode === "rect") {
      const x = clamp(p.x, 0, g.w), y = clamp(p.y, 0, g.h), st = tool === "bed" ? 0.1 : 0.01;
      setRect({ x0: sn(Math.min(d.p0.x, x), st), y0: sn(Math.min(d.p0.y, y), st), x1: sn(Math.max(d.p0.x, x), st), y1: sn(Math.max(d.p0.y, y), st) });
    } else if (d.mode === "move") {
      const dx = sn(p.x - d.p0.x, 0.05), dy = sn(p.y - d.p0.y, 0.05);
      d.moved = d.moved || Math.abs(dx) > 0 || Math.abs(dy) > 0;
      setG(x => ({
        ...x,
        plants: x.plants.map(q => (d.orig.plants.has(q.id) ? { ...q, x: clamp(d.orig.plants.get(q.id)[0] + dx, 0, x.w), y: clamp(d.orig.plants.get(q.id)[1] + dy, 0, x.h) } : q)),
        beds: x.beds.map(b => (d.orig.beds.has(b.id) ? { ...b, x: clamp(d.orig.beds.get(b.id)[0] + dx, 0, x.w - b.w), y: clamp(d.orig.beds.get(b.id)[1] + dy, 0, x.h - b.h) } : b)),
        sensors: Object.fromEntries(Object.entries(x.sensors).map(([id, s]) => (d.orig.sensors.has(id) ? [id, { x: clamp(d.orig.sensors.get(id)[0] + dx, 0, x.w), y: clamp(d.orig.sensors.get(id)[1] + dy, 0, x.h) }] : [id, s]))),
      }), false);
    } else if (d.mode === "resize") {
      setG(x => ({ ...x, beds: x.beds.map(b => (b.id === d.id ? { ...b, w: clamp(sn(d.orig[0] + p.x - d.p0.x, 0.1), 0.2, x.w - b.x), h: clamp(sn(d.orig[1] + p.y - d.p0.y, 0.1), 0.2, x.h - b.y) } : b)) }), false);
      d.moved = true;
    }
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if ((d.mode === "move" || d.mode === "resize" || d.mode === "vertex") && d.moved) remember(d.snap);
    if (d.mode !== "rect") return;
    const r = rect;
    setRect(null);
    const small = !r || (r.x1 - r.x0 < 0.05 && r.y1 - r.y0 < 0.05);
    if (tool === "bed") {
      if (small || r.x1 - r.x0 < 0.2 || r.y1 - r.y0 < 0.2) return;
      const bed = { id: uid(), name: `Bed ${g.beds.length + 1}`, x: r.x0, y: r.y0, w: r.x1 - r.x0, h: r.y1 - r.y0, ...(bedShape === "round" ? { shape: "round" } : {}) };
      setG(x => ({ ...x, beds: [...x.beds, bed] }));
      setSel([{ k: "bed", id: bed.id }]);
    } else if (tool === "plant") {
      const s = spacing / 100;
      const pts = small ? [[clamp(sn(d.p0.x, 0.05), 0, g.w), clamp(sn(d.p0.y, 0.05), 0, g.h)]] : fillPositions(r.x0, r.y0, r.x1, r.y1, s, stagger);
      // skip spots that would sit on top of an existing plant
      const ol = outlineOf(g);
      const free = pts.filter(([x, y]) => inside(ol, x, y)).filter(([x, y]) => !g.plants.some(p => Math.hypot(p.x - x, p.y - y) < (p.s + s) / 2));
      const added = free.map(([x, y]) => ({ id: uid(), type: ptype, x, y, s }));
      if (!added.length) {
        setBlocked(true);
        clearTimeout(blockedTimer.current);
        blockedTimer.current = setTimeout(() => setBlocked(false), 1600);
        return;
      }
      setG(x => ({ ...x, plants: [...x.plants, ...added].slice(0, 4000) }));
      setSel(added.map(p => ({ k: "plant", id: p.id })));
    } else if (tool === "erase" && !small) {
      setG(x => ({ ...x, plants: x.plants.filter(p => p.x < r.x0 || p.x > r.x1 || p.y < r.y0 || p.y > r.y1) }));
    }
  };

  // ---------- derived ----------
  const bad = crowded(g.plants);
  const counts = {};
  for (const p of g.plants) counts[p.type] = (counts[p.type] ?? 0) + 1;
  const list = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const preview = tool === "plant" && rect && !(rect.x1 - rect.x0 < 0.05 && rect.y1 - rect.y0 < 0.05)
    ? fillPositions(rect.x0, rect.y0, rect.x1, rect.y1, spacing / 100, stagger).filter(([x, y]) => inside(outlineOf(g), x, y)) : [];
  const shown = PLANTS.filter(p => (group === "All" || p.group === group) && p.name.toLowerCase().includes(q.toLowerCase()));
  const selPlants = g.plants.filter(p => isSel("plant", p.id));
  const selBed = sel.length === 1 && sel[0].k === "bed" ? g.beds.find(b => b.id === sel[0].id) : null;
  const selSensor = sel.length === 1 && sel[0].k === "sensor" ? sel[0].id : null;
  const devMap = Object.fromEntries(devices.map(d => [d.id, d]));
  const k = view.k, px = n => n / k;          // px → metres, for sizes that stay constant on screen
  const majorStep = k < 14 ? 5 : k < 30 ? 2 : 1;

  const setSize = (w, h) => setG(x => ({ ...x, w, h, ...(x.outline ? { outline: x.outline.map(([a, b]) => [r2((a * w) / x.w), r2((b * h) / x.h)]) } : {}) }));
  const pickShape = id => {
    setEditShape(false);
    if (id === "draw") { setDrawPts([]); setSel([]); return; }
    setDrawPts(null);
    const pts = SHAPES.find(s => s.id === id).pts(g.w, g.h);
    setG(x => { const { outline: _, ...rest } = x; return pts ? { ...rest, shape: id, outline: pts.map(p => p.map(r2)) } : { ...rest, shape: "rect" }; });
  };
  const finishDraw = pts => {
    setDrawPts(null);
    if (!pts || pts.length < 3) return;
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys);
    const w = Math.max(1, r2(Math.max(...xs) - x0)), h = Math.max(1, r2(Math.max(...ys) - y0));
    const dx = -x0, dy = -y0;
    setG(x => ({ ...x, w, h, shape: "draw", outline: pts.map(([a, b]) => [r2(a + dx), r2(b + dy)]),
      beds: x.beds.map(b => ({ ...b, x: b.x + dx, y: b.y + dy })), plants: x.plants.map(q => ({ ...q, x: q.x + dx, y: q.y + dy })),
      sensors: Object.fromEntries(Object.entries(x.sensors).map(([id, s]) => [id, { x: s.x + dx, y: s.y + dy }])) }));
    setTimeout(fit, 30);
  };
  const onVertexDown = (e, i) => {
    e.stopPropagation();
    if (e.detail === 2 && outlineOf(g).length > 3) { setG(x => ({ ...x, shape: "draw", outline: outlineOf(x).filter((_, j) => j !== i) })); return; }
    drag.current = { mode: "vertex", i, snap: plan, moved: false };
    boxRef.current.setPointerCapture(e.pointerId);
  };
  const onMidDown = (e, i) => {
    e.stopPropagation();
    const o = outlineOf(g), a = o[i], b = o[(i + 1) % o.length];
    setG(x => ({ ...x, shape: "draw", outline: [...o.slice(0, i + 1), [r2((a[0] + b[0]) / 2), r2((a[1] + b[1]) / 2)], ...o.slice(i + 1)] }));
    drag.current = { mode: "vertex", i: i + 1, snap: plan, moved: true };
    boxRef.current.setPointerCapture(e.pointerId);
  };
  const pickPlant = id => { setPtype(id); setSpacing(plantById[id].s); setTool("plant"); setSuggestions([]); };
  const findSpots = () => { setTool("plant"); setSuggestions(openSpots(g, spacing / 100)); };
  const placeSuggestion = ([x, y]) => {
    const s = spacing / 100;
    setG(x => ({ ...x, plants: [...x.plants, { id: uid(), type: ptype, x, y, s }] }));
    setSuggestions(sg => sg.filter(([sx, sy]) => sx !== x || sy !== y));
  };
  const addGarden = () => { const n = newGarden(`Garden ${plan.gardens.length + 1}`); commit(p => ({ ...p, gardens: [...p.gardens, n], current: n.id })); setSel([]); };
  const removeGarden = () => {
    if (plan.gardens.length < 2 || !confirm(`Delete "${g.name}" and everything in it?`)) return;
    commit(p => { const rest = p.gardens.filter(x => x.id !== g.id); return { ...p, gardens: rest, current: rest[0].id }; });
    setSel([]);
  };

  return (
    <div className="content dz">
      <div className="dz-subtabs">
        <button className={sub === "plan" ? "on" : ""} onClick={() => setSub("plan")}><Icon name="plan" size={16} />Plan</button>
        <button className={sub === "map" ? "on" : ""} onClick={() => setSub("map")}><Icon name="map" size={16} />Map</button>
      </div>
      {pickGeo && <GeoPicker g={g} geo={g.geo} onClose={() => setPickGeo(false)}
        onSave={geo => { setG(x => { const { geo: _, ...rest } = x; return geo ? { ...rest, geo } : rest; }); setPickGeo(false); if (geo) { setSat(true); setTimeout(fit, 30); } }} />}
      {/* ---------- left: garden + tools + library ---------- */}
      <aside className="dz-side dz-card">
        <div className="dz-sec">
          <div className="dz-label">Garden</div>
          <div className="dz-row">
            <select value={g.id} onChange={e => { commit(p => ({ ...p, current: e.target.value })); setSel([]); }}>
              {plan.gardens.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
            <button className="dz-ibtn" onClick={addGarden} title="New garden"><Icon name="plus" size={16} /></button>
            <button className="dz-ibtn" onClick={removeGarden} title="Delete garden" disabled={plan.gardens.length < 2}><Icon name="trash" size={16} /></button>
          </div>
          <input className="dz-input" value={g.name} onChange={e => setG(x => ({ ...x, name: e.target.value.slice(0, 40) }), false)} aria-label="Garden name" />
          <div className="dz-size">
            <label>Width<input type="number" min="1" max="200" step="0.5" value={g.w} onChange={e => setSize(clamp(+e.target.value || 1, 1, 200), g.h)} /><em>m</em></label>
            <span>×</span>
            <label>Length<input type="number" min="1" max="200" step="0.5" value={g.h} onChange={e => setSize(g.w, clamp(+e.target.value || 1, 1, 200))} /><em>m</em></label>
          </div>
          <div className="dz-label" style={{ marginTop: 10 }}>Shape</div>
          <div className="dz-shapes">
            {SHAPES.map(s => {
              const pts = s.pts ? s.pts(30, 22) ?? [[0, 0], [30, 0], [30, 22], [0, 22]] : null;
              const on = s.id === "draw" ? !!drawPts || (g.shape === "draw" && !drawPts) : (g.shape ?? "rect") === s.id && !drawPts;
              return (
                <button key={s.id} className={on ? "on" : ""} onClick={() => pickShape(s.id)} title={s.label}>
                  <svg viewBox="-3 -3 36 28">{pts ? <polygon points={ptsAttr(pts)} /> : <polyline points="2,20 8,4 20,8 28,2" />}</svg>
                  <span>{s.label}</span>
                </button>
              );
            })}
          </div>
          {drawPts ? (
            <p className="dz-hint dz-drawhint">
              Click on the plan to add corners ({drawPts.length} so far). Click the first corner or double-click to finish.
              <span><button className="dz-tog on" disabled={drawPts.length < 3} onClick={() => finishDraw(drawPts)}>Finish</button>
              <button className="dz-tog" onClick={() => setDrawPts(null)}>Cancel</button></span>
            </p>
          ) : (
            <div className="dz-loc">
              <button className={`dz-tog${editShape ? " on" : ""}`} onClick={() => setEditShape(v => !v)}>{editShape ? "Done editing" : "Edit corners"}</button>
              <span className="dz-area">{r2(polyArea(outlineOf(g)))} m²</span>
            </div>
          )}
          {editShape && <p className="dz-hint">Drag a corner to move it. Drag a small dot on an edge to add a corner. Double-click a corner to remove it.</p>}
          <div className="dz-loc">
            <span>📍 {g.geo ? `${g.geo.lat.toFixed(5)}, ${g.geo.lng.toFixed(5)}` : "No location yet"}</span>
            <button className="dz-tog on" onClick={() => setPickGeo(true)}>{g.geo ? "Move on map" : "Set on map"}</button>
            {g.geo && <button className={`dz-tog${sat ? " on" : ""}`} onClick={() => setSat(v => !v)} title="Show the satellite photo under the plan">Satellite</button>}
          </div>
        </div>

        <div className="dz-sec">
          <div className="dz-label">Tools</div>
          <div className="dz-tools" role="toolbar">
            {TOOLS.map(t => (
              <button key={t.id} className={tool === t.id ? "on" : ""} onClick={() => setTool(t.id)} title={`${t.label} (${t.key.toUpperCase()})`}>
                <Icon name={t.icon} size={18} /><span>{t.label}</span>
              </button>
            ))}
          </div>
          <p className="dz-hint">{TOOLS.find(t => t.id === tool).hint}</p>
          {tool === "bed" && (
            <div className="dz-seg">
              <button className={bedShape === "rect" ? "on" : ""} onClick={() => setBedShape("rect")}>▭ Rectangle bed</button>
              <button className={bedShape === "round" ? "on" : ""} onClick={() => setBedShape("round")}>◯ Round bed</button>
            </div>
          )}
        </div>

        {(tool === "plant" || tool === "select") && (
          <div className="dz-sec dz-lib">
            <div className="dz-label">Plants</div>
            <input className="dz-input" placeholder="Search plants…" value={q} onChange={e => setQ(e.target.value)} />
            <div className="dz-chips">
              {["All", ...PLANT_GROUPS].map(x => <button key={x} className={group === x ? "on" : ""} onClick={() => setGroup(x)}>{x}</button>)}
            </div>
            <div className="dz-plants">
              {shown.map(p => (
                <button key={p.id} className={ptype === p.id && tool === "plant" ? "on" : ""} onClick={() => pickPlant(p.id)} style={{ "--pc": p.color }} title={`${p.name} · ${p.s} cm apart`}>
                  <i>{p.icon}</i><b>{p.name}</b><small>{p.s} cm</small>
                </button>
              ))}
            </div>
            {tool === "plant" && (
              <div className="dz-spacing">
                <div className="dz-label">Spacing for {plantById[ptype].name}</div>
                <div className="dz-row">
                  <input type="range" min="5" max={Math.max(150, plantById[ptype].s * 2)} step="1" value={spacing} onChange={e => setSpacing(+e.target.value)} />
                  <label className="dz-num"><input type="number" min="3" max="2000" value={spacing} onChange={e => setSpacing(clamp(+e.target.value || 3, 3, 2000))} /><em>cm</em></label>
                </div>
                <div className="dz-seg">
                  <button className={!stagger ? "on" : ""} onClick={() => setStagger(false)}>Grid rows</button>
                  <button className={stagger ? "on" : ""} onClick={() => setStagger(true)}>Staggered</button>
                </div>
                {spacing !== plantById[ptype].s && <button className="dz-link" onClick={() => setSpacing(plantById[ptype].s)}>Reset to recommended ({plantById[ptype].s} cm)</button>}
                <button className="dz-find-btn" onClick={findSpots}><Icon name="eye" size={14} />Find open spots</button>
                {suggestions.length > 0 && (
                  <p className="dz-hint">
                    {suggestions.length} spot{suggestions.length === 1 ? "" : "s"} marked on the plan — click one to plant there.
                    <button className="dz-link" onClick={() => setSuggestions([])}>Clear</button>
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {tool === "sensor" && (
          <div className="dz-sec">
            <div className="dz-label">Your sensors</div>
            {devices.length === 0 && <p className="dz-hint">No sensors have reported yet. Power one on and it appears here.</p>}
            {devices.map(d => {
              const on = devOnline(d), placed = !!g.sensors[d.id];
              return (
                <button key={d.id} className={`dz-sens${sensorPick === d.id ? " on" : ""}`} onClick={() => setSensorPick(d.id)}>
                  <i style={{ background: on ? moistColor(d.moisture) : "#8a949c" }} />
                  <span><b>{d.id}</b><small>{placed ? "placed · click the plan to move" : "not placed yet"}</small></span>
                  <strong>{d.moisture == null ? "–" : `${Math.round(d.moisture)}%`}</strong>
                </button>
              );
            })}
          </div>
        )}
      </aside>

      {/* ---------- centre: the plan ---------- */}
      <div className="dz-stage dz-card">
        <div className="dz-bar">
          <button className="dz-ibtn" onClick={() => { undo(); setSel([]); }} title="Undo (Ctrl/Cmd+Z)"><Icon name="undo" size={16} /></button>
          <button className="dz-ibtn" onClick={() => { redo(); setSel([]); }} title="Redo (Shift+Ctrl/Cmd+Z)"><Icon name="redo" size={16} /></button>
          <span className="dz-sep" />
          <button className="dz-ibtn" onClick={() => setView(v => ({ ...v, k: clamp(v.k / 1.25, 5, 600) }))} title="Zoom out"><Icon name="minus" size={16} /></button>
          <span className="dz-zoom">{Math.round(k)} px/m</span>
          <button className="dz-ibtn" onClick={() => setView(v => ({ ...v, k: clamp(v.k * 1.25, 5, 600) }))} title="Zoom in"><Icon name="plus" size={16} /></button>
          <button className="dz-ibtn" onClick={fit} title="Fit garden"><Icon name="expand" size={16} /></button>
          <span className="dz-sep" />
          <button className={`dz-tog${snap ? " on" : ""}`} onClick={() => setSnap(v => !v)} title="Snap to a 5 cm grid">Snap</button>
          <span className="dz-saved">{saved}</span>
          {blocked && <span className="dz-blocked">Too close to another plant — needs more gap.</span>}
        </div>

        <div ref={boxRef} className={`dz-canvas t-${tool}`} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={() => setCursor(null)}>
          {g.geo && sat && <SatUnderlay geo={g.geo} g={g} view={view} box={boxRef} />}
          <svg width="100%" height="100%" className={g.geo && sat ? "on-sat" : ""}>
            <g transform={`translate(${view.x} ${view.y}) scale(${k})`}>
              {/* garden ground + grid */}
              <defs><clipPath id={`clip-${g.id}`}><polygon points={ptsAttr(outlineOf(g))} /></clipPath></defs>
              <polygon className="dz-ground" points={ptsAttr(outlineOf(g))} />
              <g clipPath={`url(#clip-${g.id})`}>
              {Array.from({ length: Math.floor(g.w * 2) + 1 }, (_, i) => i / 2).map(x => (
                <line key={`x${x}`} className={x % majorStep === 0 ? "dz-g1" : "dz-g2"} x1={x} y1="0" x2={x} y2={g.h} vectorEffect="non-scaling-stroke" />
              ))}
              {Array.from({ length: Math.floor(g.h * 2) + 1 }, (_, i) => i / 2).map(y => (
                <line key={`y${y}`} className={y % majorStep === 0 ? "dz-g1" : "dz-g2"} x1="0" y1={y} x2={g.w} y2={y} vectorEffect="non-scaling-stroke" />
              ))}
              </g>
              <polygon className="dz-edge" points={ptsAttr(outlineOf(g))} vectorEffect="non-scaling-stroke" />

              {/* beds */}
              {g.beds.map(b => (
                <g key={b.id} className={`dz-bed${isSel("bed", b.id) ? " sel" : ""}`} onPointerDown={e => onItemDown(e, { k: "bed", id: b.id })}>
                  {b.shape === "round"
                    ? <ellipse cx={b.x + b.w / 2} cy={b.y + b.h / 2} rx={b.w / 2} ry={b.h / 2} vectorEffect="non-scaling-stroke" />
                    : <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={px(6)} vectorEffect="non-scaling-stroke" />}
                  <text x={b.x + px(2)} y={b.y - px(6)} fontSize={px(12)} strokeWidth={px(3)}>{b.name} · {fmtM(b.w)} × {fmtM(b.h)}</text>
                  {isSel("bed", b.id) && sel.length === 1 && tool === "select" && (
                    <rect className="dz-handle" x={b.x + b.w - px(6)} y={b.y + b.h - px(6)} width={px(12)} height={px(12)} vectorEffect="non-scaling-stroke" onPointerDown={e => onResizeDown(e, b)} />
                  )}
                </g>
              ))}

              {/* plants: spacing footprint, then the icon */}
              {g.plants.map(p => {
                const t = plantById[p.type] ?? { color: "#4caf50", icon: "🌱" };
                const on = isSel("plant", p.id), r = p.s / 2, ir = Math.max(px(7), Math.min(r * 0.62, 0.45));
                return (
                  <g key={p.id} className={`dz-plant${on ? " sel" : ""}${bad.has(p.id) ? " bad" : ""}`} onPointerDown={e => onItemDown(e, { k: "plant", id: p.id })}>
                    <circle className="dz-foot" cx={p.x} cy={p.y} r={r} style={{ fill: t.color, stroke: t.color }} vectorEffect="non-scaling-stroke" />
                    {/* icon when there is room, otherwise a dot in the plant's colour */}
                    <circle className="dz-dot" cx={p.x} cy={p.y} r={ir} vectorEffect="non-scaling-stroke" style={ir * k > 9 ? undefined : { fill: t.color }} />
                    {ir * k > 9 && <text x={p.x} y={p.y} fontSize={ir * 1.25} textAnchor="middle" dominantBaseline="central">{t.icon}</text>}
                  </g>
                );
              })}

              {/* outline being drawn */}
              {drawPts && drawPts.length > 0 && (
                <g className="dz-draw">
                  <polyline points={ptsAttr(cursor ? [...drawPts, [sn(cursor.x, 0.1), sn(cursor.y, 0.1)]] : drawPts)} vectorEffect="non-scaling-stroke" />
                  {drawPts.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={px(i === 0 ? 7 : 4)} className={i === 0 ? "first" : ""} vectorEffect="non-scaling-stroke" />)}
                </g>
              )}
              {/* shape editing handles */}
              {editShape && !drawPts && (
                <g className="dz-verts">
                  {outlineOf(g).map(([x, y], i, o) => {
                    const [x2, y2] = o[(i + 1) % o.length];
                    return <circle key={`m${i}`} className="mid" cx={(x + x2) / 2} cy={(y + y2) / 2} r={px(4)} vectorEffect="non-scaling-stroke" onPointerDown={e => onMidDown(e, i)} />;
                  })}
                  {outlineOf(g).map(([x, y], i) => <circle key={i} cx={x} cy={y} r={px(6)} vectorEffect="non-scaling-stroke" onPointerDown={e => onVertexDown(e, i)} />)}
                </g>
              )}
              {/* fill preview */}
              {rect && <rect className={`dz-rect ${tool}`} x={rect.x0} y={rect.y0} width={rect.x1 - rect.x0} height={rect.y1 - rect.y0} vectorEffect="non-scaling-stroke" />}
              {preview.slice(0, 1500).map(([x, y], i) => <circle key={i} className="dz-ghost" cx={x} cy={y} r={spacing / 200} vectorEffect="non-scaling-stroke" style={{ stroke: plantById[ptype].color }} />)}
              {tool === "plant" && suggestions.length > 0 && (
                <g clipPath={`url(#clip-${g.id})`}>
                  {suggestions.map(([x, y], i) => (
                    <circle key={`sg${i}`} className="dz-suggest" cx={x} cy={y} r={spacing / 200} vectorEffect="non-scaling-stroke"
                      style={{ animationDelay: `${(i % 20) * 0.08}s` }}
                      onPointerDown={e => { e.stopPropagation(); placeSuggestion([x, y]); }} />
                  ))}
                </g>
              )}

              {/* sensors */}
              {Object.entries(g.sensors).map(([id, s]) => {
                const d = devMap[id], on = d && devOnline(d), c = on ? moistColor(d.moisture) : "#8a949c";
                return (
                  <g key={id} className={`dz-sensor${isSel("sensor", id) ? " sel" : ""}`} onPointerDown={e => onItemDown(e, { k: "sensor", id })}>
                    <circle cx={s.x} cy={s.y} r={px(18)} style={{ fill: c }} className="dz-s-halo" />
                    <circle cx={s.x} cy={s.y} r={px(13)} style={{ stroke: c }} className="dz-s-core" vectorEffect="non-scaling-stroke" />
                    <text x={s.x} y={s.y} fontSize={px(10)} textAnchor="middle" dominantBaseline="central" className="dz-s-val">{d?.moisture == null ? "–" : Math.round(d.moisture)}</text>
                    <text x={s.x} y={s.y + px(28)} fontSize={px(11)} strokeWidth={px(3)} textAnchor="middle" className="dz-s-name">{id}</text>
                  </g>
                );
              })}
            </g>

            {/* rulers, drawn in screen space */}
            <g className="dz-ruler">
              {Array.from({ length: Math.floor(g.w / majorStep) + 1 }, (_, i) => i * majorStep).map(m => (
                <text key={`rx${m}`} x={view.x + m * k} y={Math.max(14, view.y - 8)} textAnchor="middle">{m}</text>
              ))}
              {Array.from({ length: Math.floor(g.h / majorStep) + 1 }, (_, i) => i * majorStep).map(m => (
                <text key={`ry${m}`} x={Math.max(14, view.x - 10)} y={view.y + m * k + 4} textAnchor="end">{m}</text>
              ))}
            </g>
          </svg>

          {rect && (tool === "plant" || tool === "bed") && (
            <div className="dz-tip">
              {fmtM(rect.x1 - rect.x0)} × {fmtM(rect.y1 - rect.y0)}
              {tool === "plant" && preview.length > 0 && <> · {preview.length} × {plantById[ptype].name}</>}
            </div>
          )}
        </div>

        <div className="dz-foot-bar">
          <span>{cursor && cursor.x >= 0 && cursor.y >= 0 && cursor.x <= g.w && cursor.y <= g.h ? `${cursor.x.toFixed(2)} m, ${cursor.y.toFixed(2)} m` : `${g.w} m × ${g.h} m`}</span>
          <span className="dz-scale"><i style={{ width: k * (majorStep >= 2 ? majorStep / 2 : 1) }} />{majorStep >= 2 ? majorStep / 2 : 1} m</span>
        </div>
      </div>

      {/* ---------- right: selection + plant list ---------- */}
      <aside className="dz-info dz-card">
        {selBed ? (
          <div className="dz-sec">
            <div className="dz-label">Bed</div>
            <input className="dz-input" value={selBed.name} onChange={e => setG(x => ({ ...x, beds: x.beds.map(b => (b.id === selBed.id ? { ...b, name: e.target.value.slice(0, 40) } : b)) }), false)} />
            <div className="dz-size">
              <label>Width<input type="number" step="0.1" min="0.2" value={+selBed.w.toFixed(2)} onChange={e => setG(x => ({ ...x, beds: x.beds.map(b => (b.id === selBed.id ? { ...b, w: clamp(+e.target.value || 0.2, 0.2, x.w - b.x) } : b)) }))} /><em>m</em></label>
              <span>×</span>
              <label>Length<input type="number" step="0.1" min="0.2" value={+selBed.h.toFixed(2)} onChange={e => setG(x => ({ ...x, beds: x.beds.map(b => (b.id === selBed.id ? { ...b, h: clamp(+e.target.value || 0.2, 0.2, x.h - b.y) } : b)) }))} /><em>m</em></label>
            </div>
            <p className="dz-hint">{g.plants.filter(p => p.x >= selBed.x && p.x <= selBed.x + selBed.w && p.y >= selBed.y && p.y <= selBed.y + selBed.h).length} plants in this bed · {(selBed.w * selBed.h).toFixed(1)} m²</p>
            <button className="dz-del" onClick={deleteSel}><Icon name="trash" size={15} />Delete bed</button>
          </div>
        ) : selSensor ? (
          <div className="dz-sec">
            <div className="dz-label">Sensor</div>
            <div className="dz-big">{selSensor}</div>
            <p className="dz-hint">{devMap[selSensor] ? `${devOnline(devMap[selSensor]) ? "Live" : "Offline"} · moisture ${devMap[selSensor].moisture == null ? "–" : Math.round(devMap[selSensor].moisture) + "%"}` : "Not reporting"}</p>
            <button className="dz-del" onClick={deleteSel}><Icon name="trash" size={15} />Remove from plan</button>
          </div>
        ) : selPlants.length ? (
          <div className="dz-sec">
            <div className="dz-label">{selPlants.length === 1 ? "Plant" : `${selPlants.length} plants selected`}</div>
            {selPlants.length === 1 && <div className="dz-big">{plantById[selPlants[0].type]?.icon} {plantById[selPlants[0].type]?.name}</div>}
            <label className="dz-num wide">Spacing
              <input type="number" min="3" max="2000" value={Math.round(selPlants[0].s * 100)}
                onChange={e => { const s = clamp(+e.target.value || 3, 3, 2000) / 100; const ids = new Set(selPlants.map(p => p.id)); setG(x => ({ ...x, plants: x.plants.map(p => (ids.has(p.id) ? { ...p, s } : p)) })); }} /><em>cm</em>
            </label>
            {selPlants.some(p => bad.has(p.id)) && <p className="dz-warn">Some of these are closer than their spacing. They may crowd each other.</p>}
            <button className="dz-del" onClick={deleteSel}><Icon name="trash" size={15} />Delete {selPlants.length === 1 ? "plant" : "plants"}</button>
          </div>
        ) : (
          <div className="dz-sec">
            <div className="dz-label">{g.name}</div>
            <div className="dz-stats">
              <span><b>{(g.w * g.h).toFixed(0)}</b>m²</span>
              <span><b>{g.beds.length}</b>beds</span>
              <span><b>{g.plants.length}</b>plants</span>
              <span><b>{Object.keys(g.sensors).length}</b>sensors</span>
            </div>
          </div>
        )}

        <div className="dz-sec">
          <div className="dz-label">Plant list</div>
          {list.length === 0 && <p className="dz-hint">Nothing planted yet. Choose the Plant tool and drag an area on the plan.</p>}
          {list.map(([type, n]) => {
            const t = plantById[type] ?? { name: type, icon: "🌱", s: 0 };
            return (
              <button key={type} className="dz-li" onClick={() => setSel(g.plants.filter(p => p.type === type).map(p => ({ k: "plant", id: p.id })))} title="Select all">
                <i>{t.icon}</i><span><b>{t.name}</b><small>{t.s} cm recommended</small></span><strong>× {n}</strong>
              </button>
            );
          })}
          {bad.size > 0 && (
            <p className="dz-warn">
              {bad.size} plants are planted closer than their spacing.
              <button className="dz-link" onClick={findSpots}>Find room to re-plant one</button>
            </p>
          )}
        </div>
      </aside>
    </div>
  );
}
