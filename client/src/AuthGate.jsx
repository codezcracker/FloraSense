import { useState } from "react";
import { useAuth } from "./auth.js";

// Gates the whole app behind sign-in. Email/password and Google sign-in; phone/OTP
// needs an SMS provider, so it's not wired up yet.
export default function AuthGate({ children }) {
  const auth = useAuth();
  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  if (auth.user === undefined) return null; // checking session
  if (auth.user) return children(auth);

  const submit = async e => {
    e.preventDefault();
    setBusy(true);
    await (mode === "login" ? auth.login(email, password) : auth.register(email, password));
    setBusy(false);
  };

  return (
    <div className="auth-gate">
      <form className="auth-card" onSubmit={submit}>
        <div className="auth-logo">
          <svg viewBox="0 0 48 48" aria-hidden="true" width="40" height="40">
            <path d="M24 42V20" stroke="#4c8b35" strokeWidth="3" strokeLinecap="round" />
            <path d="M24 24C24 13 30 6 40 5c0 11-6 18-16 19z" fill="#7cc24a" />
            <path d="M24 29C24 20 18 14 8 13c0 10 6 16 16 16z" fill="#4c9a35" />
          </svg>
          <b>FloraSense</b>
        </div>
        <h2>{mode === "login" ? "Sign in" : "Create your account"}</h2>
        <p className="auth-sub">Your sensors and data are private to your account.</p>

        <label>Email
          <input type="email" required value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" />
        </label>
        <label>Password
          <input type="password" required minLength={6} value={password} onChange={e => setPassword(e.target.value)}
            autoComplete={mode === "login" ? "current-password" : "new-password"} />
        </label>

        {auth.error && <div className="auth-err">{auth.error}</div>}

        <button className="auth-submit" type="submit" disabled={busy}>
          {busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
        </button>

        <button type="button" className="auth-google" onClick={() => { window.location.href = "/api/auth/google"; }}>
          Continue with Google
        </button>

        <button type="button" className="auth-switch" onClick={() => setMode(mode === "login" ? "register" : "login")}>
          {mode === "login" ? "New here? Create an account" : "Already have an account? Sign in"}
        </button>
      </form>
    </div>
  );
}
