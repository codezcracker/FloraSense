import { useEffect, useRef, useState } from "react";
import { useLabels } from "./labels.js";

// Account info + guided device registration: claiming a device ties it to this
// account, so only its owner can see its data, and nobody else can claim it
// out from under them. The "Add a device" flow walks through pick -> connecting
// -> connected, similar to a fitness-tracker pairing flow.
export default function AccountSection({ auth, devices = [], devOnline }) {
  const devById = id => devices.find(d => d.id === id);
  const isOnline = id => { const d = devById(id); return d && devOnline ? devOnline(d) : false; };
  const { label, rename } = useLabels();
  const [mine, setMine] = useState([]);
  const [unclaimed, setUnclaimed] = useState([]);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);
  const [toast, setToast] = useState("");
  const toastTimer = useRef(null);

  const refresh = () => {
    fetch("/api/devices/mine", { credentials: "include" }).then(r => r.json()).then(d => setMine(d.devices ?? []));
    fetch("/api/devices/unclaimed", { credentials: "include" }).then(r => r.json()).then(d => setUnclaimed(d.devices ?? []));
  };
  useEffect(refresh, []);
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const notify = msg => {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 3500);
  };

  const release = async id => {
    await fetch("/api/devices/release", {
      method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: id }),
    });
    notify(`${label(id)} removed from your account.`);
    refresh();
  };

  return (
    <section className="st-sec">
      <div className="st-sec-head"><h3>Account</h3><small>{auth.user?.email}</small></div>

      <div className="acct-box">
        <div className="acct-box-head">
          <h4>Your devices</h4>
          <button className="acct-add-btn" onClick={() => setAdding(true)}>+ Add a device</button>
        </div>
        {mine.length === 0 && <p className="acct-empty">No devices registered yet — only registered devices send data to your account.</p>}
        {mine.map(id => (
          <div key={id} className="acct-row">
            {editing === id ? (
              <input
                className="acct-edit-input"
                autoFocus
                defaultValue={label(id) === id ? "" : label(id)}
                placeholder={id}
                onBlur={e => { rename(id, e.target.value); setEditing(null); }}
                onKeyDown={e => {
                  if (e.key === "Enter") e.target.blur();
                  if (e.key === "Escape") setEditing(null);
                }}
              />
            ) : (
              <span>
                <i className={`acct-dot${isOnline(id) ? " on" : ""}`} />
                {label(id)}{label(id) !== id && <small className="acct-rowid"> · {id}</small>}
                <small className="acct-rowid">{isOnline(id) ? " · Online" : " · Offline"}</small>
              </span>
            )}
            <span className="acct-row-actions">
              <button onClick={() => setEditing(id)}>Edit</button>
              <button onClick={() => release(id)}>Remove</button>
            </span>
          </div>
        ))}
      </div>

      <button className="acct-signout" onClick={auth.logout}>Sign out</button>

      {adding && (
        <AddDeviceFlow
          unclaimed={unclaimed}
          devices={devices}
          devOnline={devOnline}
          onNamed={(id, name) => {
            if (name) rename(id, name);
            notify(`✓ ${name || id} connected to your account.`);
            refresh();
          }}
          onClose={() => { setAdding(false); refresh(); }}
        />
      )}

      {toast && <div className="acct-toast">{toast}</div>}
    </section>
  );
}

function AddDeviceFlow({ unclaimed, devices = [], devOnline, onNamed, onClose }) {
  const [step, setStep] = useState("pick"); // pick -> connecting -> connected -> error
  const [deviceId, setDeviceId] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const timer = useRef(null);

  useEffect(() => () => clearTimeout(timer.current), []);

  const connect = async id => {
    const clean = id.trim();
    if (!clean) return;
    setDeviceId(clean);
    setError("");
    setStep("connecting");
    // brief pause so "connecting" actually reads as a step, not a flicker
    timer.current = setTimeout(async () => {
      const r = await fetch("/api/devices/claim", {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId: clean }),
      });
      const d = await r.json();
      if (!r.ok) { setError(d.error || "could not register that device"); setStep("pick"); return; }
      setStep("connected");
    }, 700);
  };

  return (
    <div className="acct-modal-backdrop" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="acct-modal">
        <button className="acct-modal-close" onClick={onClose} aria-label="Close">×</button>

        {step === "pick" && (
          <>
            <h3>Add a device</h3>
            <p className="acct-sub">Pick a sensor that's broadcasting nearby, or enter its ID directly.</p>

            {unclaimed.length > 0 ? (
              <div className="acct-pick-list">
                {unclaimed.map(id => (
                  <button key={id} className="acct-pick-row" onClick={() => connect(id)}>
                    <span className="acct-pick-dot" />
                    <span>{id}</span>
                    <span className="acct-pick-cta">Connect</span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="acct-empty">No unregistered sensors detected yet. Power on your device, or enter its ID below.</p>
            )}

            <div className="acct-claim">
              <input placeholder="e.g. FS-3A9F2C" value={deviceId} onChange={e => setDeviceId(e.target.value)}
                onKeyDown={e => e.key === "Enter" && connect(deviceId)} />
              <button onClick={() => connect(deviceId)}>Connect</button>
            </div>
            {error && <p className="acct-err">{error}</p>}
          </>
        )}

        {step === "connecting" && (
          <div className="acct-status">
            <div className="acct-spinner" />
            <h3>Connecting to {deviceId}…</h3>
            <p className="acct-sub">Registering this sensor to your account.</p>
          </div>
        )}

        {step === "connected" && (
          <div className="acct-status">
            <div className="acct-check">✓</div>
            <h3>Device connected!</h3>
            <p className="acct-sub">{deviceId} is now registered to your account.</p>
            {(() => {
              const d = devices.find(x => x.id === deviceId);
              const online = d && devOnline ? devOnline(d) : false;
              return (
                <p className="acct-sub">
                  <i className={`acct-dot${online ? " on" : ""}`} />
                  {online ? "Sending data now." : "Not sending data yet — make sure it's powered on."}
                </p>
              );
            })()}
            <label className="acct-name-label">
              Give it a name (optional)
              <input autoFocus placeholder={deviceId} value={name} onChange={e => setName(e.target.value)} />
            </label>
            <button className="acct-done-btn" onClick={() => { onNamed(deviceId, name); onClose(); }}>Done</button>
          </div>
        )}
      </div>
    </div>
  );
}
