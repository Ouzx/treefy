import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";

import { scratch } from "@treefy/core/test/fixture";
import { expect, test } from "vitest";

const script = `${import.meta.dirname}/../../scripts/release/package-linux.sh`;

/** Some files under a folder, as the desktop crate's packaging folder and its build would leave them. */
const inputs = (withIcon: boolean) => {
  const dir = scratch();
  mkdirSync(`${dir}/packaging/linux`, { recursive: true });
  writeFileSync(`${dir}/packaging/linux/treefy.desktop`, "[Desktop Entry]\n");
  if (withIcon) {
    writeFileSync(`${dir}/packaging/icon.png`, "png");
  }
  writeFileSync(`${dir}/desktop`, "app");
  writeFileSync(`${dir}/cli`, "cli");
  return dir;
};

/** The package for x64 made in `dir`, with out as a relative path, as the workflow gives it: its files' names and modes. */
const pack = (dir: string) => {
  const run = execFileSync("sh", [script, "x64", "desktop", "cli", "assets"], {
    cwd: dir,
    env: { ...process.env, TREEFY_PACKAGING: `${dir}/packaging` },
    encoding: "utf-8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  expect(run.trim()).toBe("assets/treefy-desktop-linux-x64.tar.gz");
  return execFileSync(
    "tar",
    ["-tvzf", `${dir}/assets/treefy-desktop-linux-x64.tar.gz`],
    { encoding: "utf-8" }
  )
    .trim()
    .split("\n")
    .map((l) => l.split(/\s+/))
    .map((c) => [c[0]!.slice(0, 4), c.at(-1)!])
    .sort((a, b) => a[1]!.localeCompare(b[1]!));
};

test("the Linux package holds the app and the CLI beside it, the .desktop file and the icon, in a folder named for it", () => {
  expect(pack(inputs(true))).toEqual([
    ["drwx", "treefy-desktop-linux-x64/"],
    ["-rwx", "treefy-desktop-linux-x64/treefy-cli"],
    ["-rwx", "treefy-desktop-linux-x64/treefy-desktop"],
    ["-rw-", "treefy-desktop-linux-x64/treefy.desktop"],
    ["-rw-", "treefy-desktop-linux-x64/treefy.png"],
  ]);
});

test("with no icon in the packaging folder it packages without one", () => {
  expect(pack(inputs(false)).map((f) => f[1])).not.toContain(
    "treefy-desktop-linux-x64/treefy.png"
  );
});
