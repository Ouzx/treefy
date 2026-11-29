import { THEME_STORAGE_KEY } from "./theme.ts";

/**
 * Pre-paint bootstrap of the visitor's theme, inlined in <head> so a page never flashes the wrong one: `data-theme` on <html> when
 * they picked light or dark, nothing for the system's, as the web app keeps it. It also sets `.light` when the page is light, which
 * the dashboard's Blueprint print reads, so the admin follows the same choice. A constant string (not `define:vars`):
 * `astro.config.ts` hashes it into the CSP at build time.
 */
export const themeScript = `(() => {
  const root = document.documentElement;
  let theme = null;
  try { theme = localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)}); } catch {}
  if (theme === "light" || theme === "dark") { root.dataset.theme = theme; }
  root.classList.toggle("light", theme ? theme === "light" : matchMedia("(prefers-color-scheme: light)").matches);
})();`;
