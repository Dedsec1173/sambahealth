import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App } from "./App";
import { AuthProvider } from "./shared/auth";
import "./i18n";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AuthProvider>
      <BrowserRouter
        basename={(import.meta.env.BASE_URL || "/").replace(/\/$/, "") || "/"}
      >
        <App />
      </BrowserRouter>
    </AuthProvider>
  </StrictMode>,
);
