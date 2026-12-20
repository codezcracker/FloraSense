import { useEffect, useRef, useState } from "react";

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

// default background: a simple garden plan, replaced if you upload a photo
const GardenPlan = () => (
  <svg className="gmap-plan" viewBox="0 0 160 90" preserveAspectRatio="none">
    <rect width="160" height="90" fill="#2f4a2a" />
    <path d="M0 52 C40 46 70 62 110 54 S150 44 160 48 L160 60 C150 56 120 66 90 64 S30 58 0 62Z" fill="#8a7a5a" opacity=".55" />
    {[[10,10,42,26],[60,8,40,28],[108,12,42,24],[12,64,44,20],[66,70,36,16],[112,66,38,18]].map(([x,y,w,h],i) => (
      <g key={i}>
        <rect x={x} y={y} width={w} height={h} rx="3" fill="#4a3a28" stroke="#6b563b" strokeWidth="1" />
        {Array.from({ length: Math.floor(w / 7) }, (_, k) => (
          <circle key={k} cx={x + 5 + k * 7} cy={y + h / 2} r="1.6" fill="#5fae5f" opacity=".7" />
        ))}
      </g>
    ))}
  </svg>
);


const GW = 48, GH = 30; // heatmap resolution, stretched to the map size

function drawHeat(canvas, pts) {
  const ctx = canvas.getContext("2d");
  const img = ctx.createImageData(GW, GH);
  for (let gy = 0; gy < GH; gy++) {
    for (let gx = 0; gx < GW; gx++) {
      const x = (gx + 0.5) / GW, y = (gy + 0.5) / GH;
      // inverse-distance weighting: nearer sensors count more
      let wSum = 0, vSum = 0;
      for (const p of pts) {
        const d2 = (x - p.x) ** 2 + (y - p.y) ** 2 + 0.002;
        const w = 1 / (d2 * d2);
        wSum += w; vSum += w * p.m;
      }
      const [r, g, b] = moistureRGB(vSum / wSum);
      const i = (gy * GW + gx) * 4;
      img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b; img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

function shrink(file, maxW = 1100) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => {
      const k = Math.min(1, maxW / im.width);
      const c = document.createElement("canvas");
      c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
      c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.72));
    };
    im.onerror = reject;
    im.src = url;
  });
}

export default function GardenMap({ sensors, now, offlineAfter, garden }) {
  const [layout, setLayout] = useState({ bg: null, pos: {} });
  const [edit, setEdit] = useState(false);
  const [heat, setHeat] = useState(true);
  const [err, setErr] = useState("");
  const mapRef = useRef(null);
  const canvasRef = useRef(null);
  const drag = useRef(null);

  useEffect(() => {
    fetch("/api/layout").then(r => r.json())
      .then(l => setLayout({ bg: l.bg ?? null, pos: l.pos ?? {} }))
      .catch(() => {});
  }, []);

  const save = next => {
    setLayout(next);
    fetch("/api/layout", {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next),
    }).then(r => setErr(r.ok ? "" : "Could not save layout")).catch(() => setErr("Could not save layout"));
  };

  // sensors without a saved position get spread along the middle until you place them
  const placed = sensors.map((s, i) => ({
    ...s,
    online: now - s.time < offlineAfter,
    ...(layout.pos[s.id] ?? { x: (i + 1) / (sensors.length + 1), y: i % 2 ? 0.62 : 0.38 }),
  }));

  const live = placed.filter(s => s.online);
  const liveKey = live.map(s => `${s.id}:${s.x.toFixed(3)},${s.y.toFixed(3)},${Math.round(s.moisture)}`).join("|");
  useEffect(() => {
    const c = canvasRef.current;
    if (c && live.length) drawHeat(c, live.map(s => ({ x: s.x, y: s.y, m: s.moisture })));
  }, [liveKey]);

  const onDown = (e, id) => {
    if (!edit) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = id;
  };
  const onMove = e => {
    if (!drag.current) return;
    const r = mapRef.current.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    setLayout(l => ({ ...l, pos: { ...l.pos, ...Object.fromEntries(placed.map(s => [s.id, { x: s.x, y: s.y }])), [drag.current]: { x, y } } }));
  };
  const onUp = () => {
    if (!drag.current) return;
    drag.current = null;
    save(layout);
  };

  const pickPhoto = async e => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    try { save({ ...layout, bg: await shrink(f) }); } catch { setErr("Could not read that image"); }
  };

  const avg = garden;
  return (
    <div className="gmap-card glass">
      <div className="gmap-head">
        <div>
          <div className="chart-title">Garden map</div>
          <div className="gmap-sub">Soil moisture across your garden, live from each sensor</div>
        </div>
        <div className="gmap-tools">
          <button className={`rtab${heat ? " active" : ""}`} onClick={() => setHeat(h => !h)}>Moisture zones</button>
          {edit && (
            <>
              <label className="rtab">Upload garden photo<input type="file" accept="image/*" hidden onChange={pickPhoto} /></label>
              {layout.bg && <button className="rtab" onClick={() => save({ ...layout, bg: null })}>Use drawn plan</button>}
            </>
          )}
          <button className={`rtab${edit ? " active" : ""}`} onClick={() => setEdit(e => !e)}>{edit ? "✓ Done" : "✥ Place sensors"}</button>
        </div>
      </div>

      <div className="gmap-body">
        <div
          ref={mapRef}
          className={`gmap${edit ? " editing" : ""}`}
          style={layout.bg ? { backgroundImage: `url(${layout.bg})` } : undefined}
          onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
        >
          {!layout.bg && <GardenPlan />}
          {heat && live.length > 0 && <canvas ref={canvasRef} width={GW} height={GH} className="gmap-heat" />}
          {placed.map(s => (
            <div
              key={s.id}
              className={`gpin${s.online ? "" : " off"}`}
              style={{ left: `${s.x * 100}%`, top: `${s.y * 100}%`, "--c": s.online ? rgb(s.moisture) : "#6b6b6b" }}
              onPointerDown={e => onDown(e, s.id)}
            >
              <b>{s.online ? Math.round(s.moisture) : "–"}<small>{s.online ? "%" : ""}</small></b>
              <span>{s.id}</span>
            </div>
          ))}
          {placed.length === 0 && <div className="gmap-empty">Waiting for the first sensor to report…</div>}
          <div className="gmap-banner">
            {edit ? "✥ Drag each pin to where that sensor sits in your garden. Changes save automatically."
                  : placed.length > 0 && Object.keys(layout.pos).length < placed.length ? "Tip: press “Place sensors” to put each pin where it really is." : ""}
          </div>
        </div>

        <div className="gside">
          <div className="gavg" style={{ "--c": avg == null ? "#6b6b6b" : rgb(avg) }}>
            <small>Garden average</small>
            <b>{avg == null ? "–" : avg.toFixed(0)}<em>{avg == null ? "" : "%"}</em></b>
            <span>{avg == null ? "no sensors online" : `${status(avg)} · ${live.length} of ${placed.length} sensors online`}</span>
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
