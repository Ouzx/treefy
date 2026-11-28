import type { Review } from "@treefy/core";
import { describe, expect, test } from "vitest";

import type { Note } from "../types";
import { revOf, turnOf } from "./turns";

const note = (id: string, more: Partial<Note> = {}): Note => ({
  id,
  session: "s1",
  entry: "branch:wt/x",
  at: {},
  text: id,
  created: "2026-11-28T10:00:00.000Z",
  ...more,
});
const T = (h: number) => `2026-11-28T${String(h).padStart(2, "0")}:00:00.000Z`;

describe("revOf: the revision a change is at", () => {
  test("a branch's or a commit's head commits; a worktree's, a hash of what it changed, new as soon as it changes", () => {
    const r = (
      kind: "branch" | "worktree",
      heads: string[],
      line = "+a"
    ): Review => ({
      target: kind === "branch" ? { kind, name: "x" } : { kind, path: "/w" },
      repos: heads.map((head, i) => ({
        path: i ? `lib${i}` : "",
        base: "b",
        head,
      })),
      docs: [],
      files: [
        {
          path: "a.ts",
          status: "modified",
          hunks: [
            {
              old: 1,
              oldLines: 0,
              new: 1,
              newLines: 1,
              context: "",
              lines: [line],
            },
          ],
        },
      ],
      links: [],
      flags: [],
    });
    expect(revOf(r("branch", ["abc", "def"]))).toBe("abc,def");
    expect(revOf(r("worktree", [""]))).toMatch(/^w:/);
    expect(revOf(r("worktree", [""]))).toBe(revOf(r("worktree", [""])));
    expect(revOf(r("worktree", [""]))).not.toBe(
      revOf(r("worktree", [""], "+b"))
    );
  });
});

describe("turnOf: what state a change is in, and whose turn it is", () => {
  test("never looked at: your turn", () => {
    expect(turnOf({ rev: "r1", notes: [] })).toEqual({
      turn: "yours",
      why: "not reviewed yet",
    });
  });

  test("a must-fix open: changes requested, the agent's turn, until it commits or answers", () => {
    const notes = [
      note("n1", { kind: "must-fix" }),
      note("n2", { kind: "must-fix" }),
      note("n3", { kind: "question" }),
    ];
    expect(
      turnOf({ rev: "r1", notes, seen: { rev: "r1", at: T(11) } })
    ).toEqual({ state: "changes", turn: "agent", why: "2 must-fixes open" });
    expect(
      turnOf({ rev: "r2", notes, seen: { rev: "r1", at: T(11) } })
    ).toEqual({
      state: "changes",
      turn: "yours",
      why: "new changes since you looked",
    });
    const answered = [
      note("n1", { kind: "must-fix", resolved: T(12), reply: "Done." }),
      notes[1]!,
    ];
    expect(
      turnOf({ rev: "r1", notes: answered, seen: { rev: "r1", at: T(11) } })
    ).toEqual({
      state: "changes",
      turn: "yours",
      why: "1 answer since you looked",
    });
  });

  test("approved when you say so, at the revision you approved; changes after it make it your turn again", () => {
    const verdict = { kind: "approved" as const, rev: "r1", at: T(11) };
    expect(
      turnOf({ rev: "r1", notes: [], seen: { rev: "r1", at: T(11) }, verdict })
    ).toEqual({ state: "approved", turn: "done", why: "approved" });
    expect(
      turnOf({ rev: "r2", notes: [], seen: { rev: "r1", at: T(11) }, verdict })
    ).toEqual({ turn: "yours", why: "new changes since you looked" });
    // A must-fix open outweighs an approval
    expect(
      turnOf({
        rev: "r1",
        notes: [note("n1", { kind: "must-fix" })],
        seen: { rev: "r1", at: T(11) },
        verdict,
      }).state
    ).toBe("changes");
  });

  test("changes requested with no must-fix open stays so until you approve; the agent's turn", () => {
    expect(
      turnOf({
        rev: "r1",
        notes: [],
        seen: { rev: "r1", at: T(11) },
        verdict: { kind: "changes", rev: "r1", at: T(11) },
      })
    ).toEqual({ state: "changes", turn: "agent", why: "changes requested" });
  });

  test("looked at, nothing new, nothing asked: still yours to finish", () => {
    expect(
      turnOf({ rev: "r1", notes: [], seen: { rev: "r1", at: T(11) } })
    ).toEqual({ turn: "yours", why: "waiting on your review" });
  });
});
