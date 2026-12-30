import { expect, test, vi } from "vitest";

import type { Entry, Project } from "../types";
import { githubUrl, vscodeUrl } from "./editor";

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
const { here, openInEditor, openOnGitHub, openPr } = await import("./where");
const { project, route, src, toasts } = await import("../store");

const GITHUB = "https://github.com/someone/ws";
const LIB_GITHUB = "https://github.com/someone/lib";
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
  inner: { lib: LIB_GITHUB, "lib/deep": null },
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

test("Open on GitHub in a submodule: its own page, the file at its path in it, on the branch where it has it, else its default one; a file outside it on the workspace's", async () => {
  expect(await from("branch:wt/x", "lib/src/job.ts", openOnGitHub)).toBe(
    githubUrl(LIB_GITHUB, "wt/x", "src/job.ts", 3)
  );
  expect(await from(`worktree:${LIB}`, "lib/src/job.ts", openOnGitHub)).toBe(
    githubUrl(LIB_GITHUB, "wt/x", "src/job.ts", 3)
  );
  expect(await from("", "lib/src/job.ts", openOnGitHub)).toBe(
    githubUrl(LIB_GITHUB, "HEAD", "src/job.ts", 3)
  );
  // The workspace has no branch wt/x
  expect(await from("branch:wt/x", "README.md", openOnGitHub)).toBe(
    githubUrl(GITHUB, "main", "README.md", 3)
  );
  // The branch itself, with no line to go to
  route.value = { view: "review", entry: "branch:wt/x" };
  visited.length = 0;
  await openOnGitHub();
  expect(visited).toEqual([`${LIB_GITHUB}/tree/wt/x`]);
  // A repo inside that one, its origin elsewhere, has no page to go to
  expect(await from("", "lib/deep/a.ts", openOnGitHub)).toBeUndefined();
  expect(toasts.value.at(-1)?.text).toBe("This repo's origin isn't on GitHub");
});

test("a page opens in your browser: from the app window by the system, in a tab of yours in a new one; where the system can't, it's said, the address copied", async () => {
  const pr = "https://git.tea.example/shop/tea-timer/pull/12";
  const had = src.value;
  const outside: string[] = [];
  let down = false;
  const at = (search: string) =>
    vi.stubGlobal("location", { ...globalThis.location, search });
  const visit = async (url: string) => {
    if (down) {
      throw new Error("the system opened no browser");
    }
    outside.push(url);
  };
  src.value = { visit } as never;
  visited.length = 0;
  at("?app=1");
  openPr(pr);
  expect([outside, visited]).toEqual([[pr], []]);
  down = true;
  const said = () => toasts.value.at(-1)?.text;
  const copied: string[] = [];
  vi.stubGlobal("navigator", {
    clipboard: { writeText: async (x: string) => void copied.push(x) },
  });
  openPr(pr);
  await vi.waitFor(() =>
    expect(said()).toBe(
      `Your browser didn't open. The address is copied: ${pr}`
    )
  );
  expect(copied).toEqual([pr]);
  vi.stubGlobal("navigator", {});
  openPr(pr);
  await vi.waitFor(() =>
    expect(said()).toBe(`Your browser didn't open: ${pr}`)
  );
  expect(visited).toEqual([]);
  at("");
  openPr(pr);
  // A snapshot page has no server, whatever its address says
  at("?app=1");
  src.value = { snapshot: true } as never;
  openPr(pr);
  expect([outside, visited]).toEqual([[pr], [pr, pr]]);
  openPr(undefined);
  expect(said()).toBe("This change has no PR on GitHub");
  vi.unstubAllGlobals();
  src.value = had;
});
