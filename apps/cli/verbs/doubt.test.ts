import * as fx from "@treefy/core/test/fixture";
import { t } from "@treefy/core/test/shape";
import { changeDoubt, doubts } from "@treefy/local/shared/notes";
import { describe, expect, test } from "vitest";

import { data, ISO, run, say, workspace } from "../shared/workspace";

describe("treefy notes and treefy tour", () => {
  test("a doubt's reason may hold a word that looks like an option, and --port must be a number", () => {
    const { wt, store } = workspace();
    fx.commit(wt, { "src/job.ts": "a\nb\nc\n" }, "job");
    expect(
      run(
        ["doubt", "src/job.ts:2", "retry", "--retry", "is", "a", "guess"],
        wt
      )[1]
    ).toMatch(/^Saved the doubt/);
    expect(doubts(store).at(-1)!.why).toBe("retry --retry is a guess");
    expect(
      run(["doubt", "src/job.ts:2", "from a folder"], `${wt}/src`)[1]
    ).toMatch(/^Saved the doubt/);
    expect(run(["app", "--port", "abc"], wt)).toEqual([
      1,
      "treefy: --port abc: a port is a number from 0 to 65535\n",
    ]);
  });

  test("a doubt kept where the change can't be read, as in a clone with too little history, says it's kept: a failure would have it added again", () => {
    const origin = fx.repo({ "src/job.ts": "a\n" });
    fx.branch(origin, "wt/send", { "src/job.ts": "a\nb\n" });
    const dir = `${fx.scratch()}/clone`;
    const from = ["--depth=1", "-b", "wt/send", `file://${origin}`];
    fx.git(origin, "clone", "-q", ...from, dir);
    expect(run(["doubts"], dir)[0]).toBe(1);
    expect(run(["doubt", "add", "src/job.ts:2", "a guess"], dir)).toEqual([
      0,
      expect.stringMatching(/^Saved the doubt \S+\.\n$/),
    ]);
    expect(doubts(`${dir}/.git/treefy`)).toHaveLength(1);
  });

  test("treefy doubt <file>:<lines> <why> keeps the lines as they read and why; treefy doubt lists the change's; --drop removes one", () => {
    const { wt, store } = workspace();
    expect(run(["doubt"], wt)).toEqual([0, "No doubts in branch:wt/send.\n"]);
    // The words after the place are why, quoted or not
    const said = run(
      [
        "doubt",
        "src/job.ts:2",
        "I",
        "guessed an empty batch is the only bad one",
      ],
      wt
    );
    expect(said).toEqual([
      0,
      expect.stringMatching(/^Saved the doubt \S+\.\n$/),
    ]);
    const [d] = doubts(store);
    expect(d).toEqual({
      id: expect.stringMatching(/^[\w-]+$/),
      file: "src/job.ts",
      line: 2,
      lines: ["  return batch.length > 0"],
      among: {
        between: [["export function send(batch: string[]) {"], []],
        like: -1,
      },
      branch: "wt/send",
      why: "I guessed an empty batch is the only bad one",
      created: expect.stringMatching(ISO),
    });
    expect(said[1]).toContain(d!.id);
    expect(run(["doubt"], wt)).toEqual([
      0,
      t(
        "Doubts in branch:wt/send:",
        `- ${d!.id} lib/src/job.ts:2: I guessed an empty batch is the only bad one`,
        ""
      ),
    ]);
    // Lines the change doesn't add are kept, and it says where they'll show
    expect(run(["doubt", "./src/job.ts:1", "the shape"], wt)[1]).toMatch(
      /^Saved the doubt \S+\. The change doesn't add those lines, so its review shows it once it does\.\n$/
    );
    expect(doubts(store)[1]).toMatchObject({
      line: 1,
      lines: ["export function send(batch: string[]) {"],
    });
    // The PR body carries the ones the change adds, for whoever reviews it on GitHub
    expect(run(["review", "--body"], wt)[1]).toContain(
      t(
        "## Doubts",
        "",
        "- `src/job.ts:2`: I guessed an empty batch is the only bad one",
        "",
        "## Changed files"
      )
    );
    expect(run(["doubt", "--drop", d!.id], wt)).toEqual([
      0,
      `Dropped the doubt ${d!.id}.\n`,
    ]);
    expect(doubts(store).map((x) => x.id)).not.toContain(d!.id);
    expect(run(["doubt", "--drop", "nope"], wt)).toEqual([
      1,
      "treefy: no doubt nope\n",
    ]);
    expect(run(["doubt", "src/nope.ts:1", "why"], wt)).toEqual([
      1,
      "treefy: no file src/nope.ts\n",
    ]);
    expect(run(["doubt", "src/job.ts:2-9", "why"], wt)).toEqual([
      1,
      "treefy: src/job.ts has 3 lines: lines run first-last from 1, not 2-9\n",
    ]);
    expect(run(["doubt", "src/job.ts:2"], wt)).toEqual([
      1,
      "treefy: say where and why: treefy doubt add <file>:<first>[-<last>] <why>\n",
    ]);
    expect(run(["doubt", "../x.ts:1", "why"], wt)).toEqual([
      1,
      "treefy: ../x.ts is outside the repo\n",
    ]);
  });

  test("one on a line that reads as another does keeps to its own, not committed yet too; edited, next and ready name it once, till it's said again or dropped (ADR-168)", async () => {
    const { wt, store } = workspace();
    const body = (...more: string[]) =>
      t(
        "export function send(batch: string[]) {",
        "  if (!batch.length) {",
        "    return done(batch);",
        "  }",
        ...more,
        "  mail(batch);",
        "  return done(batch);",
        "}",
        ""
      ).replace("  mail(batch);\n  return", "  mail(batch);\n    return");
    // On the branch's second commit's lines, before it's made
    fx.write(wt, { "src/job.ts": body() });
    const add = await say(wt, ["doubt", "add", "src/job.ts:6", "Sent twice?"]);
    expect(add).toContain("so its review shows it once it does");
    const [d] = doubts(store);
    const lost = "1 doubt lost its place";
    // Not committed yet is not lost
    expect(run(["ready"], wt)[1]).not.toContain(lost);
    fx.commit(wt, {}, "done");
    expect((await data(wt, ["doubts"]))[0].lines).toEqual([6, 6]);
    fx.commit(wt, { "src/job.ts": body("  log(batch);", "  a();") }, "log");
    expect((await data(wt, ["doubts"]))[0].lines).toEqual([8, 8]);
    expect(run(["ready"], wt)[1]).not.toContain(lost);
    // Its own line edited: the other one is never it
    const edited = body("  log(batch);").replace(
      "mail(batch);\n    return done(batch)",
      "mail(batch);\n    return done(batch, 1)"
    );
    fx.commit(wt, { "src/job.ts": edited }, "count");
    expect(await say(wt, ["doubts"])).toBe("No doubts in branch:wt/send.\n");
    const line = `- ${lost}: its lines were edited, or others read the same now: say it again where it stands with treefy doubt set <id> --at <file>:<first>[-<last>], or drop it with treefy doubt delete <id>\n  - ${d!.id} at src/job.ts:6: Sent twice?\n`;
    for (const verb of ["ready", "next"]) {
      const said = run([verb], wt)[1];
      expect(said).toContain(line);
      expect(said.split(d!.id)).toHaveLength(2);
    }
    await say(wt, ["doubt", "set", d!.id, "--at", "src/job.ts:7"]);
    expect((await data(wt, ["doubts"]))[0].lines).toEqual([7, 7]);
    expect(run(["ready"], wt)[1]).not.toContain(lost);
  });

  test("uncommitted changes: one whose line was edited is named; one the last commit took with it isn't, nor one on lines no change ever added", async () => {
    const dir = fx.repo({ "src/job.ts": "a();\nb();\nc();\n" });
    const lost = "lost its place";
    fx.write(dir, { "src/job.ts": "a();\nb();\nguess();\nc();\n" });
    await say(dir, ["doubt", "add", "src/job.ts:3", "Is it?"]);
    await say(dir, ["doubt", "add", "src/job.ts:1", "Why a?"]);
    expect(run(["ready"], dir)[1]).not.toContain(lost);
    fx.write(dir, { "src/job.ts": "a();\nb();\nknown();\nc();\n" });
    expect(run(["ready"], dir)[1]).toContain("1 doubt lost its place");
    // Said before the last commit, it went with that one
    const store = `${dir}/.git/treefy`;
    for (const { id } of doubts(store)) {
      changeDoubt(store, id, (d) => ({
        ...d,
        created: "2020-01-01T10:00:00.000Z",
      }));
    }
    expect(run(["ready"], dir)[1]).not.toContain(lost);
  });
});
