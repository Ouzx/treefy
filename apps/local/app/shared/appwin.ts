/**
 * Whether the page runs in the app window treefy app opened: ?app on its address, which treefy app puts there only for a
 * Chromium-family browser's --app window (open.ts#showApp) and the opener page carries on; kept for reloads. A snapshot page never.
 */
export const appWindow = (search: string, snapshot: boolean) =>
  !snapshot && new URLSearchParams(search).has("app");

type Key = Pick<
  KeyboardEvent,
  "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey"
>;

// With Ctrl, or ⌘: print, save, view source, open a file, history, downloads, bookmark; with Shift too, their kin
const MOD = new Set(["p", "s", "u", "o", "h", "j", "d"]);
// With Ctrl and Shift alone, as Ctrl+Delete deletes a word: the bookmarks bar, clear the browsing data
const SHIFTED = new Set(["b", "delete"]);
// Caret browsing, the menu bar, the browser's help
const BARE = new Set(["F1", "F7", "F10"]);

/**
 * The browser's own shortcuts a page can catch that break the app's feel in its window: print, save, view source and the like,
 * and the developer tools' unless `devtools` keeps them. Zoom, reload, find, text editing and the app's own keys aren't among them.
 */
export function browserKey(e: Key, devtools: boolean) {
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  const tools =
    e.key === "F12" ||
    (mod && e.shiftKey && ["i", "j", "c"].includes(k)) ||
    (e.metaKey && e.altKey && ["i", "j", "c", "u"].includes(k));
  if (tools) {
    return !devtools;
  }
  return (
    (mod && !e.altKey && (MOD.has(k) || (e.shiftKey && SHIFTED.has(k)))) ||
    (!mod && BARE.has(e.key))
  );
}
