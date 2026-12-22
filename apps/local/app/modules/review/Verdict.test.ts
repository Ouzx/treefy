import { readFileSync } from "node:fs";
import { join } from "node:path";

import { revOf } from "@treefy/core";
import type { Review } from "@treefy/core";
import type { VNode } from "preact";
import { beforeEach, describe, expect, test } from "vitest";

import type { PrGraph, Project, Source, Task } from "../../types";

// The store, which keeps your review, sets the page's theme on the document: a stand-in for the browser's
(globalThis as { document?: unknown }).document = {
  documentElement: {
    setAttribute() {},
    removeAttribute() {},
    style: { setProperty() {} },
    classList: { toggle() {} },
  },
};
(globalThis as { screen?: unknown }).screen = { width: 1440 };
const {
  askingVerdict,
  judgeKey,
  judgeTask,
  nextYours,
  sendVerdict,
  tellViewed,
  VerdictBar,
  verdicts,
} = await import("./Verdict");
const {
  name,
  project,
  redo,
  reviewed,
  reviews,
  route,
  settings,
  src,
  toasts,
  undo,
} = await import("../../store");
const { graph, inside } = await import("../../shared/prs");

// The sample the app's tour runs on, its branch read at two revisions
const sample = JSON.parse(
  readFileSync(join(import.meta.dirname, "../../sample.json"), "utf-8")
) as { projects: Record<string, { reviews: Record<string, Review> }> };
const ENTRY = "branch:wt/steep-alarm";
const r = sample.projects["tea-timer"]!.reviews[ENTRY]!;
const later = {
  ...r,
  repos: r.repos.map((x) => ({ ...x, head: "f00d" })),
} as Review;

test("R approves the change at its revision, and pressed again takes it back; approved before, a new revision approves again", () => {
  judgeKey("approve", ENTRY, r);
  expect(verdicts.value[ENTRY]).toMatchObject({
    kind: "approved",
    rev: revOf(r),
  });
  judgeKey("approve", ENTRY, later);
  expect(verdicts.value[ENTRY]).toMatchObject({
    kind: "approved",
    rev: revOf(later),
  });
  judgeKey("approve", ENTRY, later);
  expect(verdicts.value[ENTRY]).toBeUndefined();
});

test("Shift and R asks for changes, and pressed again takes it back; asked after an approval, it replaces it", () => {
  judgeKey("approve", ENTRY, r);
  judgeKey("changes", ENTRY, r);
  expect(verdicts.value[ENTRY]).toMatchObject({ kind: "changes" });
  judgeKey("changes", ENTRY, r);
  expect(verdicts.value[ENTRY]).toBeUndefined();
});

test("Approve and Request changes are icons alone, each named for what it does, pressed or not", () => {
  type Btn = VNode<Record<string, unknown> & { children: unknown }>;
  const buttons = () =>
    (VerdictBar({ entry: ENTRY, r }) as VNode<{ children: Btn[] }>).props
      .children;
  const words = (b: Btn) =>
    [b.props.children].flat().filter((c) => typeof c === "string" && c.trim());
  for (const kind of [undefined, "approve", "changes"] as const) {
    if (kind) {
      judgeKey(kind, ENTRY, r);
    }
    expect(verdicts.value[ENTRY]?.kind).toBe(
      kind && { approve: "approved", changes: "changes" }[kind]
    );
    expect(buttons().map((b) => b.props["aria-label"])).toEqual([
      "Approve",
      "Request changes",
    ]);
    expect(buttons().flatMap(words)).toEqual([]);
    if (kind) {
      judgeKey(kind, ENTRY, r);
    }
  }
});

test("the verdict is the change's, kept by its entry: given in Diff, it is Review's, and taken back in Review, Diff's", () => {
  // Diff and Review both press through judgeKey on the change's entry, and both bars read verdicts by it
  judgeKey("approve", ENTRY, r);
  const inReview = verdicts.value[ENTRY];
  expect(inReview?.kind).toBe("approved");
  judgeKey("approve", ENTRY, r);
  expect(verdicts.value[ENTRY]).toBeUndefined();
  expect(verdicts.value["branch:wt/other"]).toBeUndefined();
});

