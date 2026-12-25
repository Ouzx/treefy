import { t } from "@treefy/core/test/shape";
import type { Note } from "@treefy/local/app/types";
import {
  activate,
  notes,
  saveImage,
  saveNote,
} from "@treefy/local/shared/notes";
import { describe, expect, test } from "vitest";

import { ISO, run, workspace, note } from "../shared/workspace";

/** An image's first bytes, which say it's a PNG. */
const PNG = Buffer.from("\u0089PNG\r\n\u001A\n and its pixels", "latin1");

describe("treefy notes and treefy tour", () => {
  test("treefy notes prints the open notes of the review session open in treefy app; --session names another, --all every one, --json as JSON, --sessions lists them", () => {
    const { ws, wt, store } = workspace();
    expect(run(["notes"], wt)).toEqual([
      0,
      "No review session yet: leave notes in the treefy app.\n",
    ]);
    const branch = note("n-branch", "s1", 1, {
      at: {
        doc: "lib/docs/job.md",
        node: "send it",
        file: "lib/src/job.ts",
        lines: [1, 3],
      },
      text: "Send only full batches.\n\nAnd say so in the log.\n",
    });
    const tree = note("n-tree", "s1", 2, {
      entry: `worktree:${wt}`,
      at: { file: "lib/src/job.ts", symbol: "send" },
    });
    const done = note("n-done", "s1", 3, {
      resolved: "2026-11-25T11:00:00.000Z",
      reply: "Done.",
    });
    // A question with no change and no place: written straight into the session
    const free = note("n-free", "s1", 4, {
      entry: undefined,
      text: "Why a batch of 50?",
    });
    const old = note("n-old", "s0", 0, { at: { doc: "docs/index.md" } });
    for (const n of [branch, tree, done, free, old]) {
      saveNote(store, n);
    }
    activate(store, "s1");

    const how = `Resolve each once it's done: treefy note set <id> --resolve --reply "<what you did>"`;
    expect(run(["notes"], wt)).toEqual([
      0,
      t(
        `Review session s1, open in the app: 3 open of 4 (${store}/sessions/s1.json)`,
        "",
        "- n-branch on branch:wt/send, at lib/docs/job.md › send it, lib/src/job.ts:1-3",
        "  Send only full batches.",
        "",
        "  And say so in the log.",
        "",
        `- n-tree on worktree:${wt}, at lib/src/job.ts#send`,
        "  n-tree.",
        "",
        "- n-free",
        "  Why a batch of 50?",
        "",
        how,
        ""
      ),
    ]);
    expect(run(["notes", "--session", "s0"], ws)).toEqual([
      0,
      t(
        `Review session s0: 1 open of 1 (${store}/sessions/s0.json)`,
        "",
        "- n-old on branch:wt/send, at docs/index.md",
        "  n-old.",
        "",
        how,
        ""
      ),
    ]);
    // Newest session first, each one's notes oldest first
    expect(
      JSON.parse(run(["notes", "--all", "--json"], ws)[1]).map(
        (n: Note) => n.id
      )
    ).toEqual(["n-branch", "n-tree", "n-free", "n-old"]);
    expect(JSON.parse(run(["notes", "--json"], wt)[1])).toEqual(
      JSON.parse(JSON.stringify([branch, tree, free]))
    );
    expect(run(["notes", "--sessions"], ws)).toEqual([
      0,
      t(
        "- s1, open in the app: 3 open of 4. Send only full batches.",
        "- s0: 1 open of 1. n-old.",
        ""
      ),
    ]);
    // A session that isn't there is no "nothing to do"
    for (const args of [[], ["--json"]]) {
      expect(run(["notes", "--session", "s9", ...args], ws)).toEqual([
        1,
        "treefy: no session s9: treefy notes --sessions lists them\n",
      ]);
    }
    // No way of calling it, so its help is with it
    expect(run(["notes", "main"], ws)).toEqual([
      2,
      expect.stringMatching(/^too many words: main\nusage: treefy notes /),
    ]);
  });

  test("a note edited in the app after treefy notes read it says so, and is handed over again; before any read, it reads as new", () => {
    const { wt, store } = workspace();
    const first = note("n-first", "s1", 1, { text: "Retry twice." });
    saveNote(store, first);
    activate(store, "s1");
    // Edited before your agent read it: just the note
    saveNote(store, { ...first, text: "Retry three times." });
    expect(run(["notes"], wt)[1]).not.toMatch(/edited/);
    // Read; then edited: marked, in the words and in --json
    const edited = saveNote(store, { ...first, text: "Retry four times." });
    expect(edited.edited).toBeDefined();
    expect(run(["notes"], wt)[1]).toMatch(
      /- n-first \(edited since you read it\)[^\n]*\n {2}Retry four times\./
    );
    saveNote(store, { ...first, text: "Retry five times." });
    expect(JSON.parse(run(["notes", "--json"], wt)[1])[0].edited).toBeDefined();
  });

  test("a note on several places lists each, and the words picked there quoted under it", () => {
    const { wt, store } = workspace();
    saveNote(
      store,
      note("n-many", "s1", 1, {
        at: {
          file: "lib/src/job.ts",
          lines: [1, 2],
          quote:
            "export function send(batch: string[]) {\n  return batch.length",
        },
        refs: [{ doc: "lib/docs/job.md", node: "send it" }, { pr: "pr:7" }],
        text: "Is this the same rule?",
      })
    );
    activate(store, "s1");
    expect(run(["notes"], wt)[1]).toContain(
      t(
        "- n-many on branch:wt/send, at lib/src/job.ts:1-2, lib/docs/job.md › send it, pr:7",
        "  > export function send(batch: string[]) {",
        "  >   return batch.length",
        "  Is this the same rule?",
        ""
      )
    );
  });

  test("a note's images are each a path to open, under its words: in treefy notes, --json, --mine and next; an image alone is a note", () => {
    const { wt, store } = workspace();
    const [cup, lid] = [saveImage(store, PNG)!, saveImage(store, PNG)!];
    saveNote(
      store,
      note("n-two", "s1", 1, { text: "The cup overlaps.", images: [cup, lid] })
    );
    saveNote(store, note("n-one", "s1", 2, { text: "", images: [cup] }));
    activate(store, "s1");
    expect(run(["notes"], wt)[1]).toContain(
      t(
        "- n-two on branch:wt/send",
        "  The cup overlaps.",
        `  Image to open: ${store}/images/${cup}`,
        `  Image to open: ${store}/images/${lid}`,
        "",
        "- n-one on branch:wt/send",
        `  Image to open: ${store}/images/${cup}`,
        ""
      )
    );
    expect(
      JSON.parse(run(["notes", "--json"], wt)[1]).map((n: Note) => n.images)
    ).toEqual([
      [`${store}/images/${cup}`, `${store}/images/${lid}`],
      [`${store}/images/${cup}`],
    ]);
    expect(run(["next"], wt)[1]).toContain(
      t(
        '- Note n-one: 1 image → act on it, then treefy note set n-one --resolve --reply "<what you did>"',
        `  - Image to open: ${store}/images/${cup}`,
        ""
      )
    );
  });

  test("a note on a PR's description, or one from before on a review message, says which, the PR and its repo, a node of a tree in it, and the words picked", () => {
    const { wt, store } = workspace();
    saveNote(
      store,
      note("n-said", "s1", 1, {
        at: {
          pr: "pr:app:7",
          text: "description",
          quote: "a minute before",
        },
        refs: [
          { pr: "pr:7", text: "message", node: "ring the bell" },
          { file: "lib/src/job.ts", lines: [2, 2] },
        ],
        text: "Say why a minute.",
      })
    );
    activate(store, "s1");
    expect(run(["notes"], wt)[1]).toContain(
      t(
        "- n-said on branch:wt/send, at lib/src/job.ts:2, on the description of PR app #7, the review message of PR #7 › ring the bell",
        "  > a minute before",
        "  Say why a minute.",
        ""
      )
    );
  });

  test("a note's disposition follows its id: a must-fix, a question or an FYI", () => {
    const { wt, store } = workspace();
    saveNote(
      store,
      note("n-must", "s1", 1, {
        kind: "must-fix",
        at: { file: "lib/src/job.ts", lines: [2, 2] },
        text: "Keep the guard.",
      })
    );
    saveNote(store, note("n-fyi", "s1", 2, { kind: "fyi", entry: undefined }));
    saveNote(store, note("n-btw", "s1", 3, { kind: "btw", entry: undefined }));
    activate(store, "s1");
    const out = run(["notes"], wt)[1];
    expect(out).toContain(
      "\n- n-must (must-fix) on branch:wt/send, at lib/src/job.ts:2\n  Keep the guard.\n"
    );
    expect(out).toContain("\n- n-fyi (FYI)\n  n-fyi.\n");
    expect(out).toContain("\n- n-btw (BTW)\n  n-btw.\n");
  });

  test("a note's suggestion is printed as a diff of the lines it names", () => {
    const { wt, store } = workspace();
    saveNote(
      store,
      note("n-sug", "s1", 1, {
        at: { file: "lib/src/job.ts", lines: [2, 2] },
        text: "Guard it.",
        suggest: {
          from: "  return batch.length",
          to: "  if (!batch.length) return 0\n  return batch.length",
        },
      })
    );
    activate(store, "s1");
    expect(run(["notes"], wt)[1]).toContain(
      t(
        "- n-sug on branch:wt/send, at lib/src/job.ts:2",
        "  Guard it.",
        "  Suggested for lib/src/job.ts:2:",
        "  ```diff",
        "  -  return batch.length",
        "  +  if (!batch.length) return 0",
        "  +  return batch.length",
        "  ```",
        ""
      )
    );
  });

  test("treefy notes --resolve marks a note resolved now, with the reply; it no longer shows as open", () => {
    const { wt, store } = workspace();
    saveNote(store, note("n-1", "s1", 1));
    saveNote(store, note("n-2", "s1", 2));
    expect(
      run(
        ["notes", "--resolve", "n-1", "--reply", "Made the size a setting."],
        wt
      )
    ).toEqual([0, ""]);
    const [resolved] = notes(store, "s1");
    expect(resolved).toEqual({
      ...note("n-1", "s1", 1),
      resolved: expect.stringMatching(ISO),
      reply: "Made the size a setting.",
    });
    expect(run(["notes"], wt)[1]).toContain("\n- n-2 on branch:wt/send\n");
    expect(run(["notes"], wt)[1]).not.toContain("n-1");
    expect(run(["notes", "--resolve", "nope"], wt)).toEqual([
      1,
      "treefy: no note nope\n",
    ]);
    // A reply left unquoted would be cut short: the words past it are refused
    expect(
      run(["notes", "--resolve", "n-2", "--reply", "made", "it"], wt)
    ).toEqual([2, expect.stringMatching(/^too many words: it\nusage: /)]);
    expect(notes(store, "s1")[1]!.resolved).toBeUndefined();
    // A reply may start with a dash
    expect(
      run(["notes", "--resolve", "n-2", "--reply", "-1 was wrong"], wt)
    ).toEqual([0, ""]);
    expect(notes(store, "s1")[1]!.reply).toBe("-1 was wrong");
  });
});
