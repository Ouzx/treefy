import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";

import { scratch } from "@treefy/core/test/fixture";
import { expect, test } from "vitest";

const script = `${import.meta.dirname}/../../scripts/release/package-linux.sh`;
const packaging = `${import.meta.dirname}/../desktop/packaging`;

/** Some files under a folder, as the desktop crate's packaging folder and its build would leave them. */
const inputs = (withIcon: boolean) => {
  const dir = scratch();
  mkdirSync(`${dir}/packaging/linux`, { recursive: true });
  copyFileSync(
    `${packaging}/linux/treefy.desktop`,
    `${dir}/packaging/linux/treefy.desktop`
  );
  copyFileSync(
    `${packaging}/linux/install.sh`,
    `${dir}/packaging/linux/install.sh`
  );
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
    ["-rwx", "treefy-desktop-linux-x64/install.sh"],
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

test("install.sh, run from the unpacked folder, installs the app for you alone and hands it treefy:// links: no root, nothing of this machine's touched", () => {
  const dir = inputs(true);
  pack(dir);
  execFileSync("tar", ["-xzf", "assets/treefy-desktop-linux-x64.tar.gz"], {
    cwd: dir,
  });
  // A scratch home, and an xdg-mime and update-desktop-database that only write down what they were asked
  const home = scratch();
  const bin = scratch();
  for (const tool of ["xdg-mime", "update-desktop-database"]) {
    writeFileSync(
      `${bin}/${tool}`,
      `#!/bin/sh\necho "${tool} $*" >> ${bin}/asked\n`,
      { mode: 0o755 }
    );
  }
  const env: Record<string, string> = {
    PATH: `${bin}:${process.env.PATH}`,
    HOME: home,
  };
  const said = execFileSync(
    "sh",
    [`${dir}/treefy-desktop-linux-x64/install.sh`],
    {
      cwd: scratch(),
      env,
      encoding: "utf-8",
    }
  );
  expect(said).toContain(`${home}/.local/bin`);
  for (const f of ["treefy-desktop", "treefy-cli"]) {
    expect(statSync(`${home}/.local/bin/${f}`).mode & 0o111).toBeTruthy();
  }
  const entry = readFileSync(
    `${home}/.local/share/applications/treefy.desktop`,
    "utf-8"
  );
  expect(entry).toContain(`Exec="${home}/.local/bin/treefy-desktop" %u`);
  expect(entry).toContain("MimeType=x-scheme-handler/treefy;");
  expect(
    existsSync(`${home}/.local/share/icons/hicolor/512x512/apps/treefy.png`)
  ).toBe(true);
  expect(readFileSync(`${bin}/asked`, "utf-8").trim().split("\n")).toEqual([
    `update-desktop-database ${home}/.local/share/applications`,
    "xdg-mime default treefy.desktop x-scheme-handler/treefy",
  ]);
});

test("the Windows package holds the two programs and register.cmd, which points treefy:// links at the app beside it, for you alone", () => {
  const dir = scratch();
  writeFileSync(`${dir}/desktop.exe`, "app");
  writeFileSync(`${dir}/cli.exe`, "cli");
  // A 7z that lists the folder it was asked to zip, as the Windows runner's would zip it
  const bin = scratch();
  writeFileSync(`${bin}/7z`, '#!/bin/sh\nls "$4" > "$3"\n', { mode: 0o755 });
  const run = execFileSync(
    "sh",
    [
      `${import.meta.dirname}/../../scripts/release/package-windows.sh`,
      "x64",
      "desktop.exe",
      "cli.exe",
      "assets",
    ],
    {
      cwd: dir,
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        TREEFY_PACKAGING: packaging,
      },
      encoding: "utf-8",
    }
  );
  expect(run.trim()).toBe("assets/treefy-desktop-windows-x64.zip");
  expect(
    readFileSync(`${dir}/assets/treefy-desktop-windows-x64.zip`, "utf-8")
      .trim()
      .split("\n")
  ).toEqual(["register.cmd", "treefy-cli.exe", "treefy-desktop.exe"]);
  const cmd = readFileSync(`${packaging}/windows/register.cmd`, "utf-8");
  expect(cmd).toContain(
    'reg add "HKCU\\Software\\Classes\\treefy" /v "URL Protocol"'
  );
  expect(cmd).toContain(
    'reg add "HKCU\\Software\\Classes\\treefy\\shell\\open\\command" /ve /d "\\"%app%\\" \\"%%1\\"" /f'
  );
  expect(cmd).not.toContain("HKLM");
});
