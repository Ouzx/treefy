import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import * as fx from "@treefy/core/test/fixture";
import { t } from "@treefy/core/test/shape";
import { expect, test } from "vitest";

import { CLI } from "../shared/fixture";
import { web, browsers } from "../shared/web";

test.skipIf(process.platform !== "linux")(
  "treefy draw hands a tree, from a file or what comes in, to the treefy app serving the port, which shows it on a page of its own; with none, it serves the app itself",
  async () => {
    const { createServer } = await import("node:net");
    const { spawn } = await import("node:child_process");
    const dir = fx.repo({ "src/a.ts": "export const a = 1\n" });
    const config = mkdtempSync(join(tmpdir(), "treefy-config-"));
    const { bin, opened } = browsers();
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      XDG_CONFIG_HOME: config,
      XDG_DATA_HOME: config,
    };
    delete env.TREEFY_BROWSER;
    const free = () =>
      new Promise<number>((done) => {
        const s = createServer().listen(0, "127.0.0.1", () => {
          const p = (s.address() as { port: number }).port;
          s.close(() => done(p));
        });
      });
    const tree = t("```tree Why uploads retry", "Root", "└── a", "```", "");
    const draw = (port: number, args: string[] = [], input = tree) =>
      spawnSync("bun", [`${CLI}`, "draw", ...args, "--port", String(port)], {
        cwd: dir,
        encoding: "utf-8",
        env,
        input,
        timeout: 20_000,
      });
    const textOf = async (port: number, printed: string) => {
      const key = readFileSync(`${config}/treefy/keys/${port}`, "utf-8");
      const id = /#draw\?id=([\w-]+)$/.exec(printed)![1]!;
      return (
        (await (
          await fetch(`http://127.0.0.1:${port}/api/draw?id=${id}`, {
            headers: { authorization: `Bearer ${key}` },
          })
        ).json()) as { text: string }
      ).text;
    };
    // No tree in it: nothing starts
    const none = draw(await free(), [], "just words\n");
    expect([none.status, none.stderr.trim()]).toEqual([
      1,
      "treefy: no tree in it: a tree's lines start with ├── or └──, fenced or not",
    ]);
    const port = await free();
    const { printed, server } = await web(
      dir,
      ["--no-open", "--port", String(port)],
      env
    );
    try {
      // One serving the port takes it, shows it, and this one ends, printing where it is
      const handed = draw(port);
      expect(handed.status).toBe(0);
      expect(handed.stdout.trim()).toMatch(
        new RegExp(
          `^${printed.replaceAll(/[.?]/g, "\\$&")}#draw\\?id=[\\w-]{16}$`
        )
      );
      expect(await textOf(port, handed.stdout.trim())).toBe(tree);
      const page = pathToFileURL(`${config}/treefy/keys/${port}.html`).href;
      const id = handed.stdout.trim().split("#draw?id=")[1];
      expect(await opened()).toEqual([`--app=${page}?app=1#draw?id=${id}`]);
      // A file outside any repo too: its trees draw
      const away = mkdtempSync(join(tmpdir(), "treefy-reply-"));
      writeFileSync(`${away}/reply.md`, t("Words", "", tree));
      const file = draw(port, [`${away}/reply.md`], "");
      expect(await textOf(port, file.stdout.trim())).toBe(t("Words", "", tree));
      rmSync(away, { recursive: true, force: true });
    } finally {
      server.kill();
    }
    // None serving it: this one serves the app, shows the tree and stays
    const other = await free();
    const own = spawn("bun", [`${CLI}`, "draw", "--port", String(other)], {
      cwd: dir,
      env,
    });
    try {
      own.stdin.end(tree);
      const line = await new Promise<string>((done, fail) => {
        let out = "";
        own.stdout.on("data", (d: Buffer) => {
          out += d.toString();
          if (out.includes("\n")) {
            done(out.trim());
          }
        });
        own.on("exit", (code) => fail(new Error(`exited ${code}`)));
      });
      expect(await textOf(other, line)).toBe(tree);
      const page = pathToFileURL(`${config}/treefy/keys/${other}.html`).href;
      expect((await opened(3)).at(-1)).toBe(
        `--app=${page}?app=1#draw?id=${line.split("#draw?id=")[1]}`
      );
    } finally {
      own.kill();
      rmSync(config, { recursive: true, force: true });
      rmSync(bin, { recursive: true, force: true });
    }
  }
);

