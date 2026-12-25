import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import AuthGate from "./AuthGate.jsx";
import "./styles.css";
import "./theme.css";
import "./tracker.css";
import "./designer.css";
import "./glass.css";
import "./auth.css";

createRoot(document.getElementById("root")).render(
  <AuthGate>{auth => <App auth={auth} />}</AuthGate>
);
