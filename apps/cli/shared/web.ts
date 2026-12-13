import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { CLI } from "./fixture";

/** treefy app started in a folder: the process, and the line it prints once it listens (its address with the run's key). */
export async function web(cwd: string, args: string[], env: NodeJS.ProcessEnv) {
  const { spawn } = await import("node:child_process");
  const server = spawn("bun", [`${CLI}`, "app", ...args], {
    cwd,
    env,
  });
  const printed = await new Promise<string>((done, fail) => {
    let out = "";
    server.stdout.on("data", (d: Buffer) => {
      out += d.toString();
      if (out.includes("\n")) {
        done(out.trim());
      }
    });
    server.on("exit", (code) => fail(new Error(`exited ${code}`)));
  });
  return { printed, server };
}

/** A folder of scripts named as a Chromium-family browser and xdg-open are, each writing down the arguments it was started with. */
export function browsers() {
  const bin = mkdtempSync(join(tmpdir(), "treefy-bin-"));
  for (const name of ["google-chrome-stable", "xdg-open"]) {
    writeFileSync(
      `${bin}/${name}`,
      `#!/bin/sh\nprintf '%s\\n' "$@" >> ${bin}/opened\n`,
      { mode: 0o755 }
    );
  }
  // The pages opened; the window's profile flags, the same for each (ADR-076), apart in `profiles`
  const lines = () =>
    existsSync(`${bin}/opened`)
      ? readFileSync(`${bin}/opened`, "utf-8").trim().split("\n")
      : [];
  const flag = (l: string) => l.startsWith("--") && !l.startsWith("--app=");
  const profiles = () => lines().filter(flag);
  const opened = async (n = 1) => {
    const read = () => lines().filter((l) => !flag(l));
    for (let i = 0; i < 100 && read().length < n; i++) {
      await sleep(50);
    }
    return read();
  };
  return { bin, opened, profiles };
}
