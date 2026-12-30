import { writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { scratch } from "@treefy/core/test/fixture";
import { afterEach, describe, expect, test, vi } from "vitest";

import { openFile, openPage, showApp, windowArgs } from "./open";

const PAGE = "file:///home/u/.config/treefy/keys/8733.html?project=x#review";
const BARE = "http://127.0.0.1:8733/";

describe.runIf(process.platform === "linux")(
  "showApp tells the page it's in the app window only when it opens one",
  () => {
    afterEach(() => vi.unstubAllEnvs());

    test("a Chromium-family browser's --app window gets ?app on the address, the route kept, in treefy's own profile", () => {
      vi.stubEnv("TREEFY_BROWSER", "/usr/bin/chromium");
      vi.stubEnv("XDG_CONFIG_HOME", "/home/u/.config");
      const ran: [string, string[]][] = [];
      showApp(PAGE, BARE, (cmd, args) => ran.push([cmd, args]));
      expect(ran).toEqual([["/usr/bin/chromium", windowArgs(PAGE)]]);
    });

    test("the default browser's tab doesn't", () => {
      vi.stubEnv("TREEFY_BROWSER", "");
      const ran: [string, string[]][] = [];
      showApp(PAGE, BARE, (cmd, args) => ran.push([cmd, args]));
      expect(ran).toHaveLength(1);
      expect(ran[0]![0]).toBe("xdg-open");
      expect(ran[0]![1][0]).not.toContain("app=");
    });
  }
);

describe("showApp on the systems this one isn't", () => {
  afterEach(() => vi.unstubAllEnvs());
  const opens = (platform: string, there: string[] = [], page = PAGE) => {
    const ran: [string, string[]][] = [];
    showApp(page, BARE, (cmd, args) => ran.push([cmd, args]), {
      platform,
      has: (p) => there.includes(p),
    });
    return ran[0]!;
  };

  test("Windows starts the browser itself, so a branch's name with % signs around stays as it is; Edge, else Chrome or Brave, one of your own too", () => {
    vi.stubEnv("TREEFY_BROWSER", undefined);
    vi.stubEnv("ProgramFiles", String.raw`C:\Program Files`);
    vi.stubEnv("LOCALAPPDATA", String.raw`C:\Users\u\AppData\Local`);
    const page = "file:///C:/k.html#review?entry=branch%3Awt%2Ffix";
    const chrome = String.raw`C:\Users\u\AppData\Local\Google\Chrome\Application\chrome.exe`;
    const edge = String.raw`C:\Program Files\Microsoft\Edge\Application\msedge.exe`;
    expect(opens("win32", [chrome], page)).toEqual([chrome, windowArgs(page)]);
    expect(windowArgs(page).at(-1)).toMatch(/branch%3Awt%2Ffix$/);
    expect(opens("win32", [chrome, edge])[0]).toBe(edge);
    expect(opens("win32")).toEqual([
      "rundll32",
      ["url.dll,FileProtocolHandler", PAGE],
    ]);
    vi.stubEnv("TREEFY_BROWSER", String.raw`D:\vivaldi.exe`);
    expect(opens("win32", [edge])[0]).toBe(String.raw`D:\vivaldi.exe`);
  });

  test("a Mac opens the app you name, or the first it has, your own Applications folder too; none, the default browser", () => {
    vi.stubEnv("TREEFY_BROWSER", undefined);
    const brave = `${homedir()}/Applications/Brave Browser.app`;
    expect(opens("darwin", [brave])[1].slice(0, 3)).toEqual([
      "-na",
      "Brave Browser",
      "--args",
    ]);
    expect(opens("darwin")).toEqual(["open", [PAGE]]);
    vi.stubEnv("TREEFY_BROWSER", "Arc");
    expect(opens("darwin", [brave])[1][1]).toBe("Arc");
    vi.stubEnv("TREEFY_BROWSER", "/opt/chromium/chrome");
    expect(opens("darwin")[0]).toBe("/opt/chromium/chrome");
    vi.stubEnv("TREEFY_BROWSER", "");
    expect(opens("darwin", [brave])).toEqual(["open", [PAGE]]);
  });
});

describe.runIf(process.platform === "linux")(
  "openFile: a file in the OS's default app",
  () => {
    test("xdg-open on Linux, the path one argument as it is, no shell between", () => {
      const ran: [string, string[]][] = [];
      openFile("/home/u/repo/a b;$(x).pdf", (cmd, args) =>
        ran.push([cmd, args])
      );
      expect(ran).toEqual([["xdg-open", ["/home/u/repo/a b;$(x).pdf"]]]);
    });
  }
);

describe("windowArgs: the app window, in treefy's own browser profile", () => {
  afterEach(() => vi.unstubAllEnvs());

  test("a profile of treefy's own beside its keys, so the window isn't your everyday browser's: no extensions, no first-run, and either closes alone", () => {
    vi.stubEnv("XDG_CONFIG_HOME", "/home/u/.config");
    expect(windowArgs(PAGE)).toEqual([
      "--user-data-dir=/home/u/.config/treefy/chrome",
      // The window's Wayland app id ends in its profile's folder: the one install.sh names in the menu entry's StartupWMClass
      "--profile-directory=Default",
      "--no-first-run",
      "--no-default-browser-check",
      "--app=file:///home/u/.config/treefy/keys/8733.html?project=x&app=1#review",
    ]);
  });

  test("without XDG_CONFIG_HOME, in ~/.config, as treefy's keys are", () => {
    vi.stubEnv("XDG_CONFIG_HOME", "");
    expect(windowArgs(PAGE)[0]).toMatch(
      /^--user-data-dir=.*\/\.config\/treefy\/chrome$/
    );
  });
});

test("a web page opens in the system's default browser, whichever the app's window is in, on each system without a shell", () => {
  vi.stubEnv("TREEFY_BROWSER", "/usr/bin/chromium");
  const url = "https://git.tea.example/a/pull/1?x=1&y=%20z";
  const ran = ["linux", "darwin", "win32"].map((platform) => {
    const at: [string, string[]][] = [];
    void openPage(url, async (cmd, args) => at.push([cmd, args]) > 0, platform);
    return at[0];
  });
  expect(ran).toEqual([
    ["xdg-open", [url]],
    ["open", [url]],
    ["rundll32", ["url.dll,FileProtocolHandler", url]],
  ]);
});

test.skipIf(process.platform !== "linux")(
  "a page that didn't open is told: no xdg-open, or one that failed; one that stays with its browser did",
  async () => {
    const dir = scratch();
    vi.stubEnv("PATH", dir);
    const page = () => openPage("https://git.tea.example/a");
    expect(await page()).toBe(false);
    const does = (sh: string) =>
      writeFileSync(join(dir, "xdg-open"), `#!/bin/sh\n${sh}\n`, {
        mode: 0o755,
      });
    does("exit 3");
    expect(await page()).toBe(false);
    does("exit 0");
    expect(await page()).toBe(true);
    does("exec /bin/sleep 4");
    expect(await page()).toBe(true);
  }
);
