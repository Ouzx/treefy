import { describe, expect, test } from "vitest";

import type { Entry, Lane, Note, Pr } from "../types";
import {
  benched,
  echoes,
  groupOf,
  laneEntry,
  OVERVIEW,
  LATELY,
  rowsOf,
  sortOf,
  turnFor,
  WRITING,
} from "./inbox";
import type { Change } from "./inbox";

const NOW = Date.parse("2026-11-28T12:00:00.000Z");
const before = (ms: number) => new Date(NOW - ms).toISOString();
const HOUR = 3_600_000;
const pr = (id: string, more: Partial<Pr> = {}): Pr => ({
  id,
  number: Number(id.slice(3)) || undefined,
  title: id,
  state: "open",
  base: "main",
  head: id,
  created: before(5 * HOUR),
  additions: 1,
  deletions: 0,
  files: [],
  mentions: [],
  ...more,
});
const note = (id: string, more: Partial<Note> = {}): Note => ({
  id,
  session: "s1",
  entry: "branch:wt/x",
  at: {},
  text: id,
  created: before(3 * HOUR),
  ...more,
});
const pass = {
  state: "pass" as const,
  pass: 2,
  fail: 0,
  pending: 0,
  failing: [],
};
/** A branch here, settled an hour ago, never looked at; more as given. */
const branch = (more: Partial<Change> = {}): Change => ({
  kind: "branch",
  rev: "r2",
  date: before(HOUR),
  ...more,
});
const sort = (c: Change) => sortOf(c, NOW);