test("the next change whose turn is yours, by the copies kept, else by a new read: one its agent moved since you approved it is yours again", async () => {
  const branch = (name: string) => ({
    id: `branch:${name}`,
    label: name,
    target: { kind: "branch", name },
  });
  const at = "2026-12-22T10:00:00Z";
  const approved = (x: Review) => ({
    marks: [],
    marked: {},
    answers: {},
    verdict: { kind: "approved" as const, rev: revOf(x), at },
    seen: { rev: revOf(x), at },
  });
  const mine = { "branch:a": approved(r), "branch:b": approved(r) };
  let now = r;
  src.value = {
    // The copy kept, as the server gives it; asked again, a new read
    review: async (_: string, id: string, _fresh: unknown, again?: boolean) =>
      again && id === "branch:b" ? now : r,
    reviewed: async () => mine,
  } as unknown as Source;
  name.value = "tea-timer";
  project.value = {
    entries: [branch("a"), branch("b")],
  } as unknown as Project;
  graph.value = { at: "tea-timer", g: { prs: [] } as unknown as PrGraph };
  reviews.value = new Map();
  reviewed.value = mine;
  route.value = { view: "review", entry: "branch:a" };
  toasts.value = [];
  await nextYours();
  expect(toasts.value.at(-1)!.text).toBe("No other change waits on you");
  now = later;
  await nextYours();
  expect(route.value).toMatchObject({ view: "review", entry: "branch:b" });
  expect(toasts.value.at(-1)!.text).toMatch(/^Your turn: b, /);
});

