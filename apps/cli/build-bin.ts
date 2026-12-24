import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import { build, fresh, source } from "@treefy/local/build";

import pkg from "./package.json";

/** Each binary a release ships: its name's end, and Bun's target for it; `host` is the machine's own, for a test. */
const TARGETS: Record<string, string | undefined> = {
  "linux-x64": "bun-linux-x64",
  "linux-arm64": "bun-linux-arm64",
  "macos-x64": "bun-darwin-x64",
  "macos-arm64": "bun-darwin-arm64",
  "windows-x64": "bun-windows-x64",
  host: undefined,
};

/**
 * bun apps/cli/build-bin.ts [--out <dir>] [<target>...]: the CLI as one binary for each target (all five of a release, by default), as
 * <dir>/treefy-cli-<target>, with the built web app inside it: the app is built first if it isn't, then its files are embedded through
 * a generated entry that hands them to the server before the CLI loads (apps/local/modules/app/assets.ts). Nothing is read from the repo at run time.
 */
export async function compile(out: string, targets: string[]) {
  const unknown = targets.filter((t) => !Object.hasOwn(TARGETS, t));
  if (unknown.length) {
    throw new Error(
      `no target ${unknown.join(", ")}: ${Object.keys(TARGETS).join(", ")}`
    );
  }
  const app = join(import.meta.dirname, "..", "local", "dist");
  if (!fresh(app)) {
    await build(app);
  }
  // The page a snapshot inlines (page/) and the stamp stay out: the binary serves the app and never snapshots
  const files = readdirSync(app, { recursive: true, encoding: "utf-8" })
    .map((f) => f.replaceAll("\\", "/"))
    .filter(
      (f) =>
        f !== "source" &&
        !f.startsWith("page/") &&
        statSync(join(app, f)).isFile()
    )
    .sort();
  const dir = join(out, "entry");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const entry = join(dir, "entry.ts");
  const to = (path: string) => JSON.stringify(path.replaceAll("\\", "/"));
  const lines = files.map(
    (f, i) => `import f${i} from ${to(join(app, f))} with { type: "file" };`
  );
  writeFileSync(
    entry,
    `import { embedded } from ${to(join(import.meta.dirname, "..", "local", "modules", "app", "assets"))};
${lines.join("\n")}
embedded.files = {
${files.map((f, i) => `  ${JSON.stringify(f)}: f${i},`).join("\n")}
};
embedded.build = ${JSON.stringify(`${pkg.version}-${source()}`)};
await import(${to(join(import.meta.dirname, "treefy"))});
`
  );
  for (const name of targets) {
    const target = TARGETS[name];
    const file = join(
      out,
      name === "host"
        ? "treefy-cli"
        : `treefy-cli-${name}${name.startsWith("windows") ? ".exe" : ""}`
    );
    // Vite is only the dev server's and the build's, which a binary never runs. And a binary Bun makes reads the .env and bunfig.toml
    // of the folder it's started in unless told not to: those are the reviewed repo's, and none of its code or settings may run here
    execFileSync(
      "bun",
      [
        "build",
        "--compile",
        // Its code compiled ahead, so a start reads it instead of parsing it all: an agent's every edit and stop starts one
        "--bytecode",
        "--format=esm",
        "--no-compile-autoload-dotenv",
        "--no-compile-autoload-bunfig",
        "--external",
        "vite",
        ...(target ? [`--target=${target}`] : []),
        entry,
        "--outfile",
        file,
      ],
      { stdio: ["ignore", "inherit", "inherit"] }
    );
    console.log(file);
  }
  rmSync(dir, { recursive: true, force: true });
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const at = args.indexOf("--out");
  const out =
    at === -1
      ? join(import.meta.dirname, "dist")
      : (args.splice(at, 2)[1] ?? "");
  await compile(
    out,
    args.length ? args : Object.keys(TARGETS).filter((t) => t !== "host")
  );
}
