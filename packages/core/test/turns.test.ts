import { describe, expect, test } from "vitest";

import type { Review, ReviewNote as Note } from "../src";
import { heldAt, review, revOf, turnOf } from "../src";
import { branch, commit, cost, git, io, repo, write } from "./fixture";
import { base, doc, NODES, SEND } from "./review-helpers";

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
  test("a branch's or a commit's head commits, each with the one it's compared with; a worktree's, a hash of what it changed, new as soon as it changes", () => {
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
    expect(revOf(r("branch", ["abc", "def"]))).toBe("abc@b,def@b");
    expect(revOf(r("worktree", [""]))).toMatch(/^w:/);
    expect(revOf(r("worktree", [""]))).toBe(revOf(r("worktree", [""])));
    expect(revOf(r("worktree", [""]))).not.toBe(
      revOf(r("worktree", [""], "+b"))
    );
  });

  test("what you said of a branch holds as main goes on, and once it's merged; not once it's compared with another base, as its lines are others", async () => {
    const dir = base();
    branch(dir, "wt/parent", { "src/parent.ts": "export const a = 1\n" });
    git(dir, "checkout", "-qb", "wt/child", "wt/parent");
    commit(dir, { "src/child.ts": "export const b = 1\n" });
    git(dir, "checkout", "-q", "main");
    const at = async (into?: string) =>
      revOf(
        await review(io, dir, {
          kind: "branch",
          name: "wt/child",
          ...(into && { bases: { "": into } }),
        })
      );
    const stacked = await at("wt/parent");
    commit(dir, { "src/other.ts": "export const c = 1\n" });
    expect(await at("wt/parent")).toBe(stacked);
    const onMain = await at();
    expect(heldAt(stacked, onMain)).toBe(false);
    commit(dir, { "src/other.ts": "export const c = 2\n" });
    expect(await at()).toBe(onMain);
    // One kept before a revision named its base holds by the commit alone
    expect(heldAt(git(dir, "rev-parse", "wt/child").trim(), onMain)).toBe(true);
    git(dir, "merge", "-q", "--no-ff", "-m", "in", "wt/child");
    expect(heldAt(stacked, await at())).toBe(true);
  });

  test("a worktree of a repo in a workspace is at one revision, read from the workspace or from the repo", async () => {
    const top = repo({ "README.md": "workspace\n" });
    git(top, "submodule", "add", "-q", base(), "lib");
    git(top, "commit", "-qm", "add lib");
    const lib = `${top}/lib`;
    write(lib, {
      "src/job.ts": SEND,
      "docs/job.md": doc(NODES[0]!, "└── 2. send it, twice → src/work.ts#send"),
    });
    git(lib, "mv", "src/job.ts", "src/work.ts");
    const [whole, own] = await Promise.all(
      [top, lib].map((d) => review(io, d, { kind: "worktree", path: lib }))
    );
    expect(whole!.files.every((f) => f.path.startsWith("lib/"))).toBe(true);
    expect(whole!.files.some((f) => f.from === "lib/src/job.ts")).toBe(true);
    expect(whole!.docs.some((d) => d.status !== "unchanged")).toBe(true);
    expect(revOf(whole!)).toBe(revOf(own!));
  });

  test("a worktree's review read once more for another revision is another review: one is worked out once and stays", async () => {
    const dir = base();
    write(dir, { "src/job.ts": SEND });
    const read = () => review(io, dir, { kind: "worktree", path: dir });
    const [was, again] = [await read(), await read()];
    expect(
      await cost(() => Array.from({ length: 1000 }, () => revOf(was)))
    ).toBeLessThan(5);
    expect(revOf(again)).toBe(revOf(was));
    write(dir, { "src/job.ts": `${SEND}// more\n` });
    expect(revOf(await read())).not.toBe(revOf(was));
  });

  test("a worktree's tree doc rewritten is a new revision, so an approval of its first words doesn't hold; one it left alone is none", async () => {
    const dir = base();
    const at = async (...nodes: string[]) => {
      write(dir, { "docs/job.md": doc(...nodes) });
      return revOf(await review(io, dir, { kind: "worktree", path: dir }));
    };
    const send = "└── 2. send it, up to 5 at once → src/job.ts#send";
    const first = await at(NODES[0]!, send);
    expect(await at(NODES[0]!, send)).toBe(first);
    expect(heldAt(first, await at(NODES[0]!, send.replace("5", "50")))).toBe(
      false
    );
    // Code alone: the doc that explains it is in the review, and none of the change
    write(dir, { "src/job.ts": SEND });
    const code = await review(io, dir, { kind: "worktree", path: dir });
    git(dir, "checkout", "-q", "docs/job.md");
    const alone = await review(io, dir, { kind: "worktree", path: dir });
    expect(alone.docs.map((d) => d.status)).toEqual(["unchanged"]);
    expect(revOf(alone)).toBe(revOf({ ...alone, docs: [] }));
    expect(revOf(code)).not.toBe(revOf(alone));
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
