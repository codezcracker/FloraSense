import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import * as THREE from "three";
import { createPlant, PLANT_HEIGHT } from "./plant.js";

const AIR_DISTANCE = 1.3;

// Converts phone orientation angles into a camera rotation (rear camera)
const zee = new THREE.Vector3(0, 0, 1);
const euler = new THREE.Euler();
const screenTurn = new THREE.Quaternion();
const lookOutBack = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
function orientCamera(camera, o) {
  const rad = THREE.MathUtils.degToRad;
  euler.set(rad(o.beta), rad(o.alpha), -rad(o.gamma), "YXZ");
  camera.quaternion.setFromEuler(euler)
    .multiply(lookOutBack)
    .multiply(screenTurn.setFromAxisAngle(zee, -rad(window.screen.orientation?.angle || 0)));
}

const fmtDist = m => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`);
const compass = b => ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(b / 45) % 8];

export default function ARView({ data, nearby = [], activeId, onPick, geoError, hasGeo, onClose }) {
  const rootRef = useRef(null);
  const stageRef = useRef(null);
  const videoRef = useRef(null);
  const sceneRef = useRef(null);
  const dataRef = useRef(data);
  const [mode, setMode] = useState("checking"); // checking | ready-xr | ready-basic | xr | basic
  const [placed, setPlaced] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    (navigator.xr?.isSessionSupported("immersive-ar") ?? Promise.resolve(false))
      .catch(() => false)
      .then(ok => alive && setMode(ok ? "ready-xr" : "ready-basic"));
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.01, 50);
    const plant = createPlant();
    const panel = plant.group;
    panel.visible = false;
    const reticle = new THREE.Mesh(
      new THREE.RingGeometry(0.05, 0.065, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xe09244 }),
    );
    reticle.matrixAutoUpdate = false;
    reticle.visible = false;
    scene.add(panel, reticle);

    const s = {
      scene, camera, panel, plant, reticle,
      renderer: null, session: null, stream: null, onOrient: null, disposed: false,
      redraw() { plant.update(dataRef.current); },
    };
    s.redraw();
    sceneRef.current = s;

    return () => {
      s.disposed = true;
      s.session?.end().catch(() => {});
      s.stream?.getTracks().forEach(t => t.stop());
      if (s.onOrient) window.removeEventListener("deviceorientation", s.onOrient);
      s.renderer?.setAnimationLoop(null);
      s.renderer?.dispose();
      s.renderer?.domElement.remove();
      plant.dispose();
    };
  }, []);

  useEffect(() => {
    dataRef.current = data;
    sceneRef.current?.redraw();
  }, [data]);

  function makeRenderer() {
    const s = sceneRef.current;
    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    stageRef.current.appendChild(renderer.domElement);
    s.renderer = renderer;
    return renderer;
  }

  // Puts the panel at a fixed point in the world, turned toward the viewer
  function placeAt(point, viewer) {
    const { panel, plant } = sceneRef.current;
    plant.restart();
    panel.position.copy(point);
    panel.lookAt(viewer.x, point.y, viewer.z);
    panel.visible = true;
    setPlaced(true);
  }

  // Android Chrome: real AR, tracks both walking and turning
  async function startXR() {
    const s = sceneRef.current;
    try {
      const session = await navigator.xr.requestSession("immersive-ar", {
        optionalFeatures: ["hit-test", "dom-overlay"],
        domOverlay: { root: rootRef.current },
      });
      if (s.disposed) return session.end();
      s.session = session;
      const renderer = makeRenderer();
      renderer.xr.enabled = true;
      renderer.xr.setReferenceSpaceType("local");
      await renderer.xr.setSession(session);

      let hitSource = null;
      session.requestReferenceSpace("viewer")
        .then(space => session.requestHitTestSource?.({ space }))
        .then(source => { hitSource = source; })
        .catch(() => {});

      session.addEventListener("select", () => {
        const xrCam = renderer.xr.getCamera();
        const eye = new THREE.Vector3().setFromMatrixPosition(xrCam.matrixWorld);
        const point = new THREE.Vector3();
        if (s.reticle.visible) {
          point.setFromMatrixPosition(s.reticle.matrix);
          point.y += (PLANT_HEIGHT / 2) * s.panel.scale.x; // stand it on the surface
        } else {
          const dir = new THREE.Vector3(0, 0, -1)
            .applyQuaternion(new THREE.Quaternion().setFromRotationMatrix(xrCam.matrixWorld));
          point.copy(eye).addScaledVector(dir, AIR_DISTANCE);
        }
        placeAt(point, eye);
      });
      session.addEventListener("end", () => {
        s.session = null;
        if (!s.disposed) onClose();
      });

      renderer.setAnimationLoop((time, frame) => {
        s.plant.animate(time / 1000);
        s.reticle.visible = false;
        if (frame && hitSource) {
          const hit = frame.getHitTestResults(hitSource)[0];
          const pose = hit?.getPose(renderer.xr.getReferenceSpace());
          if (pose) {
            s.reticle.visible = true;
            s.reticle.matrix.fromArray(pose.transform.matrix);
          }
        }
        renderer.render(s.scene, s.camera);
      });
      setMode("xr");
    } catch (e) {
      setError(`Could not start AR: ${e.message}`);
    }
  }

  // iPhone and other browsers: camera video + motion sensor (turning only)
  async function startBasic() {
    const s = sceneRef.current;
    setError("");
    try {
      // iOS only grants motion access when asked directly from a tap
      if (typeof window.DeviceOrientationEvent?.requestPermission === "function") {
        if (await DeviceOrientationEvent.requestPermission() !== "granted")
          throw new Error("motion sensor permission was denied");
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } }, audio: false,
      });
      if (s.disposed) return stream.getTracks().forEach(t => t.stop());
      s.stream = stream;
      videoRef.current.srcObject = stream;
      videoRef.current.play().catch(() => {});

      let orientation = null;
      s.onOrient = e => { if (e.alpha != null) orientation = e; };
      window.addEventListener("deviceorientation", s.onOrient);

      const renderer = makeRenderer();
      renderer.domElement.addEventListener("pointerup", e => {
        if (!orientation) {
          setError("No motion sensor data, so the plant cannot be anchored on this device.");
          return;
        }
        const ray = new THREE.Raycaster();
        ray.setFromCamera(new THREE.Vector2(
          (e.clientX / window.innerWidth) * 2 - 1,
          -(e.clientY / window.innerHeight) * 2 + 1,
        ), s.camera);
        placeAt(ray.ray.at(AIR_DISTANCE, new THREE.Vector3()), s.camera.position);
      });
      renderer.setAnimationLoop(time => {
        s.plant.animate(time / 1000);
        const w = window.innerWidth, h = window.innerHeight;
        if (s.camera.aspect !== w / h) {
          s.camera.aspect = w / h;
          s.camera.updateProjectionMatrix();
          renderer.setSize(w, h);
        }
        if (orientation) orientCamera(s.camera, orientation);
        renderer.render(s.scene, s.camera);
      });
      setMode("basic");
    } catch (e) {
      setError(`Could not start AR: ${e.message}`);
    }
  }

  const resize = factor => {
    const { panel } = sceneRef.current;
    panel.scale.setScalar(THREE.MathUtils.clamp(panel.scale.x * factor, 0.4, 3));
  };
  // stops a button tap from also placing the panel in WebXR
  const noSelect = el => el?.addEventListener("beforexrselect", e => e.preventDefault());
  const running = mode === "xr" || mode === "basic";

  return createPortal(
    <div ref={rootRef} className={`ar-overlay${mode === "xr" ? " xr" : ""}`}>
      <video ref={videoRef} className="ar-video" autoPlay playsInline muted />
      <div ref={stageRef} className="ar-stage" />

      {!running && (
        <div className="ar-start">
          {mode === "checking" ? <p>Checking AR support…</p> : (
            <>
              <button className="ar-btn" onClick={mode === "ready-xr" ? startXR : startBasic}>Start AR</button>
              <p>{mode === "ready-xr"
                ? "Full AR: the plant stays put while you walk around it."
                : "Basic AR: the plant stays in its direction while you turn. Walking is not tracked on this browser."}</p>
            </>
          )}
        </div>
      )}

      {running && <div className="ar-rehint">{placed ? "Tap to move the plant" : "Point, then tap to place"}</div>}
      {error && <div className="ar-error">{error}</div>}

      {running && (
        <div className="ar-nearby" ref={noSelect}>
          {geoError ? (
            <p className="ar-nearby-msg">{geoError}</p>
          ) : !hasGeo ? (
            <p className="ar-nearby-msg">Finding your location…</p>
          ) : nearby.length === 0 ? (
            <p className="ar-nearby-msg">No sensors placed nearby. Open Garden → Map and place a sensor at its real spot to see it here.</p>
          ) : (
            <>
              <p className="ar-nearby-title">Sensors near you</p>
              {nearby.map(s => (
                <button key={s.id} className={s.id === activeId ? "on" : ""} onClick={() => onPick(s.id)}>
                  <i style={{ background: s.online ? "#5cbc7a" : "#8a949c" }} />
                  <b>{s.id}</b>
                  <span>{fmtDist(s.dist)} · {compass(s.bearing)}</span>
                </button>
              ))}
            </>
          )}
        </div>
      )}

      <div className="ar-controls" ref={noSelect}>
        {placed && <button className="ar-btn" onClick={() => resize(1 / 1.2)}>− Smaller</button>}
        {placed && <button className="ar-btn" onClick={() => resize(1.2)}>+ Bigger</button>}
        <button className="ar-btn" onClick={onClose}>✕ Exit</button>
      </div>
    </div>,
    document.body,
  );
}