test.skipIf(process.platform !== "linux")(
  "treefy draw given a path, or a lone tree its fence names by a path or as review, opens the app there: a tree doc in Docs, any other file in Files, a change in Review; a name that points at nothing draws the tree",
  async () => {
    const { createServer } = await import("node:net");
    const doc = t(
      "# Uploads",
      "",
      "```tree",
      "Upload job",
      "└── send it",
      "```",
      ""
    );
    const dir = fx.repo({
      "src/a.ts": "export const a = 1\n",
      "docs/up.md": doc,
    });
    fx.branch(dir, "wt/send", { "src/a.ts": "export const a = 2\n" });
    mkdirSync(`${dir}/src/deep`, { recursive: true });
    const config = mkdtempSync(join(tmpdir(), "treefy-config-"));
    const { bin, opened } = browsers();
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      XDG_CONFIG_HOME: config,
      XDG_DATA_HOME: config,
    };
    delete env.TREEFY_BROWSER;
    const port = await new Promise<number>((done) => {
      const s = createServer().listen(0, "127.0.0.1", () => {
        const p = (s.address() as { port: number }).port;
        s.close(() => done(p));
      });
    });
    const draw = (args: string[], input = "", cwd = dir) =>
      spawnSync("bun", [`${CLI}`, "draw", ...args, "--port", String(port)], {
        cwd,
        encoding: "utf-8",
        env,
        input,
        timeout: 20_000,
      });
    const { printed, server } = await web(
      dir,
      ["--no-open", "--port", String(port)],
      env
    );
    try {
      const page = pathToFileURL(`${config}/treefy/keys/${port}.html`).href;
      const name = encodeURIComponent(dir.split("/").at(-1)!);
      // A lone tree named by a tree doc's path, from a folder below the repo's top: the doc, in Docs
      const named = draw(
        [],
        t("```tree docs/up.md", "Upload job", "└── send it", "```", ""),
        `${dir}/src/deep`
      );
      expect([named.status, named.stdout.trim()]).toEqual([
        0,
        `${printed}#docs?doc=docs%2Fup.md`,
      ]);
      // A path given: a file that is no tree doc, in Files
      const code = draw(["src/a.ts"]);
      expect(code.stdout.trim()).toBe(`${printed}#files?file=src%2Fa.ts`);
      // The same path from the repo's top, said in a folder below it
      expect(draw(["src/a.ts"], "", `${dir}/src/deep`).stdout.trim()).toBe(
        `${printed}#files?file=src%2Fa.ts`
      );
      expect(await opened(3)).toEqual([
        `--app=${page}?project=${name}&app=1#docs?doc=docs%2Fup.md`,
        `--app=${page}?project=${name}&app=1#files?file=src%2Fa.ts`,
        `--app=${page}?project=${name}&app=1#files?file=src%2Fa.ts`,
      ]);
      // A name that is no file here is a tree's title: the tree draws on a page of its own
      const plain = draw(
        [],
        t("```tree docs/gone.md", "Root", "└── a", "```", "")
      );
      expect(plain.stdout.trim()).toMatch(/#draw\?id=[\w-]{16}$/);
      // A tree named review: the change treefy review reads here, its review in the app; review and a word: that branch's, worktree's or commit's
      const review = (name: string) =>
        draw(
          [],
          t(`\`\`\`tree ${name}`, "Root", "└── a", "```", "")
        ).stdout.trim();
      expect(review("review")).toBe(
        `${printed}#review?entry=${encodeURIComponent(`worktree:${dir}`)}`
      );
      expect(review("review wt/send")).toBe(
        `${printed}#review?entry=branch%3Awt%2Fsend`
      );
      // A diff tree too, named after diff
      expect(
        draw(
          [],
          t("```diff review wt/send", " Root", "+└── a", "```", "")
        ).stdout.trim()
      ).toBe(`${printed}#review?entry=branch%3Awt%2Fsend`);
      expect((await opened(7)).slice(4, 6)).toEqual([
        `--app=${page}?project=${name}&app=1#review?entry=${encodeURIComponent(`worktree:${dir}`)}`,
        `--app=${page}?project=${name}&app=1#review?entry=branch%3Awt%2Fsend`,
      ]);
      // A word that names no change is a title too, and so is Review with a capital: a name as people write one
      expect(review("review nosuch")).toMatch(/#draw\?id=[\w-]{16}$/);
      expect(review("Review wt/send")).toMatch(/#draw\?id=[\w-]{16}$/);
      // A commit by its whole hash, as the app reads it from the workspace's top, whatever checkout HEAD was said in
      expect(review("review HEAD")).toBe(
        `${printed}#review?entry=commit%3A${fx.git(dir, "rev-parse", "HEAD").trim()}`
      );
    } finally {
      server.kill();
      rmSync(config, { recursive: true, force: true });
      rmSync(bin, { recursive: true, force: true });
    }
  }
);
