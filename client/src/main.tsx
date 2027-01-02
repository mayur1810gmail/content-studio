import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { AuthGate } from "./components/AuthGate.tsx";
import { installAuthFetch } from "./lib/auth.ts";
import { labelTables } from "./lib/tableLabels.ts";
import Pair from "./pages/Pair.tsx";
import "./style.css";
import "./refine.css";
import "./ads.css";
import "./phase7.css";
import "./phase8.css";
import "./phase9.css";

installAuthFetch();

const root = document.getElementById("root")!;
// An unpaired phone lands on /pair; everything else is the app.
createRoot(root).render(
  location.pathname === "/pair" ? (
    <Pair />
  ) : (
    <AuthGate>
      <App />
    </AuthGate>
  ),
);
labelTables(root);

// Installable app + push notifications (browsers allow this on localhost and https only).
if ("serviceWorker" in navigator && isSecureContext)
  addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
