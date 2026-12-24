import type { Review } from "@treefy/core";
import { describe, expect, test } from "vitest";

import type { Entry, Note, Pr, PrGraph } from "../types";

// prs.ts reads the project open from the store, which sets the page's theme on the document: a stand-in for the browser's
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
  answered,
  leadEntry,
  pickerGroups,
  remotesOf,
  placeMark,
  prsByEntry,
  changesOf,
  viewOn,
  withWorktrees,
  titleOf,
  asked,
  explainAsk,
  headsOf,
  prAsk,
  stackIn,
  stackOf,
  turns,
  inside,
  prCalled,
  standingOf,
} = await import("./prs");
const store = await import("../store");

const pr = (id: string, more: Partial<Pr> = {}): Pr => ({
  id,
  title: id,
  state: "open",
  base: "main",
  head: id,
  created: "2026-11-20T10:00:00Z",
  additions: 1,
  deletions: 0,
  files: [],
  mentions: [],
  entry: `branch:${id}`,
  ...more,
});

describe("stackOf: the stack a branch here sits in, from the bottom up", () => {
  // main ← a ← b ← c, and d also on b, opened later; e alone
  const prs = [
    pr("a"),
    pr("b", { base: "a", parent: "a" }),
    pr("c", { base: "b", parent: "b", created: "2026-11-21T10:00:00Z" }),
    pr("d", { base: "b", parent: "b", created: "2026-11-22T10:00:00Z" }),
    pr("e"),
  ];
  const ids = (entry: string) => stackOf(prs, entry)?.map((p) => p.id);

  test("the ones under it, it, then up the one stacked on it, the first opened when two are", () => {
    expect(ids("branch:a")).toEqual(["a", "b", "c"]);
    expect(ids("branch:b")).toEqual(["a", "b", "c"]);
    expect(ids("branch:c")).toEqual(["a", "b", "c"]);
    expect(ids("branch:d")).toEqual(["a", "b", "d"]);
  });

  test("none for a branch alone, or one the graph has no PR or branch for", () => {
    expect(ids("branch:e")).toBeUndefined();
    expect(ids("branch:nope")).toBeUndefined();
    expect(ids("worktree:/x")).toBeUndefined();
  });

  test("one still open goes on before one merged or closed", () => {
    const list = [
      pr("a"),
      pr("b", { base: "a", parent: "a", state: "closed" }),
      pr("c", { base: "a", parent: "a", created: "2026-11-23T10:00:00Z" }),
    ];
    expect(stackOf(list, "branch:a")?.map((p) => p.id)).toEqual(["a", "c"]);
  });

  test("in several repos: of the ones where its PR is open, though the merged one's stack is longer", () => {
    const graph = (list: Pr[]) =>
      ({ base: "main", source: "github", prs: list }) as PrGraph;
    const one = graph([pr("b", { state: "merged", parent: "a" }), pr("a")]);
    const other = graph([pr("b")]);
    expect(stackIn([one, other], "branch:b")).toBeUndefined();
    expect(stackIn([one], "branch:b")?.map((p) => p.id)).toEqual(["a", "b"]);
  });
});

