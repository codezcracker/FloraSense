import { useEffect, useRef } from "react";

// Particle visual for garden moisture. Several shapes; the colour follows the garden's state.
export const ORB_STYLES = [
  { id: "drop",   label: "Droplet" },
  { id: "leaf",   label: "Leaf" },
  { id: "ripple", label: "Ripple" },
  { id: "galaxy", label: "Galaxy" },
  { id: "sphere", label: "Sphere" },
];

// half-width of each outline at height y (y from -1 top to 1 bottom), in unit coords
const WIDTH = {
  sphere: y => Math.sqrt(Math.max(0, 1 - y * y)),
  // teardrop: point at the top, round at the bottom
  drop: y => { const t = Math.acos(Math.max(-1, Math.min(1, -y))); return 0.98 * Math.sin(t) * Math.sin(t / 2); },
  // leaf: pointed at both ends
  leaf: y => 0.62 * Math.pow(Math.max(0, 1 - y * y), 0.9),
};

function makeDots(style) {
  const out = [];
  const rnd = Math.random;
  if (style === "galaxy") {
    for (let i = 0; i < 1300; i++) {
      const arm = i % 3, r = Math.pow(rnd(), 0.7);
      const a = arm * ((Math.PI * 2) / 3) + r * 4.2 + (rnd() - 0.5) * (0.9 - r * 0.5);
      out.push({ x: Math.cos(a) * r, y: Math.sin(a) * r, s: 0.4 + rnd() * 1.6 * (1.1 - r * 0.5), p: rnd() * 6.3, v: 0.4 + rnd() * 1.4, r });
    }
    return out;
  }
  if (style === "ripple") {
    for (let i = 0; i < 1100; i++) {
      const ring = Math.floor(rnd() * 6), a = rnd() * Math.PI * 2;
      out.push({ ring, a, j: (rnd() - 0.5) * 0.05, s: 0.5 + rnd() * 1.6, p: rnd() * 6.3, v: 0.4 + rnd() * 1.4 });
    }
    return out;
  }
  // filled outlines: dense along the edge, sparse inside
  const w = WIDTH[style];
  let n = 0;
  while (n < 1200) {
    const y = rnd() * 2 - 1, hw = w(y);
    if (hw <= 0.01 || rnd() > hw / 0.9) continue;      // keep density even across heights
    const edge = rnd() < 0.7;
    const f = edge ? 0.8 + Math.pow(rnd(), 0.6) * 0.2 : Math.sqrt(rnd()) * 0.8;
    const x = (rnd() < 0.5 ? -1 : 1) * hw * f;
    out.push({ x, y, s: 0.4 + rnd() * (edge ? 1.8 : 1.1), p: rnd() * 6.3, v: 0.4 + rnd() * 1.6, e: edge ? 1 : 0.45 + f * 0.4 });
    n++;
  }
  if (style === "leaf") for (let i = 0; i < 160; i++) {       // a midrib down the leaf
    const y = rnd() * 1.9 - 0.95;
    out.push({ x: (rnd() - 0.5) * 0.03, y, s: 0.5 + rnd() * 0.9, p: rnd() * 6.3, v: 0.5 + rnd(), e: 0.8 });
  }
  return out;
}

function outline(ctx, style, cx, cy, R) {
  ctx.beginPath();
  if (style === "sphere" || style === "galaxy" || style === "ripple") { ctx.arc(cx, cy, R, 0, Math.PI * 2); return; }
  const w = WIDTH[style];
  for (let i = 0; i <= 80; i++) { const y = -1 + (2 * i) / 80; ctx.lineTo(cx + w(y) * R, cy + y * R); }
  for (let i = 80; i >= 0; i--) { const y = -1 + (2 * i) / 80; ctx.lineTo(cx - w(y) * R, cy + y * R); }
  ctx.closePath();
}

export default function ParticleOrb({ style = "drop", color, still: stillProp = false, density = 1, light = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const cv = ref.current, ctx = cv.getContext("2d");
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const dots = makeDots(style).filter(() => Math.random() < density);
    const still = stillProp || matchMedia("(prefers-reduced-motion: reduce)").matches;
    const tilt = style === "leaf" ? -0.6 : 0;
    let raf, w = 0;
    const draw = t => {
      const size = cv.clientWidth;
      if (size !== w) { w = size; cv.width = cv.height = size * dpr; }
      const c = cv.width / 2, R = c * 0.94, sec = still ? 0 : t / 1000;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.translate(c, c); ctx.rotate(tilt); ctx.translate(-c, -c);

      // soft body of the shape
      const g = ctx.createRadialGradient(c, c + (style === "drop" ? R * 0.25 : 0), R * 0.1, c, c, R);
      // light mode: a pale body with a tinted rim instead of a dark one
      if (light) { g.addColorStop(0, "rgba(255,255,255,0.95)"); g.addColorStop(0.65, "rgba(255,255,255,0.7)"); g.addColorStop(1, color + "45"); }
      else { g.addColorStop(0, "rgba(0,0,0,0.92)"); g.addColorStop(0.65, "rgba(0,0,0,0.55)"); g.addColorStop(1, color + "50"); }
      outline(ctx, style, c, c, R); ctx.fillStyle = g; ctx.fill();

      ctx.fillStyle = color; ctx.shadowColor = color; ctx.shadowBlur = (light ? 3 : 6) * dpr;
      const rot = sec / 60;
      for (const d of dots) {
        let x, y, a = 1;
        if (style === "ripple") {
          const r = ((d.ring / 6 + sec * 0.05) % 1);          // rings drift outward like water
          x = Math.cos(d.a) * (r + d.j); y = Math.sin(d.a) * (r + d.j);
          a = Math.sin(r * Math.PI);
        } else if (style === "galaxy" || style === "sphere") {
          const ang = Math.atan2(d.y, d.x) + rot * (style === "galaxy" ? 3 * (1.2 - (d.r ?? 1)) : 1);
          const rr = Math.hypot(d.x, d.y);
          x = Math.cos(ang) * rr; y = Math.sin(ang) * rr;
          a = style === "galaxy" ? 1.15 - (d.r ?? 0) * 0.5 : 0.35 + rr * 0.65;
        } else {
          x = d.x; y = d.y; a = d.e ?? 1;
          if (style === "drop" && d.e < 1) y = ((d.y + 1 + sec * 0.04 * d.v) % 2) - 1, x = Math.sign(d.x) * Math.min(Math.abs(d.x), WIDTH.drop(y) * 0.8);
        }
        ctx.globalAlpha = Math.max(0, a) * (0.25 + 0.75 * (0.5 + 0.5 * Math.sin(d.p + sec * d.v)));
        ctx.beginPath(); ctx.arc(c + x * R, c + y * R, d.s * dpr, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1; ctx.shadowBlur = 0;
      if (!still) raf = requestAnimationFrame(draw);
    };
    draw(performance.now());          // paint straight away, then keep animating
    return () => cancelAnimationFrame(raf);
  }, [style, color, stillProp, density, light]);
  return <canvas ref={ref} />;
}
