import {
  activate,
  active,
  markRead,
  noteById,
  notes,
  saveNote,
} from "@treefy/local/shared/notes";
import { describe, expect, test } from "vitest";

import { data, ISO, note, say, workspace } from "../shared/workspace";

const given = () => {
  const made = workspace();
  saveNote(
    made.store,
    note("n1", "s1", 1, { text: "Why five?", kind: "question" })
  );
  activate(made.store, "s1");
  return made;
};

describe("one note of a review session", () => {
  test("a reply leaves it open, unmarked as edited; resolving it keeps the reply, or takes a later one", async () => {
    const { wt, store } = given();
    markRead(store, ["s1"]);
    expect(
      await say(wt, [
        "note",
        "set",
        "n1",
        "--reply",
        "-1 was too slow; is ten fine?",
      ])
    ).toBe(
      "- n1 (question) on branch:wt/send\n  Why five?\n  Replied, still open: -1 was too slow; is ten fine?\n"
    );
    expect(noteById(store, "n1")).toEqual({
      ...note("n1", "s1", 1, { text: "Why five?", kind: "question" }),
      reply: "-1 was too slow; is ten fine?",
    });
    // The lists an agent reads say so, and that it waits on the person now
    expect(await say(wt, ["notes"])).toContain("Replied, still open: -1");
    expect(await say(wt, ["next"])).toContain(
      "Why five? → you replied, so wait for the person's word, then treefy note set n1"
    );
    expect(await say(wt, ["ready"])).toContain(
      "n1: Why five? (you replied, so it waits on the person)"
    );
    // The person's answer, an edit, is the agent's to act on, till it replies again
    const waits = "you replied, so wait";
    saveNote(store, { ...noteById(store, "n1")!, text: "Ten is fine." });
    expect(await say(wt, ["notes"])).toContain(
      "- n1 (question) (edited since you read it)"
    );
    expect(await say(wt, ["next"])).not.toContain(waits);
    expect(await say(wt, ["ready"])).not.toContain("you replied");
    await say(wt, ["note", "set", "n1", "--reply", "Ten, or nine?"]);
    expect(await say(wt, ["next"])).toContain(waits);
    await say(wt, [
      "note",
      "set",
      "n1",
      "--resolve",
      "--reply",
      "Made it ten.",
    ]);
    expect(await data(wt, ["note", "get", "n1"])).toMatchObject({
      reply: "Made it ten.",
      resolved: expect.stringMatching(ISO),
    });
    expect(await say(wt, ["notes", "--resolved"])).toContain(
      ": Made it ten.\n"
    );
    expect(await data(wt, ["notes"])).toEqual([]);
    // Two agents may hold the same note: the first answer stands
    await expect(
      say(wt, ["note", "set", "n1", "--resolve", "--reply", "Mine."])
    ).rejects.toThrow("resolved already, with the reply: Made it ten.");
    await expect(
      say(wt, ["note", "set", "n1", "--reply", "Mine."])
    ).rejects.toThrow("resolved already, with the reply: Made it ten.");
    await say(wt, ["note", "set", "n1", "--reopen", "--reply", "Ten still?"]);
    expect(noteById(store, "n1")).toMatchObject({ reply: "Ten still?" });
    expect(noteById(store, "n1")?.resolved).toBeUndefined();
  });

  test("added on the change here, at places checked against it; in a store with no session, in one of its own", async () => {
    const { wt, store } = workspace();
    const one = await data(
      wt,
      [
        "note",
        "add",
        "-",
        "--at",
        "docs/job.md#send it",
        "--at",
        "src/job.ts:1-2",
        "--kind",
        "question",
      ],
      "Is **ten** right?\n"
    );
    expect(one).toEqual({
      id: expect.any(String),
      session: active(store),
      entry: "branch:wt/send",
      at: { doc: "lib/docs/job.md", node: "send it" },
      refs: [{ file: "lib/src/job.ts", lines: [1, 2] }],
      kind: "question",
      text: "Is **ten** right?",
      created: expect.stringMatching(ISO),
    });
    expect(notes(store, one.session)).toHaveLength(1);
    await expect(
      say(wt, ["note", "add", "x", "--at", "docs/job.md#nope"])
    ).rejects.toThrow("a place names nothing in the change");
    await expect(say(wt, ["note", "add", "x", "--kind", "y"])).rejects.toThrow(
      "--kind is must-fix, question, fyi, btw or none"
    );
    await expect(say(wt, ["note", "add", " "])).rejects.toThrow("no words");
  });

  test("its text and kind changed while it's open, the rest kept; deleted; one that isn't there is said", async () => {
    const { wt, store } = given();
    await say(wt, ["note", "set", "n1", "Why ten?"]);
    await say(wt, ["note", "set", "n1", "--kind", "none"]);
    expect(noteById(store, "n1")).toEqual(
      note("n1", "s1", 1, { text: "Why ten?" })
    );
    await expect(
      say(wt, ["note", "set", "n1", "Words", "--reply", "and a reply"])
    ).rejects.toThrow("one at a time");
    expect(await say(wt, ["note", "delete", "n1"])).toBe(
      "Deleted the note n1.\n"
    );
    await expect(say(wt, ["note", "get", "n1"])).rejects.toThrow(
      "no note n1: treefy notes --all lists the open ones"
    );
    expect(await say(wt, ["notes", "--resolved"])).toBe("No resolved note.\n");
  });

  test("the sessions as data, the one the app shows marked", async () => {
    const { wt, store } = given();
    saveNote(store, note("n2", "s2", 2));
    expect(await data(wt, ["notes", "--sessions"])).toMatchObject([
      { id: "s2", active: false },
      { id: "s1", active: true, open: 1 },
    ]);
  });
});