describe("sortOf: the inbox section a change sits in, why in a few words, and what to do next", () => {
  test("your turn: a change that settled and was never looked at, or one new since you looked", () => {
    expect(sort(branch())).toEqual({
      section: "yours",
      why: "not reviewed yet",
      next: "review",
    });
    expect(sort(branch({ seen: { rev: "r1", at: before(2 * HOUR) } }))).toEqual(
      { section: "yours", why: "new changes since you looked", next: "review" }
    );
    const answered = note("n1", {
      kind: "must-fix",
      resolved: before(HOUR / 2),
      reply: "Done.",
    });
    expect(
      sort(
        branch({ seen: { rev: "r2", at: before(2 * HOUR) }, notes: [answered] })
      )
    ).toEqual({
      section: "yours",
      why: "1 answer since you looked",
      next: "review",
    });
    // Its review not read yet: what can be told without it
    expect(sort(branch({ rev: undefined }))).toEqual({
      section: "yours",
      why: "not reviewed yet",
      next: "review",
    });
  });

  test("in progress: still being written, with no verdict: a commit in the last few minutes, or uncommitted changes", () => {
    expect(sort(branch({ date: before(WRITING - 60_000) }))).toEqual({
      section: "writing",
      why: "committed in the last few minutes",
      next: "review",
    });
    expect(sort(branch({ date: before(WRITING + 60_000) }))?.section).toBe(
      "yours"
    );
    expect(sort(branch({ dirty: true }))).toEqual({
      section: "writing",
      why: "uncommitted changes in its worktree",
      next: "review",
    });
    expect(sort({ kind: "worktree", rev: "w:1" })).toEqual({
      section: "writing",
      why: "uncommitted changes",
      next: "review",
    });
    expect(sort(branch({ pr: pr("pr:4", { state: "draft" }) }))).toEqual({
      section: "writing",
      why: "a draft PR",
      next: "review",
    });
    // A verdict given, or the revision looked at as it is: new commits are yours to look at, not still being written
    expect(
      sort(
        branch({
          date: before(60_000),
          seen: { rev: "r1", at: before(HOUR) },
          verdict: { kind: "approved", rev: "r1", at: before(HOUR) },
        })
      )
    ).toEqual({
      section: "yours",
      why: "new changes since you looked",
      next: "review",
    });
    expect(
      sort(branch({ dirty: true, seen: { rev: "r2", at: before(60_000) } }))
    ).toEqual({
      section: "yours",
      why: "waiting on your review",
      next: "review",
    });
  });

  test("the agent's turn: a must-fix open or changes requested here; on GitHub, for a PR not reviewed here", () => {
    const seen = { rev: "r2", at: before(HOUR / 2) };
    expect(
      sort(branch({ seen, notes: [note("n1", { kind: "must-fix" })] }))
    ).toEqual({ section: "agent", why: "1 must-fix open", next: "review" });
    expect(
      sort(
        branch({ seen, verdict: { kind: "changes", rev: "r2", at: seen.at } })
      )
    ).toEqual({ section: "agent", why: "changes requested", next: "review" });
    expect(sort({ kind: "pr", pr: pr("pr:9", { review: "changes" }) })).toEqual(
      { section: "agent", why: "changes requested on GitHub", next: "checkout" }
    );
    // New commits since you asked: yours again, even while the agent is still at it
    expect(
      sort(
        branch({
          date: before(60_000),
          seen: { rev: "r1", at: before(HOUR) },
          notes: [note("n1", { kind: "must-fix" })],
        })
      )
    ).toEqual({
      section: "yours",
      why: "new changes since you looked",
      next: "review",
    });
  });

  test("ready to merge: approved here or on GitHub, or every change reviewed, its checks green or running", () => {
    const seen = { rev: "r2", at: before(HOUR / 2) };
    const approved = { kind: "approved" as const, rev: "r2", at: seen.at };
    const open = pr("pr:7", { sha: "a".repeat(40), checks: pass });
    const head = open.sha;
    expect(sort(branch({ seen, verdict: approved, pr: open, head }))).toEqual({
      section: "merge",
      why: "approved, checks passing",
      next: "merge",
    });
    // Marks and an approval here are for the head this review read: GitHub's other head, pushed from elsewhere or not read again, isn't merged on them
    for (const other of [undefined, "b".repeat(40)]) {
      expect(
        sort(
          branch({
            seen,
            verdict: approved,
            marked: true,
            pr: open,
            ...(other && { head: other }),
          })
        )
      ).toEqual({
        section: "merge",
        why: "approved, checks passing, GitHub's head isn't the one reviewed here",
        next: "review",
      });
    }
    expect(
      sort(
        branch({
          seen,
          pr: { ...open, review: "approved" },
          head: "b".repeat(40),
        })
      )
    ).toEqual({
      section: "merge",
      why: "approved on GitHub, checks passing",
      next: "merge",
    });
    expect(sort(branch({ seen, marked: true }))).toEqual({
      section: "merge",
      why: "every change reviewed, no PR yet",
      next: "review",
    });
    expect(
      sort({
        kind: "pr",
        pr: {
          ...open,
          review: "approved",
          checks: { ...pass, state: "pending", pending: 1 },
        },
      })
    ).toEqual({
      section: "merge",
      why: "approved on GitHub, checks running",
      next: "merge",
    });
    expect(
      sort(
        branch({
          seen,
          verdict: approved,
          pr: { ...open, auto: "squash" },
          head,
        })
      )
    ).toEqual({
      section: "merge",
      why: "approved, checks passing; auto-merge on",
    });
    expect(
      sort({ kind: "worktree", rev: "r2", seen, verdict: approved })
    ).toEqual({
      section: "merge",
      why: "approved, not committed yet",
      next: "review",
    });
    // What blocks the merge is the agent's to fix
    expect(
      sort(
        branch({
          seen,
          verdict: approved,
          pr: {
            ...open,
            checks: {
              ...pass,
              state: "fail",
              fail: 1,
              failing: [{ name: "lint" }],
            },
          },
        })
      )
    ).toEqual({
      section: "agent",
      why: "approved, but its checks fail",
      next: "review",
    });
    expect(
      sort(
        branch({ seen, verdict: approved, pr: { ...open, merge: "conflicts" } })
      )
    ).toEqual({
      section: "agent",
      why: "approved, but it conflicts with main",
      next: "review",
    });
    // A must-fix open outweighs every change marked, and GitHub's approval
    expect(
      sort(
        branch({
          seen,
          marked: true,
          pr: { ...open, review: "approved" },
          notes: [note("n1", { kind: "must-fix" })],
        })
      )?.section
    ).toBe("agent");
  });

  test("merged lately: clean-up offered while its branch is here; else a week, then it's gone", () => {
    const merged = pr("pr:3", {
      state: "merged",
      closed: before(10 * 24 * HOUR),
      entry: "branch:pr:3",
      tip: "c1",
      sha: "c1",
    });
    expect(sort({ kind: "pr", pr: merged })).toEqual({
      section: "merged",
      why: "merged; its branch is still here",
      next: "cleanup",
    });
    expect(
      sort({ kind: "pr", pr: { ...merged, worktree: "worktrees/x" } })
    ).toEqual({
      section: "merged",
      why: "merged; its branch and worktree are still here",
      next: "cleanup",
    });
    // A branch other PRs merge into (a release PR from dev, a back-merge from main) is never offered for clean-up
    expect(sort({ kind: "pr", pr: merged, into: true })).toEqual({
      section: "merged",
      why: "merged; other PRs merge into its branch, which stays",
    });
    const gone = { ...merged, entry: undefined, tip: undefined };
    expect(
      sort({ kind: "pr", pr: { ...gone, closed: before(LATELY - HOUR) } })
    ).toEqual({ section: "merged", why: "merged" });
    expect(sort({ kind: "pr", pr: gone })).toBeUndefined();
    // A branch that moved on past what merged is work again, its merged PR no longer its
    expect(sort(branch({ pr: { ...merged, tip: "c2" } }))).toEqual({
      section: "yours",
      why: "not reviewed yet",
      next: "review",
    });
  });

  test("benched: the one rule for a branch no longer anyone's turn, which the inbox and G both follow", () => {
    const open = { state: "open" } as Pr;
    const draft = { state: "draft" } as Pr;
    const merged = { state: "merged" } as Pr;
    expect(benched({})).toBe(false);
    expect(benched({ stale: "idle" })).toBe(true);
    expect(benched({ stale: "idle", pr: merged })).toBe(true);
    // An open or draft PR, or uncommitted changes in its worktree, keep it someone's turn
    expect(benched({ stale: "idle", pr: open })).toBe(false);
    expect(benched({ stale: "gone", pr: draft })).toBe(false);
    expect(benched({ stale: "merged", dirty: true })).toBe(false);
  });

  test("a branch no longer anyone's turn (in main already, gone on origin, idle) sits in no section, unless an open PR or its worktree says otherwise", () => {
    for (const stale of ["merged", "gone", "idle"] as const) {
      expect(sort(branch({ stale }))).toBeUndefined();
      // A branch with no PR on GitHub has the atlas's own, as a branch with no PR yet
      expect(
        sort(branch({ stale, pr: pr("branch:wt/x", { state: "local" }) }))
      ).toBeUndefined();
    }
    expect(sort(branch({ stale: "idle", pr: pr("pr:4") }))).toEqual({
      section: "yours",
      why: "not reviewed yet",
      next: "review",
    });
    expect(sort(branch({ stale: "idle", dirty: true }))?.section).toBe(
      "writing"
    );
    // Its PR merged and its branch still where it was: merged lately, its clean-up offered
    const merged = pr("pr:3", {
      state: "merged",
      entry: "branch:pr:3",
      tip: "c1",
      sha: "c1",
    });
    expect(sort(branch({ stale: "gone", pr: merged }))).toEqual({
      section: "merged",
      why: "merged; its branch is still here",
      next: "cleanup",
    });
  });

  test("a PR whose branch isn't here: yours when it's open, in progress as a draft, none once closed", () => {
    expect(sort({ kind: "pr", pr: pr("pr:8") })).toEqual({
      section: "yours",
      why: "its branch isn't here",
      next: "checkout",
    });
    expect(sort({ kind: "pr", pr: pr("pr:8"), news: true })).toEqual({
      section: "yours",
      why: "changed since you looked",
      next: "checkout",
    });
    expect(
      sort({ kind: "pr", pr: pr("pr:8", { review: "required" }) })?.why
    ).toBe("review required");
    expect(sort({ kind: "pr", pr: pr("pr:8", { state: "draft" }) })).toEqual({
      section: "writing",
      why: "a draft PR",
      next: "checkout",
    });
    expect(
      sort({ kind: "pr", pr: pr("pr:8", { state: "closed" }) })
    ).toBeUndefined();
    // Its branch here, with no change of its own left: its review opens
    expect(
      sort({ kind: "pr", pr: pr("pr:8", { entry: "branch:pr:8" }) })
    ).toEqual({
      section: "yours",
      why: "no change of its own here",
      next: "review",
    });
  });
});