describe("turns: what changed between two reads of the PRs that's yours to look at", () => {
  const g = (...prs: Pr[]): PrGraph => ({
    base: "main",
    source: "github",
    prs,
  });
  const fail = {
    state: "fail" as const,
    pass: 0,
    fail: 1,
    pending: 0,
    failing: [{ name: "lint" }],
  };
  const pass = {
    state: "pass" as const,
    pass: 1,
    fail: 0,
    pending: 0,
    failing: [],
  };
  const what = (before: PrGraph, after: PrGraph, mine?: string) =>
    turns(before, after, mine).map((t) => [t.kind, t.pr.id]);

  test("an agent's branch with new commits, a new branch among them; not the base's, nor the branch your own checkout is on", () => {
    const before = g(
      pr("a", { tip: "1" }),
      pr("mine", { tip: "1" }),
      pr("main", { tip: "1" }),
      pr("pr:7", { head: "b", tip: "1", entry: "branch:b" })
    );
    const after = g(
      pr("a", { tip: "2" }),
      pr("mine", { tip: "2" }),
      pr("main", { tip: "2" }),
      pr("pr:7", { head: "b", tip: "1", entry: "branch:b" }),
      pr("c", { tip: "1" })
    );
    expect(what(before, after, "mine")).toEqual([
      ["commits", "a"],
      ["commits", "c"],
    ]);
  });

  test("a branch that became a PR keeps its commits as they were: no news", () => {
    expect(
      what(
        g(pr("branch:x", { head: "x", tip: "1" })),
        g(pr("pr:9", { head: "x", tip: "1", entry: "branch:x" }))
      )
    ).toEqual([]);
  });

  test("a check that starts failing on a PR whose branch is here; not one failing already, nor one that isn't here", () => {
    const before = g(
      pr("pr:1", { head: "a", tip: "1", checks: pass }),
      pr("pr:2", { head: "b", tip: "1", checks: fail }),
      pr("pr:3", { head: "c", entry: undefined, checks: pass })
    );
    const after = g(
      pr("pr:1", { head: "a", tip: "1", checks: fail }),
      pr("pr:2", { head: "b", tip: "1", checks: fail }),
      pr("pr:3", { head: "c", entry: undefined, checks: fail })
    );
    expect(what(before, after)).toEqual([["checks", "pr:1"]]);
  });
});

describe("answered: the notes your agent answered since the last read", () => {
  const note = (id: string, more: Partial<Note> = {}): Note => ({
    id,
    session: "s1",
    at: {},
    text: "Why?",
    created: "2026-11-28T10:00:00Z",
    ...more,
  });

  test("a note that gained a reply, or was resolved; not one answered already, nor a new one", () => {
    const before = [
      note("a"),
      note("b"),
      note("c", { reply: "Done.", resolved: "2026-11-28T11:00:00Z" }),
      note("d"),
    ];
    const after = [
      note("a", { reply: "Because.", resolved: "2026-11-28T11:00:00Z" }),
      note("b", { resolved: "2026-11-28T11:00:00Z" }),
      note("c", { reply: "Done.", resolved: "2026-11-28T11:00:00Z" }),
      note("d"),
      note("e", { reply: "Hi" }),
    ];
    expect(answered(before, after).map((n) => n.id)).toEqual(["a", "b"]);
  });
});

describe("headsOf: the head a review read in each repo, which marks and an approval here are for", () => {
  test("by each repo's path; none for a working tree's or no review", () => {
    expect(
      headsOf({
        repos: [
          { path: "lib/sub", base: "s0", head: "s1" },
          { path: "", base: "h0", head: "h1" },
        ],
      })
    ).toEqual({ "": "h1", "lib/sub": "s1" });
    expect([
      headsOf({ repos: [{ path: "", base: "h0", head: "" }] }),
      headsOf(undefined),
    ]).toEqual([{}, {}]);
  });
});

describe("prAsk: the note that asks your agent to finish the PR body and open or update the PR", () => {
  const flags = [
    { kind: "unexplained", text: "src/a.ts changes code no node explains" },
    { kind: "orphan", text: "docs/b.md › Send changed with no code behind it" },
  ] as Review["flags"];
  const r = { flags } as Review;

  test("it names each open flag to answer, carries your answers so far, and asks for the PR as the treefy skill says", () => {
    const t = prAsk(r, {
      "src/a.ts changes code no node explains": "a helper, its node next",
    });
    expect(t).toContain(
      "- src/a.ts changes code no node explains → a helper, its node next"
    );
    expect(t).toContain("- docs/b.md › Send changed with no code behind it");
    expect(t).not.toContain(
      "docs/b.md › Send changed with no code behind it →"
    );
    expect(t).toMatch(/treefy review --body/);
    expect(t).toMatch(/open or update the PR/i);
    expect(t).toMatch(/treefy skill/);
  });

  test("with every flag answered, it asks for the PR alone; with none, it says so", () => {
    expect(
      prAsk(r, {
        "src/a.ts changes code no node explains": "x",
        "docs/b.md › Send changed with no code behind it": "y",
      })
    ).toMatch(/every flag is answered/i);
    expect(prAsk({ flags: [] } as unknown as Review, {})).toMatch(/no flags/i);
  });
});

