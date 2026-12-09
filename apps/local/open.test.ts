import { afterEach, describe, expect, test, vi } from "vitest";

import { openFile, showApp, windowArgs } from "./open";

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
