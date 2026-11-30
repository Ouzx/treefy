import { afterEach, describe, expect, test, vi } from "vitest";

import { openFile, showApp } from "./open";

const PAGE = "file:///home/u/.config/treefy/keys/8733.html?project=x#review";
const BARE = "http://127.0.0.1:8733/";

describe.runIf(process.platform === "linux")(
  "showApp tells the page it's in the app window only when it opens one",
  () => {
    afterEach(() => vi.unstubAllEnvs());

    test("a Chromium-family browser's --app window gets ?app on the address, the route kept, in the Default profile", () => {
      vi.stubEnv("TREEFY_BROWSER", "/usr/bin/chromium");
      const ran: [string, string[]][] = [];
      showApp(PAGE, BARE, (cmd, args) => ran.push([cmd, args]));
      expect(ran).toEqual([
        [
          "/usr/bin/chromium",
          [
            // The window's Wayland app id ends in its profile: the one install.sh names in the menu entry's StartupWMClass
            "--profile-directory=Default",
            "--app=file:///home/u/.config/treefy/keys/8733.html?project=x&app=1#review",
          ],
        ],
      ]);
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
