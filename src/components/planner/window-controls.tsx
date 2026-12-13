"use client";

import { Copy, Minus, Square, X } from "lucide-react";
import { useEffect, useState } from "react";
import { inDesktopApp } from "@/lib/plan-store";

/**
 * The desktop app draws its own title bar (no system one, 13 Dec 2026): minimize, maximize and close at its
 * right, as Windows has them. Close does what the system's did: hides the window, shed keeps running in the tray.
 */
const win = () => import("@tauri-apps/api/window").then((m) => m.getCurrentWindow());

export function WindowControls() {
  const [desktop, setDesktop] = useState(false);
  const [max, setMax] = useState(false);
  useEffect(() => {
    if (!inDesktopApp()) return;
    let off: (() => void) | undefined;
    let live = true;
    void win().then(async (w) => {
      if (!live) return;
      setDesktop(true);
      setMax(await w.isMaximized());
      off = await w.onResized(async () => setMax(await w.isMaximized()));
    });
    return () => {
      live = false;
      off?.();
    };
  }, []);
  if (!desktop) return null;
  const btn = "flex h-8 w-11 items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground";
  return (
    <div className="flex shrink-0 self-stretch" aria-label="Window">
      <button type="button" aria-label="Minimize" title="Minimize" onClick={() => void win().then((w) => w.minimize())} className={btn}>
        <Minus className="size-3.5" />
      </button>
      <button type="button" aria-label={max ? "Restore" : "Maximize"} title={max ? "Restore" : "Maximize"} onClick={() => void win().then((w) => w.toggleMaximize())} className={btn}>
        {max ? <Copy className="size-3 -scale-x-100" /> : <Square className="size-3" />}
      </button>
      <button type="button" aria-label="Close" title="Close (shed keeps running in the tray)" onClick={() => void win().then((w) => w.close())} className={`${btn} hover:bg-red-600 hover:text-white`}>
        <X className="size-4" />
      </button>
    </div>
  );
}
