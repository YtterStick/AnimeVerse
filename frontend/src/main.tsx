import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AuthProvider } from "./contexts/AuthContext";
import { TitleLanguageProvider } from "./contexts/TitleLanguageContext";
import { ToastProvider } from "./contexts/ToastContext";
import { LayoutProvider } from "./contexts/LayoutContext";
import { App } from "./App";
import "./index.css";

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js")
      .then((reg) => {
        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState === "visible") {
            reg.update().catch(() => {});
          }
        });
      })
      .catch(() => {});
  });
}

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Failed to find the root element");
}

createRoot(rootElement).render(
  <StrictMode>
    <AuthProvider>
      <TitleLanguageProvider>
        <ToastProvider>
          <LayoutProvider>
            <App />
          </LayoutProvider>
        </ToastProvider>
      </TitleLanguageProvider>
    </AuthProvider>
  </StrictMode>
);

const bootSplash = document.getElementById("av-boot");
if (bootSplash) {
  const isStandalone =
    window.matchMedia?.("(display-mode: standalone)")?.matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  let alreadyBooted = false;
  try {
    alreadyBooted = sessionStorage.getItem("aniverse:booted") === "1";
    sessionStorage.setItem("aniverse:booted", "1");
  } catch {
    // Ignore storage errors
  }
  const holdMs = isStandalone && !alreadyBooted ? 650 : 0;
  if (holdMs === 0) {
    bootSplash.remove();
  } else {
    window.setTimeout(() => {
      bootSplash.style.opacity = "0";
      bootSplash.style.pointerEvents = "none";
      window.setTimeout(() => bootSplash.remove(), 280);
    }, holdMs);
  }
}
