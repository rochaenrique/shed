"use client";

import { useEffect } from "react";
import { inDesktopApp } from "@/lib/plan-store";

/**
 * Registers the service worker in production builds only. In dev it would
 * cache stale code, so dev removes one a production build left on the same
 * address (and its cache of code files). The plan lives in IndexedDB, which
 * this never touches.
 */
export function RegisterServiceWorker() {
  useEffect(() => {
    // the desktop app is its own files: no service worker to keep it offline
    if (!("serviceWorker" in navigator) || inDesktopApp()) return;
    if (process.env.NODE_ENV !== "production") {
      void (async () => {
        const regs = await navigator.serviceWorker.getRegistrations();
        if (regs.length === 0) return;
        await Promise.all(regs.map((r) => r.unregister()));
        await Promise.all((await caches.keys()).filter((k) => k.startsWith("shed-")).map((k) => caches.delete(k)));
        // the page itself was loaded through the old worker: load it again, from the dev server
        if (navigator.serviceWorker.controller) location.reload();
      })().catch((e) => console.warn("old service worker not removed", e));
      return;
    }
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch((e) => console.warn("service worker not registered", e));
  }, []);
  return null;
}
