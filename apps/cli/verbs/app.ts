import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { idOf, targetOf } from "@treefy/core";
import { shareBy } from "@treefy/local/modules/app/share";
import { io } from "@treefy/local/shared/io";
import { home } from "@treefy/local/shared/notes";

import pkg from "../package.json";
import { read } from "../shared/command";
import type { Command } from "../shared/command";
import { topOf } from "../shared/repo";
import { freed, ours, stopApp, taken } from "./aside";

/** A --port value: 8733 when none, else a whole number up to 65535 (0 picks a free one). */
export const portOf = (value?: string) => {
  const port = value === undefined ? 8733 : Number(value);
  if (!(Number.isInteger(port) && port >= 0 && port <= 65_535)) {
    throw new Error(`--port ${value}: a port is a number from 0 to 65535`);
  }
  return port;
};

/** treefy's folder in your config: the keys of the runs going, and repos.json, the repos connected before (apps/local/server.ts#serve). */
export const configOf = () =>
  join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "treefy");

/** Asks the treefy app on a port, by the key its run keeps in the file only you can read: a GET, or a POST of JSON with a body. */
export const askApp = (port: number, path: string, body?: object) =>
  fetch(`http://127.0.0.1:${port}/api/${path}`, {
    headers: {
      authorization: `Bearer ${readFileSync(join(configOf(), "keys", String(port)), "utf-8")}`,
      ...(body && { "content-type": "application/json" }),
    },
    ...(body && { body: JSON.stringify(body), method: "POST" }),
  });

/** How long a launch waits for the treefy app that has its port to take its repo, in ms: one that took it since it looked is starting, slowly on a busy machine; one there before may be, or it's another program. */
const STARTING = 10_000;
const THERE = 3000;

/**
 * The app on a port, as treefy app shows it: the one already serving it takes the repo (none outside one) and, when `show`, shows
 * it at the route; else this process serves it. Its address with the run's key, and the port it is on.
 */
export async function appAt(
  port: number,
  root: string | undefined,
  show: boolean,
  route?: string
) {
  // A treefy app already on that port takes this repo and shows it: one server, however often it's started
  const running = port ? await handOver(port, root, show, route) : undefined;
  if (running) {
    return { url: running, port };
  }
  // Before a build, which takes seconds
  const free = !(await taken(port));
  const { ensureBuild, serve } = await import("@treefy/local/server");
  await ensureBuild();
  // Outside a repo, the repos connected before, which the server adds; with none, the app asks for one. The app opens through a
  // page only you can read, as a browser's command line is there for others on this machine to read: in a Chromium-family
  // browser's window of its own, else a tab (apps/local/modules/app/open.ts)
  let run: Awaited<ReturnType<typeof serve>>;
  try {
    // A full share of the processor while a window of it is in front, a small one once you left it
    run = await serve({ port, root, front: shareBy() });
  } catch (error) {
    // Anything but a port in use is for the person to know now, as a list of repos cut half way
    if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") {
      throw error;
    }
    // Another launch took the port since, as two agents start treefy app at once: it takes this repo, as soon as its key is written
    const until = performance.now() + (free ? STARTING : THERE);
    while (performance.now() < until) {
      await sleep(100);
      const url = await handOver(port, root, show, route);
      if (url) {
        return { url, port };
      }
    }
    throw error;
  }
  // Ended by a signal, it takes its key files with it, else the next launch would hand its repo to whoever listens there then
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.once(sig, () => (run.stop(true), process.exit()));
  }
  if (show) {
    // The repo it started in is served first, under its folder's name
    run.open(route && root ? basename(root) : undefined, route);
  }
  return { url: `${run.url}?key=${run.key}`, port: run.port };
}

/**
 * Hands a repo to the treefy app already serving a port, by the key that run keeps for it, or with none only asks it to show its app:
 * that run's address with its key once it answered (and showed the app, when asked); none when nothing answers there with that key,
 * as after a run that's gone.
 */
export async function handOver(
  port: number,
  root: string | undefined,
  show: boolean,
  route?: string
) {
  const url = `http://127.0.0.1:${port}/`;
  // Its key is only as good as who holds the port: another account's listener after a run that was killed gets nothing sent
  if (!ours(port)) {
    return undefined;
  }
  try {
    const key = readFileSync(join(configOf(), "keys", String(port)), "utf-8");
    const ask = (path: string, body?: object) => askApp(port, path, body);
    // Another version steps aside for this one, so a launch after an update shows the version installed: asked to, from 0.7.0 on;
    // one from before, which can't be asked, stopped, when it's yours and a treefy app (aside.ts)
    // Nothing answering throws, and this starts its own; one from before 0.7.0 answers with no version
    const said = await ask("version");
    // One from before has no such route (0.6.0 answers 400, as a route naming no project); a key it refuses (401, a stale key
    // file beside another config's server) says nothing of its version, and it's left alone
    const theirs = said.ok
      ? ((await said.json()) as { version: string }).version
      : undefined;
    const older = said.status === 400 || said.status === 404;
    if ((said.ok || older) && theirs !== pkg.version) {
      if (
        theirs
          ? (await ask("quit", {})).ok && (await freed(port))
          : await stopApp(port)
      ) {
        return undefined;
      }
      console.error(
        `treefy: treefy app ${theirs ?? "of an older version"} serves port ${port} and couldn't be stopped: it opens instead of ${pkg.version}. Stop it, then start treefy app again.`
      );
    }
    const took = await ask(
      "projects",
      root === undefined ? undefined : { path: root }
    );
    if (!took.ok) {
      return undefined;
    }
    if (show) {
      await ask(
        "open",
        root === undefined
          ? {}
          : { project: ((await took.json()) as { name: string }).name, route }
      );
    }
    return `${url}?key=${key}`;
  } catch {
    return undefined;
  }
}

export const app: Command = {
  name: "app",
  does: "the app the person reviews in, on the outermost repo around here",
  use: ["app [--review] [--port <n>] [--no-open]"],
  more: "--review opens it at the change here. --no-open serves it and shows no window.",
  async run(words, { dir }) {
    const { values } = read(
      words,
      {
        port: { type: "string" },
        "no-open": { type: "boolean" },
        review: { type: "boolean" },
      },
      0
    );
    // The outermost repo around here: a submodule's or a worktree's workspace, whose store the agents' notes and tours share; none
    // outside a repo, as from a menu
    const here = await home(io, dir).then(
      (h) => h.root,
      () => undefined
    );
    const port = portOf(values.port);
    // --review: the app opens at the change treefy review reads here, a branch's own commits, else the uncommitted changes
    const route =
      values.review && here
        ? `review?entry=${encodeURIComponent(idOf(await targetOf(io, topOf(dir))))}`
        : undefined;
    return `${(await appAt(port, here, !values["no-open"], route)).url}\n`;
  },
};
