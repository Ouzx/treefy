import type { Locale } from "@orkide/i18n";
import { m } from "@orkide/i18n/messages";

/*
 * The banner a preview opens under (`/try/<sample>`): a demo on a sample repo, and installing treefy to use it on your own. The web
 * Worker adds it as the snapshot page streams through (`withBanner`), so no snapshot is rebuilt for it: its stylesheet at the end of
 * the head, its markup and script first in the body, outside `#app`, which the app renders into. The page's policy lets the two in
 * by their hashes (`policy`).
 *
 * It stays at the top, over the app's own sticky bar, however far a page scrolls: fixed, as the body is only a window tall and a
 * sticky one would leave with it. The body's padding takes its height off the app, so nothing hides under it and the page never
 * scrolls for it. The app measures the window by `--vh`, a hundredth of its height (apps/local/app/shared/base.css), fills it
 * with `#app`, sticks `.topbar` to the top and hangs its find bar there: here `--vh` leaves the banner out, `#app` fills what the
 * padding leaves and the two stand under the banner. Its script keeps the banner's height in `--try` as it wraps, and closed, it's gone, for the
 * rest of the tab's session.
 */

const STYLE = `
:root { --try: 41px; --vh: calc(1vh / var(--zoom, 1) - var(--try) / 100); }
body { padding-top: var(--try); }
.topbar { top: var(--try); }
.fd { margin-top: var(--try); }
.try-bar {
  position: fixed;
  inset: 0 0 auto;
  z-index: 40;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  box-sizing: border-box;
  padding: 10px max(12px, env(safe-area-inset-right, 0px)) 10px max(16px, env(safe-area-inset-left, 0px));
  border-bottom: 1px solid color-mix(in srgb, var(--accent, #005fcc) 22%, var(--border, #d8d8df));
  background: color-mix(in srgb, var(--accent, #005fcc) 7%, var(--bg, #fff));
  color: var(--fg-2, #4b4b55);
  font: 13px/20px var(--font-sans, system-ui, sans-serif);
}
.try-dot {
  position: relative;
  flex: none;
  width: 8px;
  height: 8px;
  margin: 6px 2px 0 0;
  border-radius: 50%;
  background: var(--accent, #005fcc);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent, #005fcc) 20%, transparent);
}
.try-dot::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background: var(--accent, #005fcc);
  animation: try-ping 1.6s cubic-bezier(0.22, 1, 0.36, 1) 0.6s 2 both;
}
.try-text {
  flex: 1;
  min-width: 0;
  margin: 0;
}
.try-text b {
  color: var(--fg, #16161a);
  font-weight: 500;
}
.try-text a {
  color: var(--accent, #005fcc);
  font-weight: 500;
  text-decoration: none;
  white-space: nowrap;
}
.try-text a:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}
.try-go {
  margin-left: 4px;
  vertical-align: -2px;
  transition: transform 250ms cubic-bezier(0.34, 1.36, 0.64, 1);
}
.try-text a:hover .try-go {
  transform: translateX(3px);
}
.try-close {
  flex: none;
  display: inline-grid;
  place-items: center;
  width: 28px;
  height: 28px;
  margin: -4px 0;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: none;
  color: var(--fg-3, #686873);
  cursor: pointer;
  transition: background-color 150ms ease-out, color 150ms ease-out, transform 150ms ease-out;
}
.try-close:hover {
  background: color-mix(in srgb, var(--fg, #16161a) 8%, transparent);
  color: var(--fg, #16161a);
}
.try-close:active {
  transform: scale(0.92);
}
@keyframes try-ping {
  from { opacity: 0.5; transform: none; }
  to { opacity: 0; transform: scale(3.2); }
}
@media (max-width: 599px) {
  :root { --try: 61px; }
  .try-text a { white-space: normal; }
}
@media (prefers-reduced-motion: reduce) {
  .try-dot::after { animation: none; opacity: 0; }
  .try-go, .try-close { transition: none; }
}
`;

const SCRIPT = `
(() => {
  const bar = document.getElementById("treefy-try");
  const root = document.documentElement;
  const gone = () => {
    bar.remove();
    root.style.setProperty("--try", "0px");
  };
  try {
    if (sessionStorage.getItem("treefy-try") === "closed") return gone();
  } catch {}
  new ResizeObserver(() => root.style.setProperty("--try", bar.offsetHeight + "px")).observe(bar);
  bar.querySelector("button").addEventListener("click", () => {
    try {
      sessionStorage.setItem("treefy-try", "closed");
    } catch {}
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return gone();
    bar.animate({ opacity: [1, 0] }, { duration: 150, easing: "ease-out" }).finished.then(gone);
  });
})();
`;

/** Text and attribute values as HTML holds them. */
const esc = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll('"', "&quot;");

const icon = (path: string, className = "") =>
  `<svg${className && ` class="${className}"`} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;

/** What the banner adds to a page: the stylesheet for the head, the markup and its script for the body's start. */
export const banner = (locale: Locale) => {
  const options = { locale };
  const close = esc(m.try_banner_close({}, options));
  return {
    body: `<aside class="try-bar" id="treefy-try" aria-label="${esc(m.try_banner_label({}, options))}"><span class="try-dot" aria-hidden="true"></span><p class="try-text"><b>${esc(m.try_banner_text({}, options))}</b> <a href="/#download">${esc(m.try_banner_link({}, options))}${icon("M5 12h14M13 6l6 6-6 6", "try-go")}</a></p><button type="button" class="try-close" aria-label="${close}" title="${close}">${icon("M6 6l12 12M18 6 6 18")}</button></aside><script>${SCRIPT}</script>`,
    head: `<style>${STYLE}</style>`,
  };
};

/** The snapshot page with the banner added as it streams through. */
export const withBanner = (page: Response, locale: Locale): Response => {
  const { body, head } = banner(locale);
  return new HTMLRewriter()
    .on("head", {
      element: (element) => {
        element.append(head, { html: true });
      },
    })
    .on("body", {
      element: (element) => {
        element.prepend(body, { html: true });
      },
    })
    .transform(page);
};

const digest = async (text: string) =>
  `'sha256-${btoa(
    String.fromCodePoint(
      ...new Uint8Array(
        await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))
      )
    )
  )}'`;

/**
 * The page's policy with the banner's stylesheet and script let in by their hashes, beside the page's own; in place of `'none'`
 * where the page had neither.
 */
export const policy = async (csp: string): Promise<string> => {
  const hashes: Record<string, string> = {
    "script-src": await digest(SCRIPT),
    "style-src": await digest(STYLE),
  };
  return csp
    .split("; ")
    .map((directive) => {
      const [name = "", ...sources] = directive.split(" ");
      const hash = hashes[name];
      return hash
        ? [name, ...sources.filter((source) => source !== "'none'"), hash].join(
            " "
          )
        : directive;
    })
    .join("; ");
};
