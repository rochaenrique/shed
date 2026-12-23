import { inDesktopApp } from "./plan-store";

/** System notifications: the desktop app's own, or the browser's once it was allowed (asked for from a click only, askToNotify). */

export async function notifyDesktop(title: string, body: string) {
  const n = await import("@tauri-apps/plugin-notification");
  if (!(await n.isPermissionGranted()) && (await n.requestPermission()) !== "granted") return;
  n.sendNotification({ title, body });
}

export type NotifyAccess = "yes" | "ask" | "blocked" | "none";

/** Whether a notification would show: the desktop app asks Windows itself; a browser may still have to be asked. */
export function notifyAccess(): NotifyAccess {
  if (inDesktopApp()) return "yes";
  if (typeof Notification === "undefined") return "none";
  return Notification.permission === "granted" ? "yes" : Notification.permission === "denied" ? "blocked" : "ask";
}

/** Asks the browser. Only from a click or a command: never on load. */
export async function askToNotify(): Promise<void> {
  if (notifyAccess() === "ask") await Notification.requestPermission();
}

/** `tag`: the same one shows once, whichever tab sends it. */
export async function notify(title: string, body: string, tag: string) {
  if (inDesktopApp()) return notifyDesktop(title, body);
  if (notifyAccess() !== "yes") return;
  try {
    const n = new Notification(title, { body, tag, silent: true });
    n.onclick = () => (window.focus(), n.close());
  } catch {
    // a phone's browser only lets a service worker notify: none there
  }
}