describe("rowsOf: every branch, worktree and PR, once each", () => {
  const entry = (id: string, more: Partial<Entry> = {}): Entry => ({
    id,
    target: id.startsWith("worktree:")
      ? { kind: "worktree", path: id.slice(9) }
      : id.startsWith("commit:")
        ? { kind: "commit", rev: id.slice(7) }
        : { kind: "branch", name: id.slice(7) },
    label: id,
    ...more,
  });

  test("a branch or worktree here is a row, with its branch's PR, an open one before a merged one; a commit is none", () => {
    const entries = [
      entry("branch:a", { worktree: "/w/a" }),
      entry("branch:b"),
      entry("worktree:/w/a"),
      entry("commit:abc"),
    ];
    const prs = [
      pr("pr:1", { head: "a", state: "merged", entry: "branch:a" }),
      pr("pr:5", { head: "a", entry: "branch:a" }),
      pr("branch:b", {
        number: undefined,
        state: "local",
        head: "b",
        entry: "branch:b",
      }),
    ];
    const rows = rowsOf(entries, prs);
    expect(rows.map((r) => [r.id, r.pr?.id, !!r.dirty])).toEqual([
      ["branch:a", "pr:5", true],
      ["branch:b", "branch:b", false],
      ["worktree:/w/a", undefined, false],
    ]);
  });

  test("a PR whose branch isn't here, or is with no change of its own left, is a row of its own", () => {
    const prs = [
      pr("pr:2", { head: "far" }),
      pr("pr:3", { head: "done", state: "merged", entry: "branch:done" }),
      pr("pr:4", { head: "a", entry: "branch:a" }),
      pr("branch:c", {
        number: undefined,
        state: "local",
        head: "c",
        entry: "branch:c",
      }),
    ];
    expect(
      rowsOf([entry("branch:a")], prs).map((r) => [r.id, r.pr?.id])
    ).toEqual([
      ["branch:a", "pr:4"],
      ["pr:2", "pr:2"],
      ["pr:3", "pr:3"],
    ]);
  });
});

