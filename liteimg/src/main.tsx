import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./ui/App.tsx";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("LiteImg root element is missing");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
