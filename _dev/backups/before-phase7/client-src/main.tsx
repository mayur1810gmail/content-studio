import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { labelTables } from "./lib/tableLabels.ts";
import "./style.css";
import "./refine.css";
import "./ads.css";

const root = document.getElementById("root")!;
createRoot(root).render(<App />);
labelTables(root);
