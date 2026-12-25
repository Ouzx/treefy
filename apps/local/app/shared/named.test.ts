import type { Review } from "@treefy/core";
import { afterEach, describe, expect, test } from "vitest";

import type { Project } from "../types";

// The store sets the page's theme on the document: a stand-in for the browser's
(globalThis as { document?: unknown }).document = {
  documentElement: {
    setAttribute() {},
    removeAttribute() {},
    style: { setProperty() {} },
    classList: { toggle() {} },
  },
};
(globalThis as { screen?: unknown }).screen = { width: 1440 };
const store = await import("../store");
const { fileNamed, openDoc, openRef, peeking, repoFiles } =
  await import("./named");

/** A workspace of two repos, `app` and `web`, whose server lists these files. */
const open = (files: string[], inner: string[] | null = ["app", "web"]) => {
  store.name.value = `ws ${files.length}`;
  // A repo with none inside says nothing of any
  store.project.value = (inner
    ? { inner: Object.fromEntries(inner.map((x) => [x, null])) }
    : {}) as unknown as Project;
  const real = store.src.value;
  store.src.value = {
    ...real,
    files: async () => ({ files, cut: false }),
  } as typeof real;
};
/** Reads the list, as a press on a reference does. */
const read = async () => {
  await openRef("docs/index.md", { path: "README.md" });
  expect(repoFiles()).toBeDefined();
};
const src = store.src.value;
afterEach(() => {
  store.name.value = "";
  store.project.value = undefined;
  store.src.value = src;
});

describe("fileNamed: the file a doc's reference names, by its path from the workspace's top", () => {
  const FILES = [
    "README.md",
    "scripts/run.ts",
    "app/src/queue/job-queue.ts",
    "app/index.ts",
    "app/docs/flows/pay.sql",
    "web/src/queue/job-queue.ts",
    "web/src/only.ts",
  ];
  const DOC = "app/docs/flows/pay.md";

  test("in the doc's own repo: from its top, from the doc's folder, or by the end of its path; never another repo's of that name", async () => {
    open(FILES);
    await read();
    expect(fileNamed(DOC, "src/queue/job-queue.ts")).toBe(
      "app/src/queue/job-queue.ts"
    );
    expect(fileNamed(DOC, "job-queue.ts")).toBe("app/src/queue/job-queue.ts");
    expect(fileNamed(DOC, "./index.ts")).toBe("app/index.ts");
    expect(fileNamed(DOC, "pay.sql")).toBe("app/docs/flows/pay.sql");
    expect(fileNamed(DOC, "../../index.ts")).toBe("app/index.ts");
    expect(fileNamed("web/docs/a.md", "job-queue.ts")).toBe(
      "web/src/queue/job-queue.ts"
    );
  });

  test("another repo's by its path from the workspace's top, as the workspace's own docs name them", async () => {
    open(FILES);
    await read();
    expect(fileNamed(DOC, "web/src/only.ts")).toBe("web/src/only.ts");
    expect(fileNamed("docs/index.md", "app/index.ts")).toBe("app/index.ts");
    expect(fileNamed("docs/index.md", "scripts/run.ts")).toBe("scripts/run.ts");
  });

  test("one that's nowhere, or not listed yet, is where the doc's repo would have it, never at the workspace's top", async () => {
    open(FILES);
    expect(fileNamed(DOC, "src/queue/job-queue.ts")).toBe(
      "app/src/queue/job-queue.ts"
    );
    await read();
    expect(fileNamed(DOC, "src/gone.ts")).toBe("app/src/gone.ts");
    expect(fileNamed(DOC, "src/only.ts")).toBe("app/src/only.ts");
    expect(fileNamed("docs/index.md", "src/gone.ts")).toBe("src/gone.ts");
  });

  test("in a review, a file its change adds too", async () => {
    open(FILES);
    await read();
    const review = {
      files: [
        { path: "app/src/new/pour.ts", status: "added", hunks: [] },
        { path: "app/src/old/cup.ts", status: "deleted", hunks: [] },
      ],
    } as unknown as Review;
    expect(fileNamed(DOC, "pour.ts", review)).toBe("app/src/new/pour.ts");
    expect(fileNamed(DOC, "pour.ts")).toBe("app/pour.ts");
    expect(fileNamed(DOC, "cup.ts", review)).toBe("app/cup.ts");
  });

  test("a repo of its own, and a repo inside a repo inside: each doc's nearest", async () => {
    open(["src/a.ts", "docs/a.md"], null);
    await read();
    expect(fileNamed("docs/a.md", "a.ts")).toBe("src/a.ts");
    open(["app/ui/src/b.ts", "app/src/b.ts", "x"], ["app", "app/ui"]);
    await read();
    expect(fileNamed("app/ui/docs/b.md", "b.ts")).toBe("app/ui/src/b.ts");
    expect(fileNamed("app/docs/b.md", "b.ts")).toBe("app/src/b.ts");
  });
});

describe("a reference opens in place, the page where it was", () => {
  const ON = { entry: "branch:wt/x", side: "head" } as const;
  const shown = () => peeking.value?.steps;
  /** A workspace whose catalog holds these tree docs. */
  const docs = (...paths: string[]) => {
    store.project.value = {
      ...store.project.value,
      catalog: { flows: paths.map((path) => ({ path })) },
    } as unknown as Project;
  };
  afterEach(() => void (peeking.value = undefined));

  test("the file it names, the repo's files read first, at its line or symbol, on the review's side", async () => {
    open(["app/src/queue/job-queue.ts"]);
    const was = store.route.value;
    await openRef(
      "app/docs/job-run.md",
      { path: "job-queue.ts", symbol: "run" },
      ON
    );
    expect(shown()).toEqual([
      { path: "app/src/queue/job-queue.ts", symbol: "run", at: ON },
    ]);
    expect(store.route.value).toBe(was);
  });

  test("a tree doc named as a file is shown as its tree, but for a line of it", async () => {
    open(["docs/brew.md"], null);
    docs("docs/brew.md");
    await openRef("docs/index.md", { path: "docs/brew.md" });
    expect(shown()).toEqual([{ doc: "docs/brew.md" }]);
    await openRef("docs/index.md", { path: "docs/brew.md", line: 3 });
    expect(shown()).toEqual([{ path: "docs/brew.md", line: 3 }]);
  });

  test("a link: the doc it names, at its node; one of a linked repo by its path there", () => {
    open([]);
    docs("app/docs/brew.md");
    openDoc({ doc: "docs/brew", node: "steep" }, ON);
    expect(shown()).toEqual([
      { doc: "app/docs/brew.md", node: "steep", at: ON },
    ]);
    openDoc({ doc: "teapot/docs/lid" });
    expect(shown()).toEqual([{ doc: "teapot/docs/lid.md" }]);
  });
});
