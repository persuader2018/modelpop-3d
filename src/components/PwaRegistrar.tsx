"use client";

import { useEffect } from "react";

/** Registers the service worker so ModelPop 3D is installable as a mobile PWA. */
export function PwaRegistrar() {
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }

    navigator.serviceWorker.register("/sw.js").catch(() => {
      // Service worker registration failure should never block app usage.
    });
  }, []);

  return null;
}