describe("explainAsk: the note that asks your agent to explain the code no node explains", () => {
  const flags = (...files: string[]): Pick<Review, "flags"> => ({
    flags: [
      ...files.map((file) => ({
        kind: "unexplained" as const,
        file,
        hunks: [0],
        text: `${file}: 1 hunk no node explains`,
      })),
      {
        kind: "unbacked" as const,
        doc: "docs/a.md",
        node: "0",
        text: "docs/a.md › A: added, with no code change behind it",
      },
    ],
  });

  test("a must-fix that names each file once, sorted, and asks for a node pointed at it or added", () => {
    const ask = explainAsk(flags("src/b.ts", "src/a.ts", "src/b.ts"))!;
    expect(ask.kind).toBe("must-fix");
    expect(ask.text).toMatch(/point a tree doc's node at it, or add the node/i);
    expect(ask.text).toContain("treefy review");
    expect(ask.text.split("\n").filter((l) => l.startsWith("- "))).toEqual([
      "- src/a.ts",
      "- src/b.ts",
    ]);
    expect(ask.text).not.toContain("docs/a.md");
  });

  test("past 20 files, the first 20 and how many more, so it stays a note the server takes", () => {
    const files = Array.from({ length: 23 }, (_, i) => `src/${10 + i}.ts`);
    const lines = explainAsk(flags(...files))!
      .text.split("\n- ")
      .slice(1);
    expect(lines).toEqual([
      ...files.slice(0, 20),
      "and 3 more: `treefy review` lists them",
    ]);
  });

  test("none when every change has a node", () => {
    expect(explainAsk(flags())).toBeUndefined();
  });

  test("asked: the same request, open in this change's notes, is not sent twice; another change's, or one resolved, is no matter", () => {
    const ask = explainAsk(flags("src/a.ts"))!;
    const note = (more: Partial<Note>): Note => ({
      id: "n1",
      session: "s1",
      entry: "branch:x",
      at: {},
      text: ask.text,
      created: "2026-11-30T10:00:00.000Z",
      ...more,
    });
    expect(asked([note({})], "branch:x", ask.text)).toBe(true);
    expect(asked([note({ entry: "branch:y" })], "branch:x", ask.text)).toBe(
      false
    );
    expect(
      asked(
        [note({ resolved: "2026-11-30T11:00:00.000Z" })],
        "branch:x",
        ask.text
      )
    ).toBe(false);
    expect(
      asked(
        [note({})],
        "branch:x",
        explainAsk(flags("src/a.ts", "src/c.ts"))!.text
      )
    ).toBe(false);
  });
});

describe("PR-first: a change is read as its PR, its branch and commits how it's made", () => {
  const entry = (id: string, subject = "a commit"): Entry => ({
    id,
    target: id.startsWith("commit:")
      ? { kind: "commit", rev: id.slice(7) }
      : id.startsWith("worktree:")
        ? { kind: "worktree", path: id.slice(9) }
        : { kind: "branch", name: id.slice(7) },
    label: id.startsWith("branch:") ? id.slice(7) : id,
    subject,
  });
  const ghPr = (
    number: number | undefined,
    head: string,
    state: Pr["state"],
    title = `PR ${number}`
  ): Pr => ({
    id: number ? `pr:${number}` : `branch:${head}`,
    ...(number && { number }),
    title,
    state,
    base: "main",
    head,
    created: "2026-11-30T10:00:00Z",
    additions: 1,
    deletions: 0,
    files: [],
    mentions: [],
    entry: `branch:${head}`,
  });
  const entries = [
    entry("branch:wide", "feat: wider"),
    entry("branch:pour", "feat: pour twice"),
    entry("worktree:/repo/worktrees/wt-x"),
    entry("branch:steep"),
    entry("commit:abc"),
  ];
  const prs = [
    ghPr(9, "pour", "closed"),
    ghPr(12, "pour", "open", "Pour a second cup"),
    ghPr(14, "steep", "draft"),
    ghPr(undefined, "wide", "local", "feat: wider"),
    ghPr(7, "gone", "merged"),
  ];
  const by = prsByEntry(prs);

  test("prsByEntry: each branch here's PR, an open or draft one before a merged or closed, the newest first; a branch with none has none", () => {
    expect(
      Object.fromEntries([...by].map(([e, ps]) => [e, ps.map((p) => p.number)]))
    ).toEqual({
      "branch:pour": [12],
      "branch:steep": [14],
      "branch:gone": [7],
    });
  });

  test("prsByEntry: a branch in several repos has its PR in each, the open ones first, then the repos in their order", () => {
    const several = prsByEntry([
      { ...ghPr(3, "pour", "merged"), repo: "kettle" },
      ghPr(2, "pour", "merged"),
      { ...ghPr(40, "pour", "open"), repo: "kettle" },
      { ...ghPr(5, "pour", "open"), repo: "tray" },
    ]);
    expect(several.get("branch:pour")!.map((p) => [p.repo, p.number])).toEqual([
      ["kettle", 40],
      ["tray", 5],
      [undefined, 2],
    ]);
  });

  test("prsByEntry: a merged or closed PR counts only while its branch here is where it was; moved on, the branch has none", () => {
    const moved = {
      ...ghPr(3, "dev", "merged"),
      sha: "a".repeat(40),
      tip: "b".repeat(40),
    };
    const still = {
      ...ghPr(4, "fix", "closed"),
      sha: "c".repeat(40),
      tip: "c".repeat(40),
    };
    const m = prsByEntry([moved, still]);
    expect(m.has("branch:dev")).toBe(false);
    expect(m.get("branch:fix")?.[0]?.number).toBe(4);
  });

  test("pickerGroups: the PRs first, each once, then the branches and worktrees with none, then the commits; each says when it has none", () => {
    const g = pickerGroups(entries, by);
    expect(
      g.map((x) => [x.title, x.rows.map((r) => r.entry.id), x.empty])
    ).toEqual([
      ["Pull requests", ["branch:pour", "branch:steep"], "No pull request"],
      [
        "Branches and worktrees",
        ["branch:wide", "worktree:/repo/worktrees/wt-x"],
        "No other branch",
      ],
      ["Commits", ["commit:abc"], "No commit"],
    ]);
    expect(g[0]!.rows[0]!.prs[0]!.number).toBe(12);
    expect(
      pickerGroups([entry("commit:abc")], new Map()).map((x) => x.rows.length)
    ).toEqual([0, 0, 1]);
  });

  test("pickerGroups: while gh hasn't answered, the PRs say they're loading and no group says it has none; once it answers, they list", () => {
    const g = pickerGroups(entries, new Map(), true);
    expect(g.map((x) => [x.title, x.empty, x.loading])).toEqual([
      ["Pull requests", "Loading PRs…", true],
      ["Branches and worktrees", "", false],
      ["Commits", "No commit", false],
    ]);
    expect(pickerGroups(entries, by, false)[0]).toMatchObject({
      empty: "No pull request",
      loading: false,
    });
  });

  test("pickerGroups: the branches only origin has, after a sync, after the ones here, with no PR; none given, none listed (ADR-121)", () => {
    const theirs = { ...entry("branch:theirs"), place: "origin" as const };
    const g = pickerGroups(entries, by, false, [theirs]);
    expect(g[1]!.rows.map((r) => [r.entry.id, r.prs])).toEqual([
      ["branch:wide", []],
      ["worktree:/repo/worktrees/wt-x", []],
      ["branch:theirs", []],
    ]);
    expect(pickerGroups([], new Map(), false, [theirs])[1]!.rows).toHaveLength(
      1
    );
    expect(pickerGroups(entries, by)[1]!.rows).toHaveLength(2);
  });

  test("pickerGroups: a branch only origin has with a PR open is among the PRs, after the ones here (ADR-142)", () => {
    const theirs = { ...entry("branch:theirs"), place: "origin" as const };
    const open = {
      ...ghPr(20, "theirs", "open"),
      entry: undefined,
      origin: true as const,
    };
    const g = pickerGroups(entries, prsByEntry([...prs, open]), false, [
      theirs,
    ]);
    expect(g[0]!.rows.map((r) => [r.entry.id, r.prs[0]!.number])).toEqual([
      ["branch:pour", 12],
      ["branch:steep", 14],
      ["branch:theirs", 20],
    ]);
    expect(g[1]!.rows.map((r) => r.entry.id)).not.toContain("branch:theirs");
  });

  test("remotesOf: the branches only origin has, and each open PR's the list leaves out, with its repos; none that's here", () => {
    const listed = { ...entry("branch:new"), place: "origin" as const };
    const away = (n: number, head: string, repo?: string) => ({
      ...ghPr(n, head, "open"),
      entry: undefined,
      origin: true as const,
      ...(repo && { repo }),
    });
    const got = remotesOf({ entries, remote: [listed] }, [
      away(21, "new", "tray"),
      away(22, "old", "kettle"),
      away(23, "old", "tray"),
      away(24, "pour", "tray"),
      ghPr(7, "gone", "merged"),
    ]);
    expect(got.map((e) => [e.id, e.place, e.repos])).toEqual([
      ["branch:new", "origin", undefined],
      ["branch:old", "origin", ["kettle", "tray"]],
    ]);
  });

  test("placeMark: a branch's place, small: here alone, origin alone, or both, with how far ahead and behind when they differ; none for a worktree or a commit (ADR-121)", () => {
    const b = entry("branch:x");
    expect(placeMark({ ...b, place: "local" })).toEqual({
      text: "local",
      title: "Here only: not on origin",
    });
    expect(placeMark({ ...b, place: "origin" })).toEqual({
      text: "origin",
      title: "On origin only: reviewed as origin has it, nothing checked out",
    });
    expect(placeMark({ ...b, place: "both" })).toEqual({
      text: "both",
      title: "Here and on origin, the same",
    });
    expect(placeMark({ ...b, place: "both", ahead: 2, behind: 1 })).toEqual({
      text: "both ↑2 ↓1",
      title: "Here and on origin: 2 commits ahead of origin's, 1 behind",
    });
    expect(placeMark({ ...b, place: "both", behind: 3 })?.text).toBe("both ↓3");
    expect(placeMark({ ...b, place: "both", ahead: 1 })?.title).toBe(
      "Here and on origin: 1 commit ahead of origin's"
    );
    expect(placeMark(entry("commit:abc"))).toBeUndefined();
    expect(placeMark(b)).toBeUndefined();
  });

  test("pickerGroups: a worktree whose branch has a PR is listed under that PR, right after its branch, not on its own", () => {
    const wt = entry("worktree:/repo/worktrees/wt-pour");
    const list = [
      { ...entry("branch:pour"), worktree: "/repo/worktrees/wt-pour" },
      entry("branch:wide"),
      entry("branch:steep"),
      wt,
      entry("worktree:/repo/worktrees/wt-x"),
    ];
    const g = pickerGroups(list, by);
    expect(g[0]!.rows.map((r) => [r.entry.id, r.prs[0]!.number])).toEqual([
      ["branch:pour", 12],
      ["worktree:/repo/worktrees/wt-pour", 12],
      ["branch:steep", 14],
    ]);
    expect(g[1]!.rows.map((r) => r.entry.id)).toEqual([
      "branch:wide",
      "worktree:/repo/worktrees/wt-x",
    ]);
    expect(withWorktrees(list, by).get(wt.id)?.[0]!.number).toBe(12);
    // A worktree whose branch has no PR has none
    expect(
      withWorktrees(
        [{ ...entry("branch:wide"), worktree: "/w" }, entry("worktree:/w")],
        by
      ).has("worktree:/w")
    ).toBe(false);
  });

  test("changesOf: the box and the Wizard list the changes as the picker does, the PRs first, then branches and worktrees, then commits", () => {
    expect(changesOf(entries, by).map((r) => r.entry.id)).toEqual([
      "branch:pour",
      "branch:steep",
      "branch:wide",
      "worktree:/repo/worktrees/wt-x",
      "commit:abc",
    ]);
  });

  test("viewOn: the PRs tab opens on the PR of the change open, a worktree's its branch's; Review and the Wizard on the lead change", () => {
    const list = [
      ...entries,
      { ...entry("branch:steep"), worktree: "/repo/wt-steep" },
      entry("worktree:/repo/wt-steep"),
    ];
    expect(viewOn("prs", list, by, "branch:pour")).toEqual({
      view: "prs",
      entry: "branch:pour",
      pr: "pr:12",
    });
    expect(viewOn("prs", list, by, "worktree:/repo/wt-steep").pr).toBe("pr:14");
    // A change with no PR, or none open: the atlas as it was
    expect(viewOn("prs", list, by, "branch:wide")).toEqual({
      view: "prs",
      entry: "branch:wide",
    });
    expect(viewOn("prs", list, by)).toEqual({ view: "prs" });
    // One in a repo inside, by the id that names that repo
    expect(
      viewOn(
        "prs",
        list,
        prsByEntry([
          { ...ghPr(12, "pour", "open"), id: "pr:kettle:12", repo: "kettle" },
        ]),
        "branch:pour"
      ).pr
    ).toBe("pr:kettle:12");
    expect(viewOn("review", list, by)).toEqual({
      view: "review",
      entry: "branch:pour",
    });
    expect(viewOn("files", list, by)).toEqual({ view: "files" });
    // Diff, a plain review, picks its change as Review does
    expect(viewOn("diff", list, by)).toEqual({
      view: "diff",
      entry: "branch:pour",
    });
    expect(viewOn("diff", list, by, "branch:wide")).toEqual({
      view: "diff",
      entry: "branch:wide",
    });
  });

  test("titleOf: a PR's number and title, its branch and the branch it merges into beneath; else the branch and its newest commit's subject", () => {
    expect(titleOf(entries[1]!, by.get("branch:pour"))).toEqual({
      title: "#12 Pour a second cup",
      sub: "pour → main",
    });
    expect(titleOf(entries[0]!)).toEqual({
      title: "wide",
      sub: "feat: wider",
    });
  });

  test("titleOf: in a workspace, the repo it's in; a branch with PRs in several, its first one's title and each one's repo and number", () => {
    const kettle = { ...ghPr(3, "pour", "open", "Boil"), repo: "parts/kettle" };
    expect(titleOf(entries[1]!, [kettle], ["kettle"])).toEqual({
      title: "#3 Boil",
      sub: "kettle · pour → main",
    });
    expect(
      titleOf(
        entries[1]!,
        [kettle, { ...ghPr(9, "pour", "open"), repo: "tray" }],
        ["kettle", "tray"]
      )
    ).toEqual({ title: "Boil", sub: "kettle #3 · tray #9 · pour" });
    expect(titleOf(entries[0]!, [], ["kettle", "tray"])).toEqual({
      title: "wide",
      sub: "kettle, tray · feat: wider",
    });
  });

  test("leadEntry: Review opens on the first change with an open or draft PR, else the first branch or worktree, else the first", () => {
    expect(leadEntry(entries, by)?.id).toBe("branch:pour");
    expect(leadEntry(entries, new Map())?.id).toBe("branch:wide");
    expect(leadEntry([entry("commit:abc")], new Map())?.id).toBe("commit:abc");
  });

  test("leadEntry passes over a branch no longer anyone's turn, as the inbox does, unless its PR is open or its worktree has changes", () => {
    const old = { ...entry("branch:old"), stale: "idle" as const };
    const commit = entry("commit:abc");
    expect(leadEntry([old, entry("branch:wide"), commit], new Map())?.id).toBe(
      "branch:wide"
    );
    expect(leadEntry([old, commit], new Map())?.id).toBe("commit:abc");
    // Nothing else to offer: none, so Overview offers no review
    expect(leadEntry([old], new Map())).toBeUndefined();
    // Its PR open, or uncommitted changes in its worktree: still the lead
    expect(
      leadEntry(
        [old, commit],
        prsByEntry([{ ...ghPr(3, "old", "open"), repo: "kettle" }])
      )?.id
    ).toBe("branch:old");
    const busy = { ...old, worktree: "/repo/worktrees/wt-old" };
    expect(
      leadEntry(
        [busy, entry("worktree:/repo/worktrees/wt-old"), commit],
        new Map()
      )?.id
    ).toBe("branch:old");
  });
});

test("the bell tells you in the app alone: the browser is never asked for the OS's notifications, nor sent one", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  for (const dir of ["modules", "shared"]) {
    const at = join(import.meta.dirname, "..", dir);
    for (const f of readdirSync(at, {
      recursive: true,
      encoding: "utf-8",
    }).filter((x) => /\.tsx?$/.test(x) && !x.includes(".test."))) {
      expect(readFileSync(join(at, f), "utf-8"), f).not.toMatch(
        /\bNotification\b/
      );
    }
  }
});

