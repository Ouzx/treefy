import { expect, test } from "vitest";

import { githubUrl, vscodeUrl } from "../lib/editor";
import type { Entry, Project } from "../types";

// The links followed, as a browser would: an editor's through a link clicked, a web page's in a new tab
const visited: string[] = [];
(globalThis as { document?: unknown }).document = {
  documentElement: {
    setAttribute() {},
    removeAttribute() {},
    style: { setProperty() {} },
    classList: { toggle() {} },
  },
  createElement: () => ({
    href: "",
    click(this: { href: string }) {
      visited.push(this.href);
    },
  }),
};
(globalThis as { screen?: unknown }).screen = { width: 1440 };
(globalThis as { open?: unknown }).open = (url: string) => visited.push(url);
const { here, openInEditor, openOnGitHub } = await import("./where");
const { project, route, src } = await import("../store");

const GITHUB = "https://github.com/someone/ws";
const LIB = "/ws/worktrees/wt-lib-x";
const TOP = "/ws/worktrees/wt-ws-y";
/** A workspace whose submodule lib has a branch out in a worktree of its own, with uncommitted changes there; and a worktree of its own. */
const entries: (Entry & { repo: string })[] = [
  {
    id: "branch:wt/x",
    target: { kind: "branch", name: "wt/x" },
    label: "wt/x",
    worktree: LIB,
    repo: "lib",
  },
  {
    id: `worktree:${LIB}`,
    target: { kind: "worktree", path: LIB },
    label: "wt/x · uncommitted",
    branch: "wt/x",
    repo: "lib",
  },
  {
    id: `worktree:${TOP}`,
    target: { kind: "worktree", path: TOP },
    label: "wt/y · uncommitted",
    branch: "wt/y",
    repo: "",
  },
];
src.value = { snapshot: false } as never;
project.value = {
  name: "ws",
  root: "/ws",
  github: GITHUB,
  head: { branch: "main", rev: "a".repeat(40), dirty: false },
  catalog: {
    variants: entries.map(({ id, target, label, repo }) => ({
      id,
      target,
      label,
      repos: [repo],
      docs: [],
    })),
    flows: [],
  },
  entries: entries.map(({ repo: _, ...e }) => e),
} satisfies Project;

/** Where a key sends you from Files, on a line of a file of an entry. */
const from = async (entry: string, path: string, go: () => Promise<void>) => {
  route.value = { view: "files", entry, file: path };
  here.value = { path, line: 3 };
  visited.length = 0;
  await go();
  return visited[0];
};

test(". opens a submodule's worktree at the file's path in it, without the submodule's folder a review's paths start with", async () => {
  for (const entry of ["branch:wt/x", `worktree:${LIB}`]) {
    expect(await from(entry, "lib/src/job.ts", openInEditor)).toBe(
      vscodeUrl(LIB, "src/job.ts", 3)
    );
  }
  // A file outside it, as a node may name: in the workspace
  expect(await from("branch:wt/x", "README.md", openInEditor)).toBe(
    vscodeUrl("/ws", "README.md", 3)
  );
  expect(await from(`worktree:${TOP}`, "src/a.ts", openInEditor)).toBe(
    vscodeUrl(TOP, "src/a.ts", 3)
  );
});

test("Open on GitHub, from another worktree's uncommitted changes: the line on that worktree's branch, not the one checked out here", async () => {
  expect(await from(`worktree:${TOP}`, "src/a.ts", openOnGitHub)).toBe(
    githubUrl(GITHUB, "wt/y", "src/a.ts", 3)
  );
});
