import { changedOutside, setDevice } from "@/logic/device";
import { sendMenu } from "./desktop-events";
import { inDesktopApp } from "./plan-store";

/**
 * This browser (or the desktop app's window) for the logic (logic/device.ts): settings in localStorage. Importing it is
 * enough; every module that reads the logic's stores for React does.
 */
const here = typeof window !== "undefined";
setDevice({
  get: (key) => (here ? localStorage.getItem(key) : null),
  set: (key, value) => here && localStorage.setItem(key, value),
  remove: (key) => here && localStorage.removeItem(key),
  desktop: inDesktopApp,
  narrow: () => here && window.innerWidth < 768,
  send: sendMenu,
});
if (here) window.addEventListener("storage", (e) => changedOutside(e.key));
