import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";

import * as fx from "@treefy/core/test/fixture";
import { changeReviewed } from "@treefy/local/shared/notes";
import { describe, expect, test } from "vitest";

import { CLI } from "../shared/fixture";
import { data, run, say, workspace } from "../shared/workspace";

/** The worktree's change with a script no node names, so it has one flag. */
const flagged = () => {
  const made = workspace();
  fx.commit(made.wt, { "scripts/job.ts": "send([1])\n" }, "send one");
  return made;
};
const TEXT = "lib/scripts/job.ts: 1 hunk no node explains";
const OWN = "scripts/job.ts: 1 hunk no node explains";

describe("a change's flags by their ids", () => {
  test("each flag with its id; an answer kept is in the list, in the review and in the PR's body, till it's taken back", async () => {
    const { wt } = flagged();
    const [one] = await data(wt, ["flags"]);
    expect(one).toEqual({
      id: expect.stringMatching(/^\w{5,8}$/),
      kind: "unexplained",
      file: "lib/scripts/job.ts",
      hunks: [0],
      text: TEXT,
    });
    const id = one.id as string;
    expect(await say(wt, ["flags", "--open"])).toBe(`- ${id} ${TEXT}\n`);
    expect(
      await say(wt, ["flag", "set", id, "-"], "It only calls\nthe job.\n")
    ).toContain(`Kept the answer to ${TEXT}.`);
    expect(await say(wt, ["flag", "get", id])).toBe(
      `- ${id} ${TEXT} → It only calls the job. (kept for the PR's body)\n`
    );
    expect(await say(wt, ["flags", "--open"])).toBe(
      "No open flag: 1 flag answered.\n"
    );
    // The same id and answer from the repo's own review, which words its paths from its own top
    expect((await data(wt, ["review"])).flags).toEqual([
      expect.objectContaining({
        id,
        text: OWN,
        answer: "It only calls the job.",
      }),
    ]);
    const body = await say(wt, ["review", "--body"]);
    expect(body).toContain(`- ${OWN} → It only calls the job.\n`);
    expect(await say(wt, ["check", "-"], body)).toBe("");
    expect(await say(wt, ["ready"])).not.toContain("open flag:");
    await say(wt, ["flag", "delete", id]);
    expect(await say(wt, ["flags"])).toBe(`- ${id} ${TEXT}\n`);
    await expect(say(wt, ["flag", "delete", id])).rejects.toThrow(
      "no answer is kept"
    );
  });

  test("an answer holds from the uncommitted change to the branch, not once the flag says something else", async () => {
    const dir = fx.repo({ "a.ts": "a\n" });
    fx.git(dir, "checkout", "-qb", "wt/x");
    fx.write(dir, { "b.ts": "one()\n" });
    const [{ id }] = await data(dir, ["flags"]);
    await say(dir, ["flag", "set", id, "one call"]);
    // A body still empty is one the answers aren't in yet: the plugin's stop reads the flags so
    expect(await say(dir, ["check", "-"], "")).toBe("");
    await expect(say(dir, ["check", "-"], "Why.\n")).rejects.toThrow(
      "leaves these flags unanswered"
    );
    fx.commit(dir, {}, "one");
    expect(await data(dir, ["flags"])).toMatchObject([
      { id, answer: "one call", by: "agent" },
    ]);
    fx.git(dir, "checkout", "-q", "main");
    fx.write(dir, { "b.ts": "one()\n" });
    const [main] = await data(dir, ["flags"]);
    expect([main.id, main.answer]).toEqual([id, undefined]);
    // On main it's for what is on top of its commit: neither the commit itself nor the change after it has it
    await say(dir, ["flag", "set", id, "one call"]);
    expect((await data(dir, ["flags"]))[0].answer).toBe("one call");
    fx.commit(dir, {}, "one");
    expect((await data(dir, ["flags", "HEAD"]))[0].answer).toBeUndefined();
    fx.git(dir, "rm", "-q", "b.ts");
    fx.commit(dir, {}, "none");
    fx.write(dir, { "b.ts": "one()\n" });
    expect((await data(dir, ["flags"]))[0].answer).toBeUndefined();
  });

  test("one on a node gives the node's name, as commands take it", async () => {
    const { wt } = workspace();
    fx.git(wt, "checkout", "-q", "--detach");
    await say(wt, ["node", "add", "docs/job.md#send it", "Refused → again"]);
    const [one] = await data(wt, ["flags"]);
    expect(one).toMatchObject({
      kind: "unbacked",
      at: "lib/docs/job.md#Refused",
    });
    expect(await say(wt, ["node", "get", one.at])).toBe("Refused → again\n");
  });

  test("a link the change broke in a repo it isn't in: named as any flag, and left till it's fixed or answered", async () => {
    const { wt } = workspace();
    await say(wt, ["node", "set", "docs/job.md#send it", "Send it out"]);
    await say(wt, ["doc", "move", "docs/job.md", "docs/send.md"]);
    fx.commit(wt, {}, "rename");
    const [one] = await data(wt, ["flags"]);
    expect(one).toMatchObject({
      kind: "stale",
      at: "docs/index.md#uploads",
      text: "docs/index.md › uploads: [[lib/docs/job]]: no tree doc lib/docs/job",
    });
    const ready = async () =>
      JSON.parse(
        (await say(wt, ["ready", "--json"])).replace(/^\[1\] /, "")
      ).left.map((l: { text: string }) => l.text);
    expect((await ready())[0]).toBe("1 open flag in repos the change isn't in");
    expect(await say(wt, ["next"])).toContain(`  - ${one.id} ${one.text}\n`);
    await say(wt, ["flag", "set", one.id, "its own change follows"]);
    expect((await ready())[0]).toBe("No pre-review");
  });

  test("on a branch with commits of its own, what isn't committed yet isn't read, and is said, with what reads it", async () => {
    const { wt } = flagged();
    fx.write(wt, { "scripts/late.ts": "late()\n" });
    const NOT = "Not read: 1 file here not committed yet. treefy ";
    expect(await say(wt, ["flags"])).toContain(
      `${NOT}flags worktree:. reads what isn't.\n`
    );
    expect(await say(wt, ["review"])).toContain(`${NOT}review worktree:.`);
    // Nor is it in what's left, or what to do now
    expect(await say(wt, ["ready"])).toContain(`${NOT}ready worktree:.`);
    expect(await say(wt, ["next"])).toContain(`${NOT}next worktree:.`);
    expect(await say(wt, ["ready", "wt/send"])).not.toContain("Not read");
    const late = await say(wt, ["flags", "worktree:."]);
    expect(late).toMatch(/^- \w+ lib\/scripts\/late\.ts: [^\n]*\n$/);
  });

  test("an answer that is none, and an id that names no flag, are refused with what to do", async () => {
    const { wt } = flagged();
    const [{ id }] = await data(wt, ["flags"]);
    await expect(
      say(wt, ["flag", "set", id, "No doc covers it yet"])
    ).rejects.toThrow("say why the code needs no node");
    await expect(say(wt, ["flag", "set", "nope", "x"])).rejects.toThrow(
      "no flag nope in branch:wt/send: treefy flags lists them"
    );
    await expect(say(wt, ["flag", "get", "nope"])).rejects.toThrow(
      "treefy flags lists them"
    );
  });

  test("an answer the PR's body gives, or the reviewer, is said as theirs; a rebuilt body keeps the first, and ready asks for one not in it", async () => {
    const { wt, store } = flagged();
    const bin = fx.scratch();
    const opened = (body: string) =>
      writeFileSync(
        `${bin}/pr.json`,
        JSON.stringify({
          baseRefName: "main",
          headRefName: "wt/send",
          body,
          comments: [],
          state: "OPEN",
          url: "https://example.test/pull/1",
        })
      );
    writeFileSync(
      `${bin}/gh`,
      `#!/bin/sh\ncase "$(pwd -P)" in */lib) cat "${bin}/pr.json";; */wt-lib-send) cat "${bin}/pr.json";; *) exit 1;; esac\n`,
      { mode: 0o755 }
    );
    const cli = (...words: string[]) =>
      spawnSync("bun", [CLI, ...words], {
        cwd: wt,
        encoding: "utf-8",
        env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
      }).stdout;
    opened(`- ${OWN} → a call\n`);
    expect(cli("flags")).toContain(`${TEXT} → a call (in the PR's body)`);
    expect(cli("review", "--body")).toContain(`- ${OWN} → a call\n`);
    opened("Nothing yet.\n");
    changeReviewed(store, "", {
      entry: "branch:wt/send",
      answers: { [TEXT]: "fine by me" },
    });
    expect(cli("flags")).toContain("→ fine by me (the reviewer's own)");
    const [{ id }] = await data(wt, ["flags"]);
    run(["flag", "set", id, "it only calls the job"], wt);
    expect(cli("ready")).toContain(
      "- 1 answer you keep isn't in the PR's body: write its body again with treefy review --body, then gh pr edit\n"
    );
  });

  test("a stacked PR's own flags are those of its commits, answered in its own body", async () => {
    const dir = fx.repo({ "a.ts": "a\n" });
    fx.branch(dir, "wt/base", { "one.ts": "one()\n" });
    fx.git(dir, "checkout", "-qb", "wt/top", "wt/base");
    fx.commit(dir, { "two.ts": "two()\n" });
    const own = "commit:wt/base..HEAD";
    const list = await data(dir, ["flags", own]);
    expect(list.map((f: { file: string }) => f.file)).toEqual(["two.ts"]);
    await say(dir, ["flag", "set", list[0].id, "one call", "--of", own]);
    expect(await say(dir, ["review", own, "--body"])).toContain(
      "- two.ts: 1 hunk no node explains → one call\n"
    );
    // Said of the same piece of work, so the whole branch's review has it too
    expect(await say(dir, ["flags", "--open"])).toMatch(
      /^- \w+ one\.ts[^\n]*\n$/
    );
  });
});
