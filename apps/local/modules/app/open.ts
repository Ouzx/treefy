import { execFileSync, spawn } from "node:child_process";
import { accessSync, constants, existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";

import { apart } from "./share";

/** The browsers whose --app opens a page in a window of its own, with no tabs or address bar: Chromium and the ones built on it. */
const CHROMIUMS = [
  "google-chrome-stable",
  "google-chrome",
  "chromium",
  "chromium-browser",
  "brave-browser",
  "microsoft-edge-stable",
  "microsoft-edge",
  "vivaldi-stable",
  "vivaldi",
];
const MAC_CHROMIUMS = [
  "Google Chrome",
  "Chromium",
  "Brave Browser",
  "Microsoft Edge",
  "Vivaldi",
];

/** Where Windows keeps them, under a folder of programs, one for all users or one's own. */
const WINDOWS_CHROMIUMS = [
  String.raw`Microsoft\Edge\Application\msedge.exe`,
  String.raw`Google\Chrome\Application\chrome.exe`,
  String.raw`BraveSoftware\Brave-Browser\Application\brave.exe`,
];

/**
 * The Chromium-family browser that opens the app in a window of its own: $TREEFY_BROWSER when it is set ("" for none, the default
 * browser then), else the first of CHROMIUMS on the PATH; a snap's is left out, as it can't read the opener page in a hidden folder.
 */
export function chromium(path = process.env.PATH ?? "") {
  if (process.env.TREEFY_BROWSER !== undefined) {
    return process.env.TREEFY_BROWSER || undefined;
  }
  for (const name of CHROMIUMS) {
    for (const dir of path.split(delimiter)) {
      if (dir && !dir.startsWith("/snap/")) {
        try {
          accessSync(join(dir, name), constants.X_OK);
          return join(dir, name);
        } catch {}
      }
    }
  }
  return undefined;
}

/**
 * Whether the browser that opens an HTML file here is a snap (Ubuntu's Firefox and Chromium), which can't read a hidden folder in
 * your home, as snap's home interface lets it read only the rest: its desktop file, as xdg-mime names it, runs it from /snap/bin.
 */
function snapBrowser() {
  try {
    const file = execFileSync("xdg-mime", ["query", "default", "text/html"], {
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    const at = [
      process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"),
      ...(process.env.XDG_DATA_DIRS || "/usr/local/share:/usr/share").split(
        ":"
      ),
    ]
      .map((d) => join(d, "applications", file))
      .find((f) => file && existsSync(f));
    return (
      at !== undefined &&
      /^Exec=.*\/snap\/bin\//m.test(readFileSync(at, "utf-8"))
    );
  } catch {
    return false;
  }
}

/** Starts a program in the background, its output dropped; one that can't start is let be, as the address printed is enough. */
const run = (cmd: string, args: string[]) =>
  spawn(...apart(cmd, args), { detached: true, stdio: "ignore" })
    .on("error", () => {})
    .unref();

/** The opener page with ?app on it, which tells the page it's in the app window: no browser menu or shortcuts there (shared/appwin.ts). */
const inWindow = (page: string) => {
  const u = new URL(page);
  u.searchParams.set("app", "1");
  return u.href;
};

/**
 * The flags the app window opens with: in a browser profile of treefy's own, beside its keys (`<config>/treefy/chrome`), so the
 * window is never your everyday browser: none of its extensions read the review, and quitting either leaves the other open. Its
 * folder Default, as the Wayland app id ends in it (scripts/install.sh, StartupWMClass); no first-run page or default-browser ask.
 */
export const windowArgs = (page: string) => [
  `--user-data-dir=${join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "treefy", "chrome")}`,
  "--profile-directory=Default",
  "--no-first-run",
  "--no-default-browser-check",
  `--app=${inWindow(page)}`,
];

/**
 * Shows the app: the opener page (a file URL, which sends the browser on with the key) in a Chromium-family browser's app window,
 * told so by ?app, else in the default browser's tab; a snap browser gets `bare`, the address without the key, whose page says to
 * open the link printed. $TREEFY_BROWSER names it on every system, on a Mac an app by its name too; else Windows takes Edge, Chrome or
 * Brave, and a Mac the first Chromium-family app it has. Never through cmd, which reads a %name% in a route as a variable of its own.
 * The last argument is the system, a test's another.
 */
export function showApp(
  page: string,
  bare: string,
  start: (cmd: string, args: string[]) => unknown = run,
  { platform, has }: { platform: string; has: (path: string) => boolean } = {
    platform: process.platform,
    has: existsSync,
  }
) {
  const own = process.env.TREEFY_BROWSER;
  if (platform === "win32") {
    const { env } = process;
    const browser =
      own ??
      WINDOWS_CHROMIUMS.flatMap((exe) =>
        [env["ProgramFiles(x86)"], env.ProgramFiles, env.LOCALAPPDATA].flatMap(
          (dir) => (dir ? [`${dir}\\${exe}`] : [])
        )
      ).find(has);
    return browser
      ? start(browser, windowArgs(page))
      : start("rundll32", ["url.dll,FileProtocolHandler", page]);
  }
  if (platform === "darwin") {
    const app =
      own ??
      MAC_CHROMIUMS.find((a) =>
        ["", homedir()].some((dir) => has(`${dir}/Applications/${a}.app`))
      );
    if (!app) {
      return start("open", [page]);
    }
    // A program by its path is run as it is; an app, by its name or its folder, is opened
    return app.includes("/") && !/\.app\/?$/.test(app)
      ? start(app, windowArgs(page))
      : start("open", ["-na", app, "--args", ...windowArgs(page)]);
  }
  const browser = chromium();
  if (browser) {
    return start(browser, windowArgs(page));
  }
  return start("xdg-open", [snapBrowser() ? bare : page]);
}

/**
 * Starts a program as `run` does, and says whether it did its work: not one that can't start, nor one that ends with an error. One
 * still at it after two seconds did, as xdg-open may stay as long as the browser it started.
 */
const ran = (cmd: string, args: string[]) =>
  new Promise<boolean>((done) => {
    spawn(...apart(cmd, args), { detached: true, stdio: "ignore" })
      .on("error", () => done(false))
      .on("exit", (code) => done(code === 0))
      .unref();
    setTimeout(done, 2000, true).unref();
  });

/**
 * Opens a web page in the OS's default browser, and says whether it did; on Windows as showApp does there, never by a shell, which
 * reads an address's & and %.
 */
export const openPage = (
  url: string,
  start: (cmd: string, args: string[]) => Promise<boolean> = ran,
  platform: string = process.platform
) =>
  platform === "win32"
    ? start("rundll32", ["url.dll,FileProtocolHandler", url])
    : start(platform === "darwin" ? "open" : "xdg-open", [url]);

/**
 * Opens a file in the OS's default app for its type: xdg-open on Linux, open on a Mac, Explorer on Windows, which opens it as a
 * double-click does with no shell to read its name, as `start` would. The path is an absolute one the server checked.
 */
export function openFile(
  path: string,
  start: (cmd: string, args: string[]) => unknown = run
) {
  return process.platform === "win32"
    ? start("explorer.exe", [path])
    : start(process.platform === "darwin" ? "open" : "xdg-open", [path]);
}
