import { createRoot } from "react-dom/client";
import { HashRouter } from "react-router";
import "@fontsource/lexend-deca/400.css";
import "@fontsource/lexend-deca/600.css";
import App from "./App.jsx";
import "./styles.css";

createRoot(document.getElementById("root")).render(
  <HashRouter>
    <App />
  </HashRouter>,
);
