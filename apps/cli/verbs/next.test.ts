import * as fx from "@treefy/core/test/fixture";
import { activate, saveDoubt, saveNote } from "@treefy/local/shared/notes";
import { describe, expect, test } from "vitest";

import { run, workspace, note } from "../shared/workspace";

describe("treefy next: what to do now in the change where it runs, a line each with the command that settles it (ADR-115)", () => {
  test("the open notes of the session the app shows, the change's doubts, then what treefy ready lists; --json the same as data", () => {
    const { wt, store } = workspace();
    fx.commit(wt, { "scripts/job.ts": "send([1])\n" }, "send one");
    saveNote(
      store,
      note("n-open", "s1", 1, {
        kind: "must-fix",
        text: "Log the skipped batch.\n\nOnce.",
      })
    );
    saveNote(
      store,
      note("n-done", "s1", 2, { resolved: "2026-11-25T11:00:00Z" })
    );
    activate(store, "s1");
    saveDoubt(store, {
      id: "d1",
      file: "src/job.ts",
      line: 2,
      lines: ["  return batch.length > 0"],
      why: "Is an empty batch ever sent on purpose?",
      created: "2026-11-25T10:00:00.000Z",
    });
    const [status, out] = run(["next"], wt);
    expect(status).toBe(0);
    const lines = out.trimEnd().split("\n");
    expect(lines[0]).toBe("Next in branch:wt/send:");
    expect(lines).toContain(
      '- Note n-open (must-fix): Log the skipped batch. → act on it, then treefy note set n-open --resolve --reply "<what you did>"'
    );
    expect(out).not.toContain("n-done");
    expect(
      lines.some((l) =>
        l.startsWith(
          "- Doubt d1 at lib/src/job.ts:2: Is an empty batch ever sent on purpose? → once you settle it, treefy doubt delete d1; what only the person can settle stays for them"
        )
      )
    ).toBe(true);
    expect(out).toContain("scripts/job.ts: 1 hunk no node explains");
    expect(out).toContain(
      "No pre-review: have a fresh agent write one with treefy prereview set, on stdin"
    );
    // Notes said once: the ready part's own note line is left out
    expect(out.match(/n-open/g)).toHaveLength(2);
    const json = JSON.parse(run(["next", "--json"], wt)[1]) as {
      entry: string;
      next: { kind: string; text: string; command?: string }[];
    };
    expect(json.entry).toBe("branch:wt/send");
    expect(json.next[0]).toEqual({
      kind: "note",
      text: "Note n-open (must-fix): Log the skipped batch.",
      command: 'treefy note set n-open --resolve --reply "<what you did>"',
    });
    expect(json.next.map((x) => x.kind)).toEqual(
      expect.arrayContaining(["note", "doubt", "ready"])
    );
  });

  test("each agent gets its own: the notes on this change, in whichever session, and those on none in the one shown; the others' only counted", () => {
    const { wt, store } = workspace();
    const on = (id: string, session: string, entry?: string) =>
      saveNote(store, note(id, session, 1, { entry, text: `Do ${id}` }));
    on("n-mine", "s1", "branch:wt/send");
    on("n-other", "s1", "branch:wt/other");
    on("n-any", "s1");
    on("n-older", "s0", "branch:wt/send");
    on("n-elsewhere", "s0");
    activate(store, "s1");
    const { next } = JSON.parse(run(["next", "--json"], wt)[1]) as {
      next: { kind: string; text: string; command?: string }[];
    };
    const said = next.filter((x) => x.kind === "note");
    expect(said.map((x) => x.text).sort()).toEqual([
      "1 open note on other changes",
      "Note n-any: Do n-any",
      "Note n-mine: Do n-mine",
      "Note n-older: Do n-older",
    ]);
    expect(said.find((x) => x.text.startsWith("1 "))?.command).toBe(
      "treefy notes lists them"
    );
  });

  test("a change with no note or doubt: what treefy ready lists", () => {
    const { ws } = workspace();
    const lib = `${ws}/lib`;
    const next = () => run(["next", `worktree:${lib}`], lib);
    expect(next()).toEqual([
      0,
      expect.stringMatching(/^Nothing to do now in worktree:/),
    ]);
    fx.write(lib, { "src/more.test.ts": "send([])\n" });
    expect(next()).toEqual([
      0,
      expect.stringMatching(/^Next in worktree:.*:\n- No pre-review/),
    ]);
  });
});