describe("groupOf: the sections in order, the empty ones left out, each newest first", () => {
  test("in the order Overview shows them; a row with no date, a live worktree, first", () => {
    const at = (
      id: string,
      section: "yours" | "writing" | "merged",
      date?: string
    ) => ({ id, sorted: { section, why: "" }, date });
    const got = groupOf([
      at("a", "yours", before(3 * HOUR)),
      at("m", "merged", before(HOUR)),
      at("b", "yours", before(HOUR)),
      at("w", "writing"),
      at("c", "writing", before(60_000)),
    ]);
    expect(got.map(([s, rows]) => [s, rows.map((r) => r.id)])).toEqual([
      ["yours", ["b", "a"]],
      ["writing", ["w", "c"]],
      ["merged", ["m"]],
    ]);
  });
});

describe("laneEntry: the change a lane of where work stands opens, and whose section it shows", () => {
  const lane = (more: Partial<Lane> = {}): Lane => ({
    name: "feat-b",
    tip: {
      rev: "c1",
      short: "c1",
      subject: "b",
      author: "a",
      date: before(HOUR),
    },
    fork: "c0",
    at: 0,
    ahead: 2,
    behind: 0,
    ...more,
  });
  const dirty = new Set(["/repo/worktrees/wt-b"]);

  test("its branch's, ahead of the base; its worktree's when only uncommitted changes there show it, as a fresh agent's worktree has", () => {
    expect(laneEntry(lane(), dirty)).toBe("branch:feat-b");
    expect(laneEntry(lane({ worktree: "/repo/worktrees/wt-b" }), dirty)).toBe(
      "branch:feat-b"
    );
    expect(
      laneEntry(lane({ ahead: 0, worktree: "/repo/worktrees/wt-b" }), dirty)
    ).toBe("worktree:/repo/worktrees/wt-b");
    expect(
      laneEntry(lane({ ahead: 0, worktree: "/repo/worktrees/wt-c" }), dirty)
    ).toBe("branch:feat-b");
  });
});