describe("standingOf: how merging a PR stands, as each mention of it shows", () => {
  const sent = (more: Partial<Pr> = {}): Pr => ({
    id: "pr:7",
    number: 7,
    title: "An empty batch is no longer sent",
    state: "open",
    base: "main",
    head: "wt/send",
    created: "2026-12-20T10:00:00Z",
    additions: 1,
    deletions: 0,
    files: [],
    mentions: [],
    ...more,
  });
  const checks = (state: "pass" | "fail" | "pending") => ({
    state,
    pass: 1,
    fail: 0,
    pending: 0,
    failing: [],
  });

  test("an open one by what GitHub says of merging it, and what holds it", () => {
    const of = (more: Partial<Pr>) => {
      const { tone, words } = standingOf(sent(more));
      return `${tone}: ${words}`;
    };
    expect(of({})).toBe("ok: open");
    expect(of({ merge: "ready" })).toBe("ok: open, ready to merge");
    expect(of({ merge: "behind" })).toBe("wait: open, behind main");
    expect(of({ merge: "conflicts" })).toBe("bad: open, conflicts with main");
    const held = "wait: open, can't merge yet:";
    expect(of({ merge: "blocked" })).toBe(`${held} GitHub holds it`);
    expect(of({ merge: "blocked", checks: checks("fail") })).toBe(
      `${held} a check fails`
    );
    expect(of({ merge: "blocked", checks: checks("pending") })).toBe(
      `${held} its checks are running`
    );
    expect(of({ merge: "blocked", review: "required" })).toBe(
      `${held} it waits for a review`
    );
    expect(of({ merge: "blocked", review: "changes" })).toBe(
      `${held} changes are requested`
    );
  });

  test("a conflict git finds here with its base counts before GitHub's word; one with another branch doesn't", () => {
    const files = ["src/job.ts"];
    expect(
      standingOf(sent({ merge: "ready", conflicts: [{ with: "main", files }] }))
        .tone
    ).toBe("bad");
    expect(
      standingOf(sent({ merge: "ready", conflicts: [{ with: "wt/x", files }] }))
        .tone
    ).toBe("ok");
  });

  test("a draft, one merged or closed, and a branch with no PR yet", () => {
    expect(standingOf(sent({ state: "draft", merge: "blocked" }))).toEqual({
      tone: "draft",
      words: "a draft, not ready to merge",
    });
    expect(standingOf(sent({ state: "draft", merge: "conflicts" })).tone).toBe(
      "bad"
    );
    // Merged is merged, whatever GitHub last said of merging it
    const now = new Date().toISOString();
    expect(
      standingOf(sent({ state: "merged", merge: "conflicts", closed: now }))
    ).toEqual({ tone: "merged", words: "merged just now" });
    expect(standingOf(sent({ state: "closed", closed: now })).words).toBe(
      "closed just now, not merged"
    );
    expect(standingOf(sent({ state: "local", number: undefined })).words).toBe(
      "no PR yet"
    );
  });

  test("a tree's pr# is the PR of that number, on the branch it names; none where two repos have it", () => {
    const was = store.name.value;
    store.name.value = "ws";
    const g = (repo: string, prs: Pr[]) => ({
      base: "main",
      prs,
      repo,
      source: "github" as const,
    });
    inside.value = {
      at: "ws",
      graphs: [
        g("app", [sent({ id: "pr:app:7", repo: "app" })]),
        g("web", [
          sent({ id: "pr:web:7", repo: "web", head: "wt/bell" }),
          sent({ id: "pr:web:9", number: 9, repo: "web" }),
        ]),
      ],
    } as typeof inside.value;
    expect(prCalled("pr#9")?.id).toBe("pr:web:9");
    expect(prCalled("pr#7")).toBeUndefined();
    expect(prCalled("pr#7@wt/bell")?.id).toBe("pr:web:7");
    expect(prCalled("pr#9@wt/gone")).toBeUndefined();
    expect(prCalled("branch#wt/bell")).toBeUndefined();
    inside.value = undefined;
    store.name.value = was;
  });
});
