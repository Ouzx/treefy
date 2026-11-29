/**
 * Identity of the site owner, used by JSON-LD, feeds and the footer.
 * Edit here — every surface reads from this object.
 */
export const owner = {
  github: "https://github.com/Ouzx",
  name: "Oğuzhan Kandakoğlu",
} as const;

/** Public origin, from `site` in `astro.config.ts`. */
export const siteUrl = new URL(import.meta.env.SITE);

export const absoluteUrl = (path: string): string =>
  new URL(path, siteUrl).href;

/** treefy itself: its repository, its releases, and the lines that install it. */
export const project = {
  citation: "https://github.com/Ouzx/treefy/blob/main/CITATION.cff",
  /**
   * The lines that install the CLI and the app, on Linux and macOS and on Windows (PowerShell): the site's `/install.sh` and
   * `/install.ps1` are counted, then redirect to the script on the latest release.
   */
  install: `curl -fsSL ${absoluteUrl("/install.sh")} | sh`,
  installWindows: `irm ${absoluteUrl("/install.ps1")} | iex`,
  /** The Claude Code plugin, from the repository as its marketplace. */
  plugin: "/plugin install treefy --marketplace Ouzx/treefy",
  releases: "https://github.com/Ouzx/treefy/releases/latest",
  repo: "https://github.com/Ouzx/treefy",
} as const;

/**
 * The same path and query on the public origin. The path is set, not resolved, so a path such as
 * `//evil.example` stays a path on this site instead of becoming another host.
 */
export const onSite = (url: URL): URL => {
  const target = new URL(siteUrl);
  target.pathname = url.pathname;
  target.search = url.search;
  return target;
};
