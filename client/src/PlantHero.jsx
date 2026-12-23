// Illustrated plant that reacts to the soil: leaves droop and yellow when dry.
// Callout lines point from the plant to live readings, like a product shot.

const W = 1000, H = 640;
const OX = 610, OY = 420;          // centre of the pot rim
const LEAF = 150;                  // leaf length at scale 1

// angle from vertical (deg), stem length, leaf scale
const BACK  = [[-62, 95, 0.9], [60, 105, 0.95], [-24, 175, 1.1], [18, 190, 1.15], [-82, 60, 0.8], [84, 70, 0.82]];
const FRONT = [[-40, 120, 1.0], [36, 130, 1.0], [-4, 150, 1.2], [-14, 95, 0.95], [56, 80, 0.85], [-60, 70, 0.85]];

const PALETTE = {
  good: { back: ["#2d6a2c", "#5fa83c"], front: ["#3f8a33", "#8fd14f"], stem: "#4c8b35" },
  wet:  { back: ["#1f5e45", "#3f9a6e"], front: ["#2a7a55", "#62c08a"], stem: "#3a7f5c" },
  dry:  { back: ["#6d6a2a", "#b5a447"], front: ["#857f33", "#d6c35e"], stem: "#857a3a" },
  none: { back: ["#55665a", "#8a9a8e"], front: ["#66786b", "#a9b8ad"], stem: "#6d7d72" },
};

const rad = d => (d * Math.PI) / 180;
function leafGeom([a, len, s], droop) {
  const bx = OX + Math.sin(rad(a)) * len, by = OY - Math.cos(rad(a)) * len;
  const rot = a * 1.25 + Math.sign(a || 1) * droop;
  const tip = [bx + Math.sin(rad(rot)) * LEAF * s, by - Math.cos(rad(rot)) * LEAF * s];
  return { bx, by, rot, s, tip, a };
}

function Leaf({ g, grad, gloss }) {
  return (
    <g>
      <path d={`M${OX + g.a * 0.15},${OY + 4} Q${OX + (g.bx - OX) * 0.25},${OY - (OY - g.by) * 0.55} ${g.bx},${g.by}`}
        stroke="var(--stem)" strokeWidth={3.2} fill="none" strokeLinecap="round" />
      <g transform={`translate(${g.bx} ${g.by}) rotate(${g.rot}) scale(${g.s})`}>
        <path d="M0,0 C-26,-28 -30,-78 0,-150 C30,-78 26,-28 0,0Z" fill={`url(#${grad})`} />
        <path d="M0,0 C-26,-28 -30,-78 0,-150 C-8,-95 -6,-40 0,0Z" fill="#fff" opacity={gloss} />
        <path d="M0,-3 Q2,-70 0,-144" stroke="rgba(235,255,215,0.55)" strokeWidth={1.6} fill="none" />
      </g>
    </g>
  );
}

export default function PlantHero({ state, garden, callouts, title, subtitle, chips }) {
  const pal = PALETTE[state] ?? PALETTE.none;
  const droop = state === "dry" ? 16 : state === "none" ? 8 : 0;
  const back = BACK.map(l => leafGeom(l, droop)), front = FRONT.map(l => leafGeom(l, droop));
  // where each callout's line starts, on a leaf tip
  const anchors = [front[1].tip, back[1].tip, front[5].tip];
  const pct = garden == null ? 0 : Math.max(0, Math.min(100, garden));

  return (
    <div className="ph" style={{ "--stem": pal.stem }}>
      <div className="ph-title">
        <h2><b>My Garden</b> Overview</h2>
        <p>{subtitle}</p>
        <div className="ph-chips">{chips}</div>
      </div>

      <svg className="ph-svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        <defs>
          <linearGradient id="lb" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stopColor={pal.back[0]} /><stop offset="1" stopColor={pal.back[1]} /></linearGradient>
          <linearGradient id="lf" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stopColor={pal.front[0]} /><stop offset="1" stopColor={pal.front[1]} /></linearGradient>
          <linearGradient id="pot" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#e4ddd0" /><stop offset=".35" stopColor="#fbf8f2" /><stop offset=".7" stopColor="#f1ece3" /><stop offset="1" stopColor="#d6cebf" />
          </linearGradient>
          <radialGradient id="soil" cx=".5" cy=".5" r=".5"><stop offset="0" stopColor="#5b4332" /><stop offset="1" stopColor="#3b2b20" /></radialGradient>
          <filter id="blur"><feGaussianBlur stdDeviation="7" /></filter>
        </defs>

        <ellipse cx={OX} cy={628} rx={170} ry={11} fill="rgba(30,45,35,0.35)" filter="url(#blur)" />
        <g>{back.map((g, i) => <Leaf key={i} g={g} grad="lb" gloss={0.06} />)}</g>
        <ellipse cx={OX} cy={OY} rx={128} ry={17} fill="url(#soil)" />
        <path d={`M${OX - 132},${OY} C${OX - 134},${OY + 120} ${OX - 100},${OY + 200} ${OX - 62},${OY + 208} L${OX + 62},${OY + 208} C${OX + 100},${OY + 200} ${OX + 134},${OY + 120} ${OX + 132},${OY} C${OX + 90},${OY + 22} ${OX - 90},${OY + 22} ${OX - 132},${OY}Z`} fill="url(#pot)" />
        <path d={`M${OX - 132},${OY} C${OX - 90},${OY + 22} ${OX + 90},${OY + 22} ${OX + 132},${OY}`} stroke="#d9d1c3" strokeWidth={2} fill="none" />
        <g>{front.map((g, i) => <Leaf key={i} g={g} grad="lf" gloss={0.12} />)}</g>

        {callouts.map((c, i) => {
          const [ax, ay] = anchors[i];
          const lx = c.x, ly = c.y;
          return (
            <g key={c.label} className="ph-line">
              <polyline points={`${ax},${ay} ${lx},${ly} ${lx + 230},${ly}`} fill="none" stroke="rgba(255,255,255,0.95)" strokeWidth={1.6} />
              <circle cx={ax} cy={ay} r={9} fill="rgba(255,255,255,0.55)" />
              <circle cx={ax} cy={ay} r={4.5} fill="#fff" />
            </g>
          );
        })}
      </svg>

      {/* glass lens: garden moisture */}
      <div className="ph-lens">
        <svg viewBox="0 0 200 200">
          <circle cx="100" cy="100" r="86" className="ph-ring-bg" />
          <circle cx="100" cy="100" r="86" className={`ph-ring ${state}`} pathLength="100"
            strokeDasharray={`${pct} 100`} transform="rotate(-90 100 100)" />
        </svg>
        <div>
          <small>Garden moisture</small>
          <b>{garden == null ? "–" : Math.round(garden)}<em>%</em></b>
          <span className={`ph-state ${state}`}>{title}</span>
        </div>
      </div>

      {callouts.map(c => (
        <div key={c.label} className="ph-call" style={{ left: `${((c.x + 8) / W) * 100}%`, "--y": (c.y + 10) / H }}>
          <small>{c.label}</small>
          <b>{c.value}</b>
        </div>
      ))}
    </div>
  );
}
