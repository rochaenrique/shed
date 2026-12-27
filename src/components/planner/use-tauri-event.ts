import { useEffect, useRef } from "react";
import { inDesktopApp } from "@/lib/plan-store";

/** Listens to an event of the desktop app's shell, or of another window, while mounted. */
export function useTauriEvent<T>(name: string, handler: (payload: T) => void) {
  const h = useRef(handler);
  useEffect(() => {
    h.current = handler;
  });
  useEffect(() => {
    if (!inDesktopApp()) return;
    let stop: (() => void) | null = null;
    let alive = true;
    void import("@tauri-apps/api/event")
      .then(({ listen }) => listen<T>(name, (e) => h.current(e.payload)))
      .then((u) => (alive ? (stop = u) : u()));
    return () => {
      alive = false;
      stop?.();
    };
  }, [name]);
}
