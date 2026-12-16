import * as THREE from "three";

export const PLANT_HEIGHT = 0.9; // metres; the group's origin is the middle

const vec = (x, y, z = 0) => new THREE.Vector3(x, y, z);

// Flat card that always faces the viewer
function makeCard(w, h) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * 2000);
  canvas.height = Math.round(h * 2000);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false }));
  sprite.scale.set(w, h, 1);
  sprite.renderOrder = 10;
  return { sprite, canvas, ctx: canvas.getContext("2d"), texture };
}

function paint({ canvas, ctx, texture }, color, lines) {
  const { width: w, height: h } = canvas;
  ctx.clearRect(0, 0, w, h);
  ctx.beginPath();
  ctx.roundRect(3, 3, w - 6, h - 6, 28);
  ctx.fillStyle = "rgba(24,19,12,0.88)";
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  lines.forEach(([text, size, fill], i) => {
    ctx.font = `700 ${size}px Inter, system-ui, sans-serif`;
    ctx.fillStyle = fill;
    ctx.fillText(text, w / 2, (h * (i + 1)) / (lines.length + 1), w - 24);
  });
  texture.needsUpdate = true;
}

export function createPlant() {
  const group = new THREE.Group();
  const body = new THREE.Group(); // everything that grows in
  group.add(body);

  const light = new THREE.HemisphereLight(0xffffff, 0x443322, 2.4);
  const sun = new THREE.DirectionalLight(0xffffff, 1.4);
  sun.position.set(1, 2, 2);
  group.add(light, sun);

  const material = (color, extra) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...extra });
  const tube = (points, radius, mat) =>
    new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 24, radius, 8), mat);

  // see-through soil block, so the roots are visible
  const soil = new THREE.Mesh(
    new THREE.CylinderGeometry(0.17, 0.13, 0.26, 40),
    material(0x6b4423, { transparent: true, opacity: 0.42, depthWrite: false }),
  );
  soil.position.y = -0.21;
  const topsoil = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.018, 40), material(0x3b2614));
  topsoil.position.y = -0.075;
  body.add(topsoil, soil);

  // roots
  const rootMat = material(0xd9b98a);
  const roots = [
    [vec(0, -0.08), vec(-0.03, -0.17, 0.02), vec(-0.11, -0.22, 0.03), vec(-0.12, -0.3)],
    [vec(0, -0.08), vec(0.04, -0.16, -0.02), vec(0.1, -0.2, 0.02), vec(0.11, -0.29, 0.03)],
    [vec(0, -0.08), vec(0.01, -0.19, 0.03), vec(-0.02, -0.26, 0.05), vec(0.02, -0.32, 0.02)],
    [vec(0, -0.08), vec(-0.02, -0.15, -0.05), vec(-0.06, -0.25, -0.07)],
  ];
  roots.forEach(points => body.add(tube(points, 0.007, rootMat)));

  // stem and leaves
  const stemPoints = [vec(0, -0.07), vec(0.015, 0.05), vec(-0.01, 0.17), vec(0, 0.28)];
  const stem = new THREE.CatmullRomCurve3(stemPoints);
  body.add(tube(stemPoints, 0.012, material(0x4f8a3a)));

  const leafShape = new THREE.Shape();
  leafShape.moveTo(0, 0);
  leafShape.quadraticCurveTo(0.07, 0.06, 0.15, 0);
  leafShape.quadraticCurveTo(0.07, -0.06, 0, 0);
  const leafGeo = new THREE.ShapeGeometry(leafShape);
  const leafMat = material(0x5cbc7a, { side: THREE.DoubleSide });
  const leaves = [[0.2, 0], [0.34, Math.PI], [0.5, 0.5], [0.64, Math.PI - 0.6], [0.8, -0.7], [0.92, Math.PI + 0.7], [1, 1.4]]
    .map(([t, yaw]) => {
      const pivot = new THREE.Group();
      pivot.position.copy(stem.getPoint(t));
      pivot.rotation.y = yaw;
      const leaf = new THREE.Mesh(leafGeo, leafMat);
      leaf.rotation.x = -0.5;
      pivot.add(leaf);
      body.add(pivot);
      return leaf;
    });

  // glowing drops travelling from the soil up through roots and stem
  const dropMat = new THREE.MeshBasicMaterial({ color: 0x6fc3ff });
  const dropGeo = new THREE.SphereGeometry(0.009, 10, 10);
  const paths = roots.slice(0, 3).map(points =>
    new THREE.CatmullRomCurve3([...points].reverse().concat(stemPoints.slice(1))));
  const drops = Array.from({ length: 12 }, (_, i) => {
    const mesh = new THREE.Mesh(dropGeo, dropMat);
    body.add(mesh);
    return { mesh, path: paths[i % 3], offset: i / 12 };
  });

  // reading cards, each joined to the part of the plant it describes
  const lineMat = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.7, depthTest: false });
  const dotGeo = new THREE.SphereGeometry(0.008, 10, 10);
  const spec = [
    // key,      title,        unit,      color,     card position,    point on plant
    ["health",   "LEAVES",     "",        "#5cbc7a", vec(-0.23, 0.27), vec(-0.08, 0.17)],
    ["temp",     "SOIL TEMP",  "°C",      "#5b9bd5", vec(0.23, 0.16),  vec(0.06, -0.072)],
    ["moisture", "MOISTURE",   "%",       "#38bdf8", vec(-0.24, 0.02), vec(-0.11, -0.075)],
    ["ph",       "SOIL pH",    "",        "#e8c44a", vec(0.24, -0.04), vec(0.12, -0.075)],
    ["ec",       "ROOT EC",    "µS/cm",   "#e09244", vec(-0.24, -0.2), vec(-0.11, -0.23)],
    ["npk",      "N · P · K",  "mg/kg",   "#a78bfa", vec(0.24, -0.23), vec(0.1, -0.2)],
    ["salts",    "TDS · SALT", "mg/L",    "#f472b6", vec(0, -0.41),    vec(0.02, -0.31)],
  ];
  const cards = spec.map(([key, title, unit, color, at, anchor], i) => {
    const card = makeCard(0.2, 0.11);
    card.sprite.position.copy(at);
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([anchor, at]),
      lineMat.clone(),
    );
    line.material.color.set(color);
    line.renderOrder = 9;
    const dot = new THREE.Mesh(dotGeo, new THREE.MeshBasicMaterial({ color, depthTest: false }));
    dot.position.copy(anchor);
    dot.renderOrder = 9;
    group.add(line, dot, card.sprite);
    return { key, title, unit, color, at, card, dot, line, delay: 0.5 + i * 0.15 };
  });

  const header = makeCard(0.36, 0.08);
  header.sprite.position.set(0, 0.42, 0);
  group.add(header.sprite);

  let born = null;
  let online = false;
  let dry = false;

  return {
    group,
    restart() { born = null; },
    update(d) {
      online = d.online;
      dry = d.dry;
      leafMat.color.set(!d.online ? 0x8a8f7a : d.healthy ? 0x5cbc7a : 0xc7b23e);
      paint(header, d.online ? "#5cbc7a" : "#e05555", [["🌿 FloraSense", 58, "#f0ede8"], [d.footer, 34, d.healthColor]]);
      cards.forEach(c => paint(c.card, c.color, [
        [c.title, 34, "rgba(240,237,232,0.65)"],
        [d.values[c.key], 66, c.color],
        [c.unit || " ", 28, "rgba(240,237,232,0.5)"],
      ]));
    },
    animate(seconds) {
      born ??= seconds;
      const age = seconds - born;
      const grow = Math.min(1, age / 1.2);
      body.scale.setScalar(Math.max(0.001, 1 - (1 - grow) ** 3));
      leaves.forEach((leaf, i) => {
        leaf.rotation.z = Math.sin(seconds * 1.6 + i) * 0.09 - (dry ? 0.45 : 0);
      });
      drops.forEach(({ mesh, path, offset }) => {
        mesh.visible = online && !dry && age > 1;
        path.getPoint((seconds * 0.18 + offset) % 1, mesh.position);
      });
      cards.forEach(({ card, dot, line, at, delay }, i) => {
        const pop = THREE.MathUtils.clamp((age - delay) * 3, 0, 1);
        card.sprite.visible = dot.visible = line.visible = pop > 0;
        card.sprite.scale.set(0.2 * pop, 0.11 * pop, 1);
        card.sprite.position.y = at.y + Math.sin(seconds * 1.3 + i) * 0.006;
        dot.scale.setScalar(1 + 0.45 * Math.sin(seconds * 4 + i));
      });
    },
    dispose() {
      group.traverse(o => {
        o.geometry?.dispose();
        o.material?.map?.dispose();
        o.material?.dispose();
      });
    },
  };
}
