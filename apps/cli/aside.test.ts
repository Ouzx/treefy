import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { describe, expect, test } from "vitest";

import { isTreefyApp, listenerOf, ours, stopApp } from "./aside";

describe("isTreefyApp: a process's command line is a treefy app, never another treefy command", () => {
  test("the installed binary, the source in Bun, either with options", () => {
    expect(isTreefyApp(["/home/u/.local/bin/treefy", "app"])).toBe(true);
    expect(
      isTreefyApp(["/home/u/.local/bin/treefy", "app", "--port", "8733"])
    ).toBe(true);
    expect(
      isTreefyApp([
        "bun",
        "/home/u/treefy/apps/cli/treefy.ts",
        "app",
        "--review",
      ])
    ).toBe(true);
    expect(isTreefyApp(["C:\\\\Users\\\\u\\\\treefy.exe", "app"])).toBe(true);
  });

  test("treefy mcp, notes or review, another program called app, or a word that only ends in treefy, are not", () => {
    expect(isTreefyApp(["/home/u/.local/bin/treefy", "mcp"])).toBe(false);
    expect(isTreefyApp(["/home/u/.local/bin/treefy", "notes"])).toBe(false);
    expect(isTreefyApp(["/usr/bin/other", "app"])).toBe(false);
    expect(isTreefyApp(["/usr/bin/nottreefy", "app"])).toBe(false);
    expect(isTreefyApp(["bun", "x.ts", "treefy", "--", "app"])).toBe(false);
    expect(isTreefyApp([])).toBe(false);
  });
});

const free = () =>
  new Promise<number>((done) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => done(p));
    });
  });

/** A process that listens on a port, started as `name` with these words after it: a script whose name and words a test picks. */
const listening = async (name: string, words: string[], port: number) => {
  const dir = mkdtempSync(join(tmpdir(), "treefy-aside-"));
  const file = join(dir, name);
  writeFileSync(
    file,
    `#!/usr/bin/env node\nrequire("node:net").createServer().listen(${port}, "127.0.0.1", () => console.log("up"));\n`,
    { mode: 0o755 }
  );
  const p = spawn(file, words, { stdio: ["ignore", "pipe", "ignore"] });
  await new Promise((done) => p.stdout!.once("data", done));
  return p;
};

describe.runIf(process.platform === "linux")(
  "stopApp: the treefy app that listens on a port steps aside, and nothing else",
  () => {
    test("listenerOf: the process listening on 127.0.0.1 at a port", async () => {
      const port = await free();
      const s = createServer().listen(port, "127.0.0.1");
      await new Promise((done) => s.once("listening", done));
      expect(listenerOf(port)).toBe(process.pid);
      s.close();
      expect(listenerOf(await free())).toBeUndefined();
    });

    test("ours: a listener of this user's; nothing listening, or no way to tell, is not", async () => {
      const port = await free();
      expect(ours(port)).toBe(false);
      const s = createServer().listen(port, "127.0.0.1");
      await new Promise((done) => s.once("listening", done));
      expect(ours(port)).toBe(true);
      s.close();
    });

    test("a treefy app there, yours, is stopped, and the port is free after", async () => {
      const port = await free();
      const p = await listening(
        "treefy",
        ["app", "--port", String(port)],
        port
      );
      const gone = new Promise((done) => p.once("exit", done));
      expect(await stopApp(port)).toBe(true);
      await gone;
      expect(listenerOf(port)).toBeUndefined();
    });

    test("treefy mcp, or another program, listening there, is never stopped", async () => {
      for (const [name, words] of [
        ["treefy", ["mcp"]],
        ["other", ["app"]],
      ] as const) {
        const port = await free();
        const p = await listening(name, [...words], port);
        expect(await stopApp(port)).toBe(false);
        await sleep(200);
        expect(p.exitCode).toBeNull();
        p.kill();
      }
    });
  }
);
