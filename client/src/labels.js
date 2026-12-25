import { useCallback, useEffect, useState } from "react";

const LS_KEY = "fs-labels";

// custom, rememberable names for sensors: system id (e.g. "FS-3A9F2C") -> label the user picked
export function useLabels() {
  const [labels, setLabels] = useState(() => {
    try { return JSON.parse(localStorage.getItem(LS_KEY)) ?? {}; } catch { return {}; }
  });

  useEffect(() => {
    fetch("/api/labels").then(r => r.json()).then(l => {
      if (l && typeof l === "object") { setLabels(l); localStorage.setItem(LS_KEY, JSON.stringify(l)); }
    }).catch(() => {});
  }, []);

  const rename = useCallback((id, name) => {
    setLabels(prev => {
      const next = { ...prev };
      if (name && name.trim()) next[id] = name.trim().slice(0, 40); else delete next[id];
      localStorage.setItem(LS_KEY, JSON.stringify(next));
      fetch("/api/labels", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next) }).catch(() => {});
      return next;
    });
  }, []);

  const label = useCallback(id => labels[id] || id, [labels]);

  return { labels, label, rename };
}
