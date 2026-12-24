import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";

import * as fx from "@treefy/core/test/fixture";
import { expect, test } from "vitest";

const scripts = join(import.meta.dirname, "..", "..", "scripts");

/**
 * Stand-ins for commands, first on a PATH that has no claude unless one is a stand-in: each records its words, its folder and
 * whether git's GIT_DIR reached it, then exits 0, or 1 for the words FAILS names. What they were asked, a line each.
 */
const fakes = (...names: string[]) => {
  const bin = fx.scratch();
  for (const name of names) {
    writeFileSync(
      join(bin, name),
      `#!/bin/sh\necho "${name} $* in $(pwd) GIT_DIR=\${GIT_DIR-}" >> "${bin}/asked"\ncase "$*" in *"\${FAILS:-nothing}"*) exit 1 ;; esac\n`,
      { mode: 0o755 }
    );
  }
  const rest = (process.env.PATH ?? "")
    .split(delimiter)
    .filter((d) => d && !existsSync(join(d, "claude")));
  return {
    PATH: [bin, ...rest].join(delimiter),
    asked: (what: string) =>
      existsSync(join(bin, "asked"))
        ? readFileSync(join(bin, "asked"), "utf-8")
            .split("\n")
            .filter((l) => l.startsWith(`${what} `))
        : [],
  };
};

const run = (
  shell: string,
  script: string,
  cwd: string,
  env: Record<string, string>,
  ...args: string[]
) =>
  spawnSync(shell, [join(scripts, script), ...args], {
    cwd,
    encoding: "utf-8",
    env: { ...process.env, ...env },
  });

test("the app's checks: none with no baselines; else its look, then its speed, each asked of Turbo though the one before failed, git's hook variables left out", () => {
  const dir = fx.repo({ "apps/local/package.json": "{}\n" });
  const env = { GIT_DIR: join(dir, ".git") };
  const none = fakes("node", "pnpm");
  expect(
    run("sh", "app-checks.sh", dir, { ...env, PATH: none.PATH })
  ).toMatchObject({
    status: 0,
    stdout: expect.stringContaining("app checks: skipped, no baselines yet"),
  });
  expect(none.asked("pnpm")).toEqual([]);
  fx.write(dir, { "apps/local/e2e/.shots/a.png": "png" });
  for (const [FAILS, status] of [
    ["nothing", 0],
    ["test:visual", 1],
    ["test:speed", 1],
  ] as const) {
    const app = fakes("node", "pnpm");
    expect(
      run("sh", "app-checks.sh", dir, { ...env, FAILS, PATH: app.PATH }).status
    ).toBe(status);
    expect(app.asked("pnpm")).toEqual(
      ["test:visual", "test:speed"].map(
        (t) =>
          `pnpm exec turbo run ${t} --output-logs=errors-only in ${dir} GIT_DIR=`
      )
    );
  }
});

test("the mod's checks: none where there's no claude; else its tests, then a typecheck where Claude Code's declarations are here", () => {
  const dir = fx.scratch();
  const none = fakes("pnpm");
  expect(run("sh", "mod-checks.sh", dir, { PATH: none.PATH })).toMatchObject({
    status: 0,
    stdout: "mod checks: skipped, no claude command here\n",
  });
  expect(none.asked("pnpm")).toEqual([]);
  const env = { TMPDIR: fx.scratch() };
  const bare = fakes("claude", "pnpm");
  expect(
    run("sh", "mod-checks.sh", dir, { ...env, PATH: bare.PATH })
  ).toMatchObject({
    status: 0,
    stdout: expect.stringContaining("mod checks: typecheck skipped"),
  });
  expect(bare.asked("pnpm")).toEqual([`pnpm test:mod in ${dir} GIT_DIR=`]);
  fx.write(dir, {
    ".claude-plugin/types/claude-code/index.d.ts":
      "// Written by Claude Code\n",
  });
  const typed = fakes("claude", "pnpm");
  expect(
    run("sh", "mod-checks.sh", dir, { ...env, PATH: typed.PATH }).status
  ).toBe(0);
  expect(typed.asked("pnpm")).toEqual([
    `pnpm test:mod in ${dir} GIT_DIR=`,
    expect.stringMatching(/^pnpm exec tsc -p \S+ in /),
  ]);
});

test("publishing the previews refuses a clone whose folder isn't a sample's name, as /try/<name> takes it, before it builds anything", () => {
  const clone = join(fx.scratch(), "Tea_Timer");
  mkdirSync(clone);
  fx.repo({ "a.txt": "a\n" }, clone);
  const tools = fakes("pnpm", "bun");
  const done = run(
    "bash",
    "preview/publish.sh",
    clone,
    { PATH: tools.PATH },
    "--no-upload",
    fx.scratch(),
    clone
  );
  expect([done.status, done.stderr]).toEqual([
    1,
    expect.stringContaining("Tea_Timer isn't a sample's name"),
  ]);
  expect(tools.asked("pnpm")).toEqual([]);
});
