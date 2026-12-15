"use client";

import { useEffect } from "react";

// Enregistre le Service Worker en prod pour pouvoir ouvrir le compteur hors-ligne
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    if (process.env.NODE_ENV !== "production") {
      return;
    }
    if (!("serviceWorker" in navigator)) {
      return;
    }
    void navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      // Ignore si navigateur bloque les SW
    });
  }, []);

  return null;
}
