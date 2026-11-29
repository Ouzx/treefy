export const THEME_STORAGE_KEY = "treefy-theme";

/** As the web app's Settings › Theme: the system's (the default, also without JavaScript), light or dark. */
export type Theme = "system" | "light" | "dark";

/**
 * Applies a theme and keeps it for this browser. The choice lives in localStorage, so the cached HTML is the same for everyone;
 * the pre-paint script (theme-script.ts) applies it before the first frame of every page.
 */
export const storeTheme = (theme: Theme): void => {
  try {
    if (theme === "system") {
      localStorage.removeItem(THEME_STORAGE_KEY);
    } else {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    }
  } catch {
    // Storage can be unavailable (private mode, disabled cookies): the choice lasts for the page.
  }
  const root = document.documentElement;
  if (theme === "system") {
    delete root.dataset.theme;
  } else {
    root.dataset.theme = theme;
  }
  root.classList.toggle(
    "light",
    theme === "system"
      ? matchMedia("(prefers-color-scheme: light)").matches
      : theme === "light"
  );
};

/** The theme picked on this page: what the pre-paint script set from storage, else the system's. */
export const currentTheme = (): Theme => {
  const set = document.documentElement.dataset.theme;
  return set === "light" || set === "dark" ? set : "system";
};
