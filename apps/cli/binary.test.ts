import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

import { repo, scratch } from "@treefy/core/test/fixture";
import { expect, test } from "vitest";

import { compile } from "./build-bin";

test("the compiled binary runs on its own: the CLI's verbs, and the app from inside it", async () => {
  const out = scratch();
  await compile(out, ["host"]);
  const bin = `${out}/treefy-cli`;
  // Nothing of the repo to read, nor Vite or pnpm to run: the binary starts in another folder, with no Bun on its path. Git's own
  // folder, not the one a git hook puts first on the path, where git's scripts find no sed
  const dir = repo({
    "a.ts": "export const a = 1\n",
    "bunfig.toml": 'preload = ["./first.ts"]\n',
    "first.ts": 'require("node:fs").writeFileSync("ran", "")\n',
    ".env": "GIT_DIR=nowhere\n",
  });
  const core = execFileSync("git", ["--exec-path"], {
    encoding: "utf-8",
  }).trim();
  const env = {
    PATH: execFileSync("sh", ["-c", "command -v git"], {
      encoding: "utf-8",
      env: {
        ...process.env,
        PATH: process.env
          .PATH!.split(":")
          .filter((p) => p !== core)
          .join(":"),
      },
    })
      .trim()
      .replace(/\/git$/, ""),
    XDG_CONFIG_HOME: scratch(),
    HOME: scratch(),
  };
  const run = (args: string[], more = {}) =>
    spawnSync(bin, args, {
      cwd: dir,
      env: { ...env, ...more },
      encoding: "utf-8",
    });
  const { version } = JSON.parse(
    readFileSync(`${import.meta.dirname}/package.json`, "utf-8")
  );
  expect(run(["--version"]).stdout).toBe(`${version}\n`);
  // The repo's own Bun settings and .env are the repo's: neither is read; your environment still reaches the git it runs
  expect(run(["docs"])).toMatchObject({ status: 0, stderr: "" });
  expect(existsSync(`${dir}/ran`)).toBe(false);
  expect(run(["docs"], { GIT_DIR: "nowhere" }).stderr).toContain("nowhere");

  const web = spawn(bin, ["app", "--no-open", "--port", "0"], {
    cwd: dir,
    env,
  });
  try {
    const url = await new Promise<string>((done, failed) => {
      let text = "";
      web.stdout.on("data", (d) => {
        text += d;
        if (text.includes("\n")) {
          done(text.trim());
        }
      });
      web.once("exit", () => failed(new Error("the server ended")));
    });
    const page = await fetch(url);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("<title>treefy</title>");
    // The address it prints carries the run's key, which the API asks for
    const [base, key] = url.split("?key=");
    expect((await fetch(`${base}worker.js`)).status).toBe(200);
    expect((await fetch(`${base}api/projects`)).status).toBe(401);
    expect(
      await (
        await fetch(`${base}api/projects`, {
          headers: { authorization: `Bearer ${key}` },
        })
      ).json()
    ).toHaveLength(1);
  } finally {
    web.kill();
  }
}, 120_000);
