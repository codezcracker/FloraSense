import { useEffect, useState, useCallback } from "react";

export function useAuth() {
  const [user, setUser] = useState(undefined); // undefined = loading, null = signed out
  const [error, setError] = useState("");

  const refresh = useCallback(() => {
    fetch("/api/auth/me", { credentials: "include" })
      .then(r => r.json()).then(d => setUser(d.user ?? null))
      .catch(() => setUser(null));
  }, []);

  useEffect(refresh, [refresh]);

  const call = async (path, body) => {
    setError("");
    try {
      const r = await fetch(path, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const d = await r.json();
      if (!r.ok) { setError(d.error || "something went wrong"); return false; }
      if (d.user !== undefined) setUser(d.user);
      return true;
    } catch { setError("could not reach the server"); return false; }
  };

  const register = (email, password) => call("/api/auth/register", { email, password });
  const login = (email, password) => call("/api/auth/login", { email, password });
  const logout = async () => { await call("/api/auth/logout", {}); setUser(null); };

  return { user, error, register, login, logout };
}
