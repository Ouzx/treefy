import { execFile, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

import { scratch } from "@treefy/core/test/fixture";
import { afterEach, expect, test, vi } from "vitest";

const script = `${import.meta.dirname}/../../scripts/install.sh`;
const sum = (text: string) => createHash("sha256").update(text).digest("hex");

let server: Server | undefined;
afterEach(() => server?.close());

/** A server of the files a release holds, by name. */
const release = async (files: Record<string, string>) => {
  server?.close();
  server = createServer((req, res) => {
    const body = files[req.url?.slice(1) ?? ""];
    res.writeHead(body === undefined ? 404 : 200).end(body);
  });
  await new Promise<void>((done) => server!.listen(0, "127.0.0.1", done));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};

/**
 * Runs the script as a machine of this OS and CPU would: a uname that says so comes first on the path, and with `curl` a stand-in
 * that records what it was asked and fails, so no test reaches GitHub. HOME and the install folder are fresh; what it wrote is `dir`.
 */
const install = async (
  machine: [os: string, cpu: string],
  env: (where: {
    bin: string;
    dir: string;
  }) => Record<string, string> = () => ({}),
  curl = false
) => {
  const bin = scratch();
  const put = (name: string, text: string) => {
    writeFileSync(`${bin}/${name}`, `#!/bin/sh\n${text}\n`);
    chmodSync(`${bin}/${name}`, 0o755);
  };
  put("uname", `[ "$1" = -s ] && echo '${machine[0]}' || echo '${machine[1]}'`);
  if (curl) {
    put("curl", `echo "$@" >> "${bin}/asked"; exit 22`);
  }
  const dir = scratch();
  // Not spawnSync: the release server answers from this same process
  const run = await new Promise<{ code: number; stderr: string }>((done) => {
    execFile(
      "sh",
      [script],
      {
        env: {
          PATH: `${bin}:/usr/bin:/bin`,
          HOME: dir,
          TREEFY_INSTALL: `${dir}/bin`,
          ...env({ bin, dir }),
        },
      },
      (e, _, stderr) =>
        done({ code: e ? ((e.code as number | undefined) ?? 1) : 0, stderr })
    );
  });
  return {
    dir,
    status: run.code,
    stderr: run.stderr,
    asked: existsSync(`${bin}/asked`)
      ? readFileSync(`${bin}/asked`, "utf-8")
      : "",
  };
};

test("it installs the binary for this machine once its checksum matches SHA256SUMS", async () => {
  const binary = "#!/bin/sh\necho treefy fake\n";
  const url = await release({
    "treefy-cli-linux-x64": binary,
    SHA256SUMS: `${sum("other")}  treefy-cli-macos-arm64\n${sum(binary)}  treefy-cli-linux-x64\n`,
  });
  const run = await install(["Linux", "x86_64"], () => ({
    TREEFY_BASE_URL: url,
  }));
  expect(run.status).toBe(0);
  expect(run.stderr).toContain(`installed ${run.dir}/bin/treefy`);
  // A folder that isn't on the path, so it says how to add it
  expect(run.stderr).toContain(`export PATH="${run.dir}/bin:$PATH"`);
  expect(readFileSync(`${run.dir}/bin/treefy`, "utf-8")).toBe(binary);
  expect(statSync(`${run.dir}/bin/treefy`).mode & 0o111).not.toBe(0);
  expect(spawnSync(`${run.dir}/bin/treefy`, { encoding: "utf-8" }).stdout).toBe(
    "treefy fake\n"
  );
});

test("on a Mac with Apple silicon it takes the macos-arm64 file, a checksum line may mark the file binary, and a folder already on the path needs no hint", async () => {
  const url = await release({
    "treefy-cli-macos-arm64": "mac",
    SHA256SUMS: `${sum("mac")} *treefy-cli-macos-arm64\n`,
  });
  const run = await install(["Darwin", "arm64"], ({ bin }) => ({
    TREEFY_BASE_URL: `${url}/`,
    TREEFY_INSTALL: bin,
  }));
  expect(run.status).toBe(0);
  expect(run.stderr).not.toContain("PATH");
});

test("a checksum that doesn't match refuses: nothing is installed, an older treefy stays", async () => {
  const url = await release({
    "treefy-cli-linux-x64": "tampered",
    SHA256SUMS: `${sum("what it should be")}  treefy-cli-linux-x64\n`,
  });
  const run = await install(["Linux", "x86_64"], ({ dir }) => {
    mkdirSync(`${dir}/bin`);
    writeFileSync(`${dir}/bin/treefy`, "older");
    return { TREEFY_BASE_URL: url };
  });
  expect(run.status).toBe(1);
  expect(run.stderr).toContain("checksum mismatch");
  expect(readFileSync(`${run.dir}/bin/treefy`, "utf-8")).toBe("older");
  expect(readdirSync(`${run.dir}/bin`)).toEqual(["treefy"]);
});

test("a file with no line in SHA256SUMS, or one the release lacks, is refused", async () => {
  const unlisted = await release({
    "treefy-cli-linux-arm64": "x",
    SHA256SUMS: `${sum("x")}  treefy-cli-linux-x64\n`,
  });
  const a = await install(["Linux", "aarch64"], () => ({
    TREEFY_BASE_URL: unlisted,
  }));
  expect([a.status, a.stderr]).toEqual([
    1,
    expect.stringContaining("no checksum for treefy-cli-linux-arm64"),
  ]);
  const missing = await release({});
  const b = await install(["Linux", "aarch64"], () => ({
    TREEFY_BASE_URL: missing,
  }));
  expect([b.status, b.stderr]).toEqual([
    1,
    expect.stringContaining("could not download"),
  ]);
  expect(existsSync(`${b.dir}/bin/treefy`)).toBe(false);
});

test.each([
  ["Linux", "riscv64", "no treefy binary for the riscv64 CPU"],
  ["FreeBSD", "amd64", "no treefy binary for FreeBSD"],
  ["MINGW64_NT-10.0", "x86_64", "download treefy-cli-windows-x64.exe"],
])("%s on %s: a clear error, and no download", async (os, cpu, error) => {
  const run = await install([os, cpu], () => ({}), true);
  expect(run.status).toBe(1);
  expect(run.stderr).toContain(error);
  expect(run.asked).toBe("");
});

test("on Windows the new treefy is whole beside the old before the old moves, and the old comes back when it can't take its place", () => {
  // No PowerShell here to run it: its steps, in their order
  const ps = readFileSync(script.replace(/sh$/, "ps1"), "utf-8");
  const steps = [
    "Copy-Item (Join-Path $tmp $name) $new",
    "Move-Item $exe $old",
    "try { Move-Item $new $exe }",
    "Move-Item $old $exe",
    "-Filter 'treefy.exe.*.old' | Remove-Item",
  ].map((s) => ps.indexOf(s));
  expect(steps).not.toContain(-1);
  expect(steps).toEqual(steps.toSorted((a, b) => a - b));
});

test("with no override it downloads from the latest release; TREEFY_VERSION pins one", async () => {
  const asked = async (version?: string) =>
    (
      await install(
        ["Linux", "x86_64"],
        (): Record<string, string> =>
          version ? { TREEFY_VERSION: version } : {},
        true
      )
    ).asked;
  expect(await asked()).toContain(
    "https://github.com/Ouzx/treefy/releases/latest/download/treefy-cli-linux-x64"
  );
  expect(await asked("0.1.0")).toContain(
    "https://github.com/Ouzx/treefy/releases/download/v0.1.0/treefy-cli-linux-x64"
  );
  expect(await asked("v0.1.0")).toContain(
    "/releases/download/v0.1.0/treefy-cli-linux-x64"
  );
});

const icon = "an icon";

test("on Linux it installs the app beside the command: a menu entry that runs treefy app, with its icon, and no desktop shortcut", async () => {
  const binary = "#!/bin/sh\necho treefy fake\n";
  const url = await release({
    "treefy-cli-linux-x64": binary,
    "treefy.png": icon,
    SHA256SUMS: `${sum(binary)}  treefy-cli-linux-x64\n${sum(icon)}  treefy.png\n`,
  });
  const run = await install(["Linux", "x86_64"], ({ dir }) => {
    mkdirSync(`${dir}/Desktop`);
    return { TREEFY_BASE_URL: url };
  });
  expect(run.status).toBe(0);
  const entry = readFileSync(
    `${run.dir}/.local/share/applications/treefy.desktop`,
    "utf-8"
  );
  expect(entry).toContain(`Exec="${run.dir}/bin/treefy" app\n`);
  expect(entry).toContain("Icon=treefy\n");
  // Chromium names an --app window's Wayland app id after its page, the opener treefy app opens, and its profile's folder, Default:
  // Plasma's task manager finds the entry, and its icon, by that id
  expect(entry).toContain(
    `StartupWMClass=chrome-_${`${run.dir}/.config/treefy/keys/8733.html`.replaceAll("/", "_")}-Default\n`
  );
  expect(
    readFileSync(
      `${run.dir}/.local/share/icons/hicolor/512x512/apps/treefy.png`,
      "utf-8"
    )
  ).toBe(icon);
  // A Desktop folder there, and still no shortcut in it: the menu is where Linux opens apps
  expect(readdirSync(`${run.dir}/Desktop`)).toEqual([]);
  expect(run.stderr).toContain("installed the app in your app menu\n");
});

test("the entry's window class follows $XDG_CONFIG_HOME, where treefy app keeps its opener page", async () => {
  const url = await release({
    "treefy-cli-linux-x64": "x",
    SHA256SUMS: `${sum("x")}  treefy-cli-linux-x64\n`,
  });
  const run = await install(["Linux", "x86_64"], ({ dir }) => ({
    TREEFY_BASE_URL: url,
    XDG_CONFIG_HOME: `${dir}/conf`,
  }));
  expect(
    readFileSync(`${run.dir}/.local/share/applications/treefy.desktop`, "utf-8")
  ).toContain(
    `StartupWMClass=chrome-_${`${run.dir}/conf/treefy/keys/8733.html`.replaceAll("/", "_")}-Default\n`
  );
});

test("a release with no icon installs the app without one", async () => {
  const url = await release({
    "treefy-cli-linux-x64": "x",
    SHA256SUMS: `${sum("x")}  treefy-cli-linux-x64\n`,
  });
  const run = await install(["Linux", "x86_64"], () => ({
    TREEFY_BASE_URL: url,
  }));
  expect(run.status).toBe(0);
  expect(
    existsSync(`${run.dir}/.local/share/applications/treefy.desktop`)
  ).toBe(true);
  expect(existsSync(`${run.dir}/.local/share/icons`)).toBe(false);
  expect(existsSync(`${run.dir}/Desktop`)).toBe(false);
  expect(run.stderr).toContain("installed the app in your app menu\n");
});

test("an icon whose checksum doesn't match installs nothing at all", async () => {
  const url = await release({
    "treefy-cli-linux-x64": "x",
    "treefy.png": "tampered",
    SHA256SUMS: `${sum("x")}  treefy-cli-linux-x64\n${sum(icon)}  treefy.png\n`,
  });
  const run = await install(["Linux", "x86_64"], () => ({
    TREEFY_BASE_URL: url,
  }));
  expect([run.status, run.stderr]).toEqual([
    1,
    expect.stringContaining("checksum mismatch for treefy.png"),
  ]);
  expect(existsSync(`${run.dir}/bin/treefy`)).toBe(false);
  expect(existsSync(`${run.dir}/.local/share/applications`)).toBe(false);
});

test("on a Mac it installs treefy.app in ~/Applications, which starts treefy app, and a link to it on the desktop", async () => {
  const url = await release({
    "treefy-cli-macos-arm64": "mac",
    "treefy.png": icon,
    SHA256SUMS: `${sum("mac")}  treefy-cli-macos-arm64\n${sum(icon)}  treefy.png\n`,
  });
  const run = await install(["Darwin", "arm64"], ({ dir }) => {
    mkdirSync(`${dir}/Desktop`);
    return { TREEFY_BASE_URL: url };
  });
  expect(run.status).toBe(0);
  const app = `${run.dir}/Applications/treefy.app/Contents`;
  expect(readFileSync(`${app}/Info.plist`, "utf-8")).toContain(
    "<key>CFBundleExecutable</key><string>treefy</string>"
  );
  expect(readFileSync(`${app}/MacOS/treefy`, "utf-8")).toContain(
    `"${run.dir}/bin/treefy" app`
  );
  expect(statSync(`${app}/MacOS/treefy`).mode & 0o111).not.toBe(0);
  // Opened from the Dock, its PATH is the system's folders alone: Homebrew's, where gh is, are on the one treefy gets
  writeFileSync(
    `${run.dir}/bin/treefy`,
    `#!/bin/sh\necho "$1 $PATH" > "${run.dir}/ran"\n`,
    { mode: 0o755 }
  );
  spawnSync(`${app}/MacOS/treefy`, { env: { PATH: "/usr/bin:/bin" } });
  await vi.waitFor(() =>
    expect(readFileSync(`${run.dir}/ran`, "utf-8")).toBe(
      `app /opt/homebrew/bin:/usr/local/bin:${run.dir}/bin:/usr/bin:/bin\n`
    )
  );
  expect(lstatSync(`${run.dir}/Desktop/treefy`).isSymbolicLink()).toBe(true);
  expect(readlinkSync(`${run.dir}/Desktop/treefy`)).toBe(
    `${run.dir}/Applications/treefy.app`
  );
  expect(run.stderr).toContain(
    "installed the app in ~/Applications and on your desktop"
  );
});
