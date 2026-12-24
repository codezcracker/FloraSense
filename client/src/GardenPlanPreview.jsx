import { useEffect, useState } from "react";
import { plantById } from "./plants.js";

const LS_KEY = "fs-plan";

// read-only snapshot of the saved Garden plan, for a dashboard preview card
function usePlanReadOnly() {
  const [plan, setPlan] = useState(null);
  useEffect(() => {
    let local = null;
    try { local = JSON.parse(localStorage.getItem(LS_KEY)); } catch {}
    const good = p => p && Array.isArray(p.gardens) && p.gardens.length > 0;
    fetch("/api/plan").then(r => r.json()).then(s => setPlan(good(s) ? s : good(local) ? local : null))
      .catch(() => setPlan(good(local) ? local : null));
  }, []);
  return plan;
}

const outlineOf = g => g.outline ?? [[0, 0], [g.w, 0], [g.w, g.h], [0, g.h]];
const ptsAttr = pts => pts.map(p => p.join(",")).join(" ");

function PlanSvg({ g, className }) {
  const pts = outlineOf(g);
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const pad = Math.max(g.w, g.h) * 0.06 || 0.3;
  const minX = Math.min(...xs) - pad, minY = Math.min(...ys) - pad;
  const vw = Math.max(...xs) - minX + pad, vh = Math.max(...ys) - minY + pad;
  return (
    <svg className={className} viewBox={`${minX} ${minY} ${vw} ${vh}`} preserveAspectRatio="xMidYMid meet">
      <polygon points={ptsAttr(pts)} className="l-plan-ground" />
      {g.beds.map(b => b.shape === "round"
        ? <ellipse key={b.id} cx={b.x + b.w / 2} cy={b.y + b.h / 2} rx={b.w / 2} ry={b.h / 2} className="l-plan-bed" />
        : <rect key={b.id} x={b.x} y={b.y} width={b.w} height={b.h} className="l-plan-bed" />)}
      {g.plants.map(p => (
        <circle key={p.id} cx={p.x} cy={p.y} r={Math.max(0.08, (p.s ?? plantById[p.type]?.s ?? 0.3) * 0.22)} className="l-plan-plant" />
      ))}
    </svg>
  );
}

export default function GardenPlanPreview({ onOpen, track = false }) {
  const plan = usePlanReadOnly();
  const g = plan?.gardens?.find(x => x.id === plan.current) ?? plan?.gardens?.[0];

  if (track) {
    return (
      <section className="t-card t-plancard" onClick={g ? onOpen : undefined}>
        <div className="t-head"><span>Your garden design</span>
          <button onClick={e => { e.stopPropagation(); onOpen(); }}>{g ? "Edit" : "Design"}</button>
        </div>
        {g ? <PlanSvg g={g} className="t-plan-svg" /> : <p className="t-empty">No plan yet — tap Design to start.</p>}
      </section>
    );
  }

  if (!g) {
    return (
      <div className="l-card l-plancard">
        <div className="l-head">
          <div><h3>Your Garden Design</h3><p>No plan yet</p></div>
          <button className="l-round" onClick={onOpen} title="Open Garden"><span>+</span></button>
        </div>
        <button className="l-plan-empty" onClick={onOpen}>Design your garden →</button>
      </div>
    );
  }

  return (
    <div className="l-card l-plancard">
      <div className="l-head">
        <div><h3>Your Garden Design</h3><p>{g.name} · {g.beds.length} bed{g.beds.length === 1 ? "" : "s"} · {g.plants.length} plant{g.plants.length === 1 ? "" : "s"}</p></div>
        <button className="l-round" onClick={onOpen} title="Edit in Garden"><span>↗</span></button>
      </div>
      <PlanSvg g={g} className="l-plan-svg" />
    </div>
  );
}
