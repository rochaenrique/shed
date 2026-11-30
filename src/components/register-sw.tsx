"use client";

import { useEffect } from "react";

/** Registers the service worker in production builds only (in dev it would cache stale code). */
export function RegisterServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch((e) => console.warn("service worker not registered", e));
  }, []);
  return null;
}
