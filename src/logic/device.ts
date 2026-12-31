/**
 * The device the app runs on, as the logic sees it: where its settings are kept, and the few things about the place that
 * change what the logic says. Whoever runs the logic gives one with `setDevice` (the browser's and the desktop app's is
 * lib/device.ts); without one nothing is kept.
 *
 * What is kept here is about this device, never about the plan: no step of Undo, nothing to sync.
 */
export interface Device {
  /** the value kept under a name, null when there is none. All three may throw (storage that is blocked or full), as a browser's do */
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
  /** in the desktop app: its own commands work, and no browser takes keys for itself */
  desktop(): boolean;
  /** a phone's width: the first layout is Today */
  narrow(): boolean;
  /** hands a command to whoever carries it out */
  send(command: string): void;
}

const NONE: Device = { get: () => null, set() {}, remove() {}, desktop: () => false, narrow: () => false, send() {} };
let device = NONE;
/** `null`: none again. */
export const setDevice = (d: Device | null) => void (device = d ?? NONE);

/** What is kept on the device. */
export const kept = {
  get: (key: string) => device.get(key),
  set: (key: string, value: string) => device.set(key, value),
  remove: (key: string) => device.remove(key),
};
export const onDesktop = () => device.desktop();
export const onNarrowScreen = () => device.narrow();
export const sendCommand = (id: string) => device.send(id);

const outside = new Set<(key: string | null) => void>();
/** Another tab or window changed what is kept (`null`: all of it). */
export const changedOutside = (key: string | null) => {
  for (const f of outside) f(key);
};
/** Runs when it does. Returns how to stop. */
export const onChangedOutside = (f: (key: string | null) => void) => (outside.add(f), () => void outside.delete(f));

/** Who listens to a store: `subscribe` returns how to stop, `changed` tells them all. */
export function createListeners() {
  const listeners = new Set<() => void>();
  return {
    subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)),
    changed: () => {
      for (const l of listeners) l();
    },
  };
}