describe("a PR's verdict and Viewed on GitHub go by the head reviewed here, to the project they were given in (ADR-113)", () => {
  const HEAD = r.repos[0]!.head;
  const G = {
    prs: [
      {
        id: "pr:7",
        number: 7,
        title: "Steep alarm",
        state: "open",
        entry: ENTRY,
        sha: HEAD,
        tip: HEAD,
      },
    ],
  } as unknown as PrGraph;
  /** What the page asked the server to do on GitHub: the project, the action and its input; `answer` says how each goes. */
  let posted: unknown[][] = [];
  let answer: () => Promise<object> = async () => ({});
  let reads = 0;
  const settle = () => new Promise((ok) => setTimeout(ok, 0));
  beforeEach(() => {
    posted = [];
    answer = async () => ({});
    reads = 0;
    src.value = {
      act: (at: string, action: string, input: unknown) => (
        posted.push([at, action, input]),
        answer()
      ),
      prs: async () => (reads++, G),
      reviewed: async () => ({}),
      saveReview: async () => ({}),
    } as unknown as Source;
    // Another project first, so where the files stood starts anew
    name.value = "before";
    tellViewed(undefined, []);
    name.value = "tea-timer";
    graph.value = { at: "tea-timer", g: G };
    reviews.value = new Map([[ENTRY, r]]);
    settings.value = { ...settings.value, ghVerdict: "always", ghViewed: true };
    toasts.value = [];
    askingVerdict.value = undefined;
    reviewed.value = {};
    inside.value = undefined;
  });
  const said = () => toasts.value.map((t) => t.text);

  test("a verdict sent carries the head you reviewed, for the server to check against GitHub's; a head that moved there is said, nothing posted", async () => {
    judgeKey("approve", ENTRY, r);
    await settle();
    expect(posted).toEqual([
      ["tea-timer", "review", { number: 7, verdict: "approve", sha: HEAD }],
    ]);
    answer = () =>
      Promise.reject(
        new Error(
          "#7 on GitHub isn't at the head you reviewed: ccccccc there, d516cd0 here. Fetch or push it, and review that first"
        )
      );
    // Taken back, then given again: GitHub's head moved meanwhile
    judgeKey("approve", ENTRY, r);
    judgeKey("approve", ENTRY, r);
    await settle();
    expect(said().at(-1)).toBe(
      "Not sent to GitHub: #7 on GitHub isn't at the head you reviewed: ccccccc there, d516cd0 here. Fetch or push it, and review that first. Your verdict is kept here"
    );
  });

  test("an ask left open as another project opens posts to the project it was asked in", async () => {
    settings.value = { ...settings.value, ghVerdict: "ask" };
    judgeKey("approve", ENTRY, r);
    await settle();
    const a = askingVerdict.value!;
    expect(a).toMatchObject({
      at: "tea-timer",
      prs: [{ repo: "", number: 7, sha: HEAD }],
    });
    name.value = "other";
    await sendVerdict(a);
    expect(posted).toEqual([
      ["tea-timer", "review", { number: 7, verdict: "approve", sha: HEAD }],
    ]);
  });

  test("a change with PRs in several repos: its verdict goes to each one still open, at the head reviewed in that repo", async () => {
    src.value = {
      ...src.value,
      act: async (...all: unknown[]) => posted.push(all),
    } as unknown as Source;
    const pr = { ...G.prs[0]!, title: "In web", sha: "f00d", tip: "f00d" };
    inside.value = {
      at: "tea-timer",
      prs: [
        { ...pr, repo: "parts/web", number: 3 },
        { ...pr, repo: "lib", number: 4, state: "merged" },
        { ...pr, repo: "elsewhere", number: 5 },
      ],
    };
    const several = {
      ...r,
      repos: [
        ...r.repos,
        { path: "parts/web", base: "b", head: "beef" },
        { path: "lib", base: "b", head: "f00d" },
      ],
    };
    judgeKey("approve", ENTRY, several);
    await settle();
    expect(posted.map((p) => p.slice(2))).toEqual([
      [{ number: 7, verdict: "approve", sha: HEAD }, ""],
      [{ number: 3, verdict: "approve", sha: "beef" }, "parts/web"],
    ]);
    expect(said()).toContain(
      "Sent to GitHub as your review: tea-timer #7, web #3 approved"
    );
  });

  test("a workspace's PRs not all read yet: they're read before the verdict goes, to the one in each repo", async () => {
    const act = async (...all: unknown[]) => posted.push(all);
    const web = { ...G.prs[0]!, repo: "web", number: 3, title: "In web" };
    src.value = {
      ...src.value,
      act,
      prsInside: async () => [web],
    } as unknown as Source;
    judgeKey("approve", ENTRY, {
      ...r,
      repos: [...r.repos, { path: "web", base: "b", head: "beef" }],
    });
    await settle();
    expect(posted.map((p) => (p[2] as { number: number }).number)).toEqual([
      7, 3,
    ]);
  });

  const task = {
    title: "Steep the alarm",
    branches: [{ name: "wt/steep-alarm", entry: ENTRY, rev: revOf(r) }],
    parts: [
      { repo: "", name: "tea-timer", entry: ENTRY, pr: G.prs[0] },
      {
        repo: "web",
        name: "web",
        entry: ENTRY,
        pr: { ...G.prs[0]!, number: 3, title: "In web", tip: "beef" },
      },
      { repo: "lib", name: "lib", entry: ENTRY },
    ],
  } as unknown as Task;
  const kind = () => verdicts.value[ENTRY]?.kind;

  test("a task's verdict goes to the PR of each of its repos, at the tip read there; said once, naming each", async () => {
    src.value = {
      ...src.value,
      act: async (...all: unknown[]) => posted.push(all),
    } as unknown as Source;
    judgeTask(task, "approved");
    expect(verdicts.value[ENTRY]).toMatchObject({ kind: "approved" });
    // Judged from its card alone, it's looked at too
    expect(reviewed.value[ENTRY]?.seen?.rev).toBe(revOf(r));
    await settle();
    expect(posted).toEqual([
      ["tea-timer", "review", { number: 7, verdict: "approve", sha: HEAD }, ""],
      [
        "tea-timer",
        "review",
        { number: 3, verdict: "approve", sha: "beef" },
        "web",
      ],
    ]);
    expect(said()).toContain(
      "Sent to GitHub as your review: tea-timer #7, web #3 approved"
    );
  });

  test("a task's draft PR gets its verdict as an open one's does; a merged one none", async () => {
    const [one, two] = task.parts;
    judgeTask(
      {
        ...task,
        parts: [
          { ...one!, pr: { ...one!.pr!, state: "draft" } },
          { ...two!, pr: { ...two!.pr!, state: "merged" } },
        ],
      },
      "approved"
    );
    await settle();
    expect(posted.map((p) => p[2])).toEqual([
      { number: 7, verdict: "approve", sha: HEAD },
    ]);
  });

  test("a task's verdict is a step: undo puts back what you said before, redo says it again", async () => {
    settings.value = { ...settings.value, ghVerdict: "never" };
    judgeTask(task, "changes");
    judgeTask(task, "approved");
    expect(kind()).toBe("approved");
    await undo();
    expect(kind()).toBe("changes");
    await undo();
    expect(kind()).toBeUndefined();
    await redo();
    expect(kind()).toBe("changes");
    judgeTask(task, undefined);
    expect(kind()).toBeUndefined();
  });

  test("Viewed: told with the head reviewed, one post at a time; a failure said once, the rest of that turn not sent", async () => {
    const open: (() => void)[] = [];
    answer = () => new Promise((ok) => open.push(() => ok({})));
    tellViewed(ENTRY, []);
    tellViewed(ENTRY, ["src/brew.ts", "src/log.ts"]);
    await settle();
    expect(posted).toEqual([
      [
        "tea-timer",
        "viewed",
        { number: 7, sha: HEAD, path: "src/brew.ts", viewed: true },
      ],
    ]);
    open.shift()!();
    await settle();
    expect(posted.map((p) => (p[2] as { path: string }).path)).toEqual([
      "src/brew.ts",
      "src/log.ts",
    ]);
    open.shift()!();
    await settle();
    // gh refuses: said once, the turn's other file not sent, and not said again till one goes through
    posted = [];
    answer = () => Promise.reject(new Error("gh: not logged in"));
    tellViewed(ENTRY, [
      "src/brew.ts",
      "src/log.ts",
      "src/notify.ts",
      "src/timer.ts",
    ]);
    await settle();
    expect(posted).toHaveLength(1);
    tellViewed(ENTRY, []);
    await settle();
    expect([posted.length, said()]).toEqual([
      2,
      ["Not marked Viewed on GitHub: gh: not logged in"],
    ]);
    answer = async () => ({});
    tellViewed(ENTRY, ["src/brew.ts"]);
    await settle();
    answer = () => Promise.reject(new Error("gh: offline"));
    tellViewed(ENTRY, []);
    await settle();
    expect(said().at(-1)).toBe("Not marked Viewed on GitHub: gh: offline");
  });

  test("Viewed: the PRs read first when nothing read them yet, as Diff or the Wizard opened straight does", async () => {
    graph.value = undefined;
    tellViewed(ENTRY, []);
    tellViewed(ENTRY, ["src/timer.ts"]);
    await settle();
    expect([reads, posted.length]).toEqual([1, 1]);
  });

  test("Viewed: where the files stood is kept by the change, not the view, so an undo in another view unmarks them; a project opened again starts anew", async () => {
    // Review told src/brew.ts; then it closed, an undo took the check back elsewhere, and Diff opens on the change
    tellViewed(ENTRY, ["src/brew.ts"]);
    await settle();
    posted = [];
    tellViewed(ENTRY, []);
    await settle();
    expect(posted).toEqual([
      [
        "tea-timer",
        "viewed",
        { number: 7, sha: HEAD, path: "src/brew.ts", viewed: false },
      ],
    ]);
    // Another project, then this one again: its marks read anew, so nothing is told until they change from there
    tellViewed(ENTRY, ["src/brew.ts"]);
    await settle();
    posted = [];
    name.value = "other";
    tellViewed(ENTRY, []);
    name.value = "tea-timer";
    tellViewed(ENTRY, []);
    await settle();
    expect(posted).toEqual([]);
  });
});
