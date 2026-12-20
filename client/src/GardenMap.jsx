import { useEffect, useRef, useState } from "react";

// moisture % -> color: dry red, amber, green, wet blue
const STOPS = [
  [0,   [224, 85, 85]],
  [30,  [224, 146, 68]],
  [60,  [92, 188, 122]],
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

  return (
    <div className="gmap-card glass">
      <div className="gmap-head">
        <div>
          <div className="chart-title">Garden map</div>
          <div className="gmap-sub">
            {live.length}/{placed.length} sensors online
            {garden != null && <> · average <b style={{ color: rgb(garden) }}>{garden.toFixed(1)}%</b></>}
          </div>
        </div>
        <div className="gmap-tools">
          <button className={`rtab${heat ? " active" : ""}`} onClick={() => setHeat(h => !h)}>Heat</button>
          {edit && (
            <>
              <label className="rtab">Photo<input type="file" accept="image/*" hidden onChange={pickPhoto} /></label>
              {layout.bg && <button className="rtab" onClick={() => save({ ...layout, bg: null })}>Remove photo</button>}
            </>
          )}
          <button className={`rtab${edit ? " active" : ""}`} onClick={() => setEdit(e => !e)}>{edit ? "Done" : "Edit layout"}</button>
        </div>
      </div>

      <div
        ref={mapRef}
        className={`gmap${edit ? " editing" : ""}`}
        style={layout.bg ? { backgroundImage: `url(${layout.bg})` } : undefined}
        onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
      >
        {heat && live.length > 0 && <canvas ref={canvasRef} width={GW} height={GH} className="gmap-heat" />}
        {placed.map(s => (
          <div
            key={s.id}
            className={`gdot${s.online ? "" : " off"}`}
            style={{ left: `${s.x * 100}%`, top: `${s.y * 100}%`, "--c": s.online ? rgb(s.moisture) : "#777" }}
            onPointerDown={e => onDown(e, s.id)}
          >
            <i />
            <span><b>{s.id}</b> {s.online ? `${s.moisture.toFixed(0)}%` : "offline"}</span>
          </div>
        ))}
        {placed.length === 0 && <div className="gmap-empty">No moisture sensors have reported yet</div>}
        {edit && placed.length > 0 && <div className="gmap-hint">Drag each sensor to where it sits in your garden</div>}
      </div>

      <div className="gmap-legend">
        <span>dry</span><i /><span>wet</span>
        {err && <em>{err}</em>}
      </div>
    </div>
  );
}
