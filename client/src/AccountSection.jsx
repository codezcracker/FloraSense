import { useEffect, useState } from "react";

// Account info + device registration: claiming a device ties it to this account,
// so only its owner can see its data, and nobody else can claim it out from under them.
export default function AccountSection({ auth }) {
  const [mine, setMine] = useState([]);
  const [unclaimed, setUnclaimed] = useState([]);
  const [deviceId, setDeviceId] = useState("");
  const [msg, setMsg] = useState("");

  const refresh = () => {
    fetch("/api/devices/mine", { credentials: "include" }).then(r => r.json()).then(d => setMine(d.devices ?? []));
    fetch("/api/devices/unclaimed", { credentials: "include" }).then(r => r.json()).then(d => setUnclaimed(d.devices ?? []));
  };
  useEffect(refresh, []);

  const claim = async id => {
    setMsg("");
    const r = await fetch("/api/devices/claim", {
      method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: id }),
    });
    const d = await r.json();
    if (!r.ok) { setMsg(d.error || "could not register that device"); return; }
    setDeviceId("");
    refresh();
  };

  const release = async id => {
    await fetch("/api/devices/release", {
      method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: id }),
    });
    refresh();
  };

  return (
    <section className="st-sec">
      <div className="st-sec-head"><h3>Account</h3><small>{auth.user?.email}</small></div>

      <div className="acct-box">
        <h4>Your registered devices</h4>
        {mine.length === 0 && <p className="acct-empty">No devices registered yet — only registered devices send data to your account.</p>}
        {mine.map(id => (
          <div key={id} className="acct-row">
            <span>{id}</span>
            <button onClick={() => release(id)}>Remove</button>
          </div>
        ))}
      </div>

      {unclaimed.length > 0 && (
        <div className="acct-box">
          <h4>Sensors seen, not yet registered</h4>
          {unclaimed.map(id => (
            <div key={id} className="acct-row">
              <span>{id}</span>
              <button onClick={() => claim(id)}>Register to me</button>
            </div>
          ))}
        </div>
      )}

      <div className="acct-box">
        <h4>Register a device by id</h4>
        <div className="acct-claim">
          <input placeholder="e.g. FS-3A9F2C" value={deviceId} onChange={e => setDeviceId(e.target.value)} />
          <button onClick={() => deviceId.trim() && claim(deviceId.trim())}>Register</button>
        </div>
        {msg && <p className="acct-err">{msg}</p>}
      </div>

      <button className="acct-signout" onClick={auth.logout}>Sign out</button>
    </section>
  );
}