describe("OVERVIEW: what's next, in the order Overview shows it", () => {
  test("the sections waiting on someone first, Your turn at the top; then where work stands; then merged lately", () => {
    expect(OVERVIEW).toEqual([
      "yours",
      "agent",
      "merge",
      "writing",
      "lanes",
      "merged",
    ]);
  });
});

describe("rowsOf and a branch that moved past its PR", () => {
  test("a merged or closed PR is a branch's only while the branch is where it was; moved on, its row is the branch's alone", () => {
    const e: Entry = {
      id: "branch:dev",
      target: { kind: "branch", name: "dev" },
      label: "dev",
    };
    const merged = (tip: string): Pr => ({
      id: "pr:3",
      number: 3,
      title: "PR 3",
      state: "merged",
      base: "main",
      head: "dev",
      created: "2026-11-30T10:00:00Z",
      additions: 1,
      deletions: 0,
      files: [],
      mentions: [],
      entry: "branch:dev",
      sha: "a".repeat(40),
      tip,
    });
    expect(rowsOf([e], [merged("a".repeat(40))])[0]!.pr?.number).toBe(3);
    expect(rowsOf([e], [merged("b".repeat(40))])[0]!.pr).toBeUndefined();
  });
});

describe("turnFor: whose turn a change is, as the app says it", () => {
  test("a commit already in the integration branch is no one's to review: done, in it already", () => {
    const x = { rev: "c1", notes: [] };
    expect(turnFor({ integrated: "main" }, x)).toEqual({
      turn: "done",
      why: "already in main",
    });
    expect(turnFor({}, x)).toEqual({ turn: "yours", why: "not reviewed yet" });
    // Changes asked for on it, as on main's own commits pushed straight there, or a must-fix open: the agent's, as anywhere
    const main = { integrated: "main" };
    expect(
      turnFor(main, {
        ...x,
        verdict: { kind: "changes", rev: "c1", at: before(HOUR) },
      })
    ).toEqual({ state: "changes", turn: "yours", why: "not reviewed yet" });
    expect(
      turnFor(main, {
        ...x,
        notes: [note("n1", { entry: "commit:c1", kind: "must-fix" })],
        seen: { rev: "c1", at: before(HOUR) },
      })
    ).toEqual({ state: "changes", turn: "agent", why: "1 must-fix open" });
    expect(
      turnFor(main, {
        ...x,
        verdict: { kind: "approved", rev: "c1", at: before(HOUR) },
        seen: { rev: "c1", at: before(HOUR) },
      })
    ).toEqual({ state: "approved", turn: "done", why: "approved" });
    expect(turnFor(undefined, x)).toEqual({
      turn: "yours",
      why: "not reviewed yet",
    });
  });
});

describe("echoes: a row's why that only says what its section's title does", () => {
  test("waiting on your review under Your turn, merged under Merged lately; any why that says more stays", () => {
    expect(echoes({ section: "yours", why: "waiting on your review" })).toBe(
      true
    );
    expect(echoes({ section: "merged", why: "merged" })).toBe(true);
    for (const [section, why] of [
      ["yours", "new changes since you looked"],
      ["yours", "not reviewed yet"],
      ["yours", "changed since you looked"],
      ["agent", "1 must-fix open"],
      ["merged", "merged; its branch is still here"],
      ["writing", "a draft PR"],
    ] as const) {
      expect(echoes({ section, why })).toBe(false);
    }
  });
});
