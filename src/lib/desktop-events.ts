/**
 * Page events the desktop app's bridge (desktop-bridge.tsx) sends to the
 * parts of the page that own an action, so the bridge needn't reach into them.
 */
/** a native menu item was chosen: `detail` is its id ("import", "export", "undo", "view-plan", …) */
export const MENU_EVENT = "shed:menu";
/** a plan file was opened with the app: `detail` is its text */
export const OPEN_EVENT = "shed:open";

export const sendMenu = (id: string) => window.dispatchEvent(new CustomEvent(MENU_EVENT, { detail: id }));
export const sendOpenedFile = (text: string) => window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: text }));
