// Animated tab favicon: a seedling that gently sways, like a leaf turning toward the sun.
// Drawn on a canvas each frame and pushed to the <link rel="icon"> as a data URL — no image files needed.
const SIZE = 64;
const DURATION = 1800; // ms per loop

function drawSeedling(ctx, s, lean) {
  ctx.clearRect(0, 0, SIZE, SIZE);
  ctx.save();
  ctx.translate(SIZE / 2, SIZE * 0.78);
  ctx.scale(s, s);
  ctx.rotate(lean * 0.12);

  ctx.strokeStyle = "#4c8b35";
  ctx.lineWidth = 3.2;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(0, -14, 0, -24);
  ctx.stroke();

  ctx.fillStyle = "#7cc24a";
  ctx.beginPath();
  ctx.moveTo(0, -20);
  ctx.quadraticCurveTo(20, -22, 26, -34);
  ctx.quadraticCurveTo(10, -30, 0, -20);
  ctx.fill();

  ctx.fillStyle = "#4c9a35";
  ctx.beginPath();
  ctx.moveTo(0, -16);
  ctx.quadraticCurveTo(-18, -14, -24, -2);
  ctx.quadraticCurveTo(-8, -10, 0, -16);
  ctx.fill();

  ctx.restore();
}

export function startAnimatedFavicon() {
  const canvas = document.createElement("canvas");
  canvas.width = SIZE; canvas.height = SIZE;
  const ctx = canvas.getContext("2d");

  const small = document.createElement("canvas");
  small.width = 32; small.height = 32;
  const sctx = small.getContext("2d");

  let link = document.querySelector('link[rel="icon"]');
  if (!link) {
    link = document.createElement("link");
    link.rel = "icon";
    document.head.appendChild(link);
  }
  link.type = "image/png";

  const frame = ts => {
    const t = (ts % DURATION) / DURATION;
    const lean = Math.sin(t * Math.PI * 2);
    drawSeedling(ctx, 0.85, lean);
    sctx.clearRect(0, 0, 32, 32);
    sctx.drawImage(canvas, 0, 0, 32, 32);
    link.href = small.toDataURL("image/png");
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
