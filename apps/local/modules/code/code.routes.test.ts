import { execFileSync } from "node:child_process";
import { existsSync, symlinkSync } from "node:fs";

import {
  branch,
  commit,
  git,
  repo,
  scratch,
  t,
  write,
} from "@treefy/core/test/fixture";
import { describe, expect, test } from "vitest";

import { start, SEND, fixture } from "../../shared/fixture";

describe("getting around the code", () => {
  /** The fixture, with a submodule and a file git doesn't track. */
  const workspace = () => {
    const dir = fixture();
    git(
      dir,
      "submodule",
      "add",
      "-q",
      repo({ "lib.ts": "export const load = () => 1\n" }),
      "lib"
    );
    git(dir, "commit", "-qm", "lib");
    write(dir, { "loose.ts": "loose\n" });
    return dir;
  };
  const code = async () => ({
    ...(await import("./code")),
    ...(await import("../../shared/io")),
  });

  test("/api/files: every file the repo tracks, its submodules' too, the untracked ones not; cut at a cap, saying so", async () => {
    const dir = workspace();
    const { json } = await start(dir);
    expect(await json("/api/files")).toEqual({
      files: [
        ".gitmodules",
        "README.md",
        "docs/job.md",
        "lib/lib.ts",
        "src/job.ts",
      ],
      cut: false,
    });
    const { files, io } = await code();
    expect(await files(io, dir, 2)).toEqual({
      files: [".gitmodules", "README.md"],
      cut: true,
    });
  });

  /** A repo whose job calls a mail defined twice, a doc headed by a name, and a branch that changes the mail. */
  const MAILER = t(
    "export function mail(to: string) {",
    "  return to",
    "}",
    ""
  );
  const calls = () => {
    const dir = repo({
      "src/job.ts": t(
        'import { mail } from "./mail"',
        "export function send(batch: string[]) {",
        "  return mail(batch.join())",
        "}",
        ""
      ),
      "src/mail.ts": MAILER,
      "lib/mail.ts": t("export const mail = (to: string) => to", ""),
      "docs/send.md": t("# send", "", "Call send to mail a batch.", ""),
    });
    branch(dir, "wt/mail", {
      "src/mail.ts": MAILER.replace(
        "to: string",
        'to: string, cc = ""'
      ).replace("return to", "return to + cc"),
    });
    return dir;
  };
  const at = (hits: { path: string; line: number }[]) =>
    hits.map((h) => `${h.path}:${h.line}`);

  test("/api/defs: where a name is defined, by the core's finder over the files git grep -w turns up; the file asked from first, then its neighbors", async () => {
    const dir = calls();
    const { json } = await start(dir);
    const mail = await json("/api/defs?name=mail&from=src/job.ts");
    expect(mail).toEqual({
      defs: [
        {
          path: "src/mail.ts",
          lines: [1, 3],
          text: MAILER.trimEnd(),
          cut: false,
        },
        {
          path: "lib/mail.ts",
          lines: [1, 1],
          text: "export const mail = (to: string) => to",
          cut: false,
        },
      ],
      cut: false,
    });
    // A call is no definition; a doc's heading is one, by name, after the code asked from
    expect(
      (await json("/api/defs?name=send&from=src/job.ts")).defs.map(
        (d: { path: string; lines: number[] }) => [d.path, d.lines]
      )
    ).toEqual([
      ["src/job.ts", [2, 4]],
      ["docs/send.md", [1, 1]],
    ]);
    expect(await json("/api/defs?name=batch")).toEqual({
      defs: [],
      cut: false,
    });
    // Either side of a review
    const head = await json(
      "/api/defs?name=mail&from=src/job.ts&entry=branch:wt/mail&side=head"
    );
    expect(head.defs[0].text).toContain('cc = ""');
    expect(
      (
        await json(
          "/api/defs?name=mail&from=src/job.ts&entry=branch:wt/mail&side=base"
        )
      ).defs[0].text
    ).toBe(MAILER.trimEnd());
  });

  test("/api/defs: a long definition is cut to its first lines, and more files than it reads say so", async () => {
    const dir = repo({
      "src/long.ts": t(
        "export function long() {",
        ...Array.from({ length: 200 }, (_, i) => `  const x${i} = ${i}`),
        "}",
        ""
      ),
      ...Object.fromEntries(
        Array.from({ length: 25 }, (_, i) => [
          `src/m${i}.ts`,
          `export const m = ${i}\n`,
        ])
      ),
    });
    const { json } = await start(dir);
    const long = (await json("/api/defs?name=long")).defs[0];
    expect([long.lines, long.text.split("\n").length, long.cut]).toEqual([
      [1, 202],
      120,
      true,
    ]);
    const many = await json("/api/defs?name=m");
    expect([many.defs.length, many.cut]).toEqual([10, true]);
  });

  test("/api/defs: a name defined under its many uses in a file is found; with more lines than are read, none found says it may be one missed", async () => {
    const calling = (n: number) => t(...Array(n).fill("  push(1);"), "");
    const dir = repo({
      "src/queue.ts": `${calling(60)}export function push(n: number) {}\n`,
    });
    const { json } = await start(dir);
    const found = await json("/api/defs?name=push");
    expect(found.defs.map((d: { lines: number[] }) => d.lines)).toEqual([
      [61, 61],
    ]);
    expect(found.cut).toBe(false);
    write(dir, { "src/queue.ts": calling(1200) });
    expect(await json("/api/defs?name=push")).toEqual({ defs: [], cut: true });
  });

  test("/api/grep: the lines that hold a pattern, as words, in any case unless asked, or as a regular expression; in the paths asked", async () => {
    const dir = calls();
    const { json } = await start(dir);
    expect(
      at((await json("/api/grep?pattern=mail&word=1&case=1")).hits)
    ).toEqual([
      "docs/send.md:3",
      "lib/mail.ts:1",
      "src/job.ts:1",
      "src/job.ts:3",
      "src/mail.ts:1",
    ]);
    expect(
      (await json("/api/grep?pattern=mail&word=1&case=1")).hits[3]
    ).toEqual({
      path: "src/job.ts",
      line: 3,
      text: "  return mail(batch.join())",
    });
    expect(at((await json("/api/grep?pattern=MAIL&word=1")).hits)).toHaveLength(
      5
    );
    expect((await json("/api/grep?pattern=MAIL&word=1&case=1")).hits).toEqual(
      []
    );
    expect(at((await json("/api/grep?pattern=ail(")).hits)).toEqual([
      "src/job.ts:3",
      "src/mail.ts:1",
    ]);
    expect(
      at(
        (
          await json(
            `/api/grep?pattern=${encodeURIComponent("^export (function|const) m")}&regex=1`
          )
        ).hits
      )
    ).toEqual(["lib/mail.ts:1", "src/mail.ts:1"]);
    expect(
      at((await json("/api/grep?pattern=mail&path=lib/&path=docs/")).hits)
    ).toEqual(["docs/send.md:3", "lib/mail.ts:1"]);
    expect(
      at(
        (
          await json(
            `/api/grep?pattern=mail&path=${encodeURIComponent("*.md")}`
          )
        ).hits
      )
    ).toEqual(["docs/send.md:3"]);
    // Either side of a review; a worktree's files git doesn't track yet too
    expect(
      at(
        (
          await json(
            "/api/grep?pattern=cc&word=1&entry=branch:wt/mail&side=head"
          )
        ).hits
      )
    ).toEqual(["src/mail.ts:1", "src/mail.ts:2"]);
    expect(
      (await json("/api/grep?pattern=cc&word=1&entry=branch:wt/mail&side=base"))
        .hits
    ).toEqual([]);
    write(dir, { "src/new.ts": 'mail("x")\n' });
    expect(
      at((await json("/api/grep?pattern=mail&path=src/new.ts")).hits)
    ).toEqual([]);
    expect(
      at(
        (
          await json(
            `/api/grep?pattern=mail&path=src/new.ts&entry=${encodeURIComponent(`worktree:${dir}`)}&side=head`
          )
        ).hits
      )
    ).toEqual(["src/new.ts:1"]);
  });

  test("/api/grep: a submodule's files are searched; hits are cut per file and in all, saying so", async () => {
    const dir = workspace();
    const { json } = await start(dir);
    expect(at((await json("/api/grep?pattern=load&word=1")).hits)).toEqual([
      "lib/lib.ts:1",
    ]);
    const { grep } = await code();
    const many = repo({ "a.ts": "x\nx\nx\n", "b.ts": "x\n", "c.ts": "x\n" });
    expect(
      await grep(many, { pattern: "x" }, undefined, {
        hits: 10,
        perFile: 2,
      })
    ).toEqual({
      hits: [
        { path: "a.ts", line: 1, text: "x" },
        { path: "a.ts", line: 2, text: "x" },
        { path: "b.ts", line: 1, text: "x" },
        { path: "c.ts", line: 1, text: "x" },
      ],
      cut: true,
    });
    expect(
      (
        await grep(many, { pattern: "x" }, undefined, {
          hits: 2,
          perFile: 5,
        })
      ).hits
    ).toHaveLength(2);
    expect(
      (
        await grep(many, { pattern: "x" }, undefined, {
          hits: 5,
          perFile: 5,
        })
      ).cut
    ).toBe(false);
    const wide = repo({
      "w.ts": `${"y".repeat(1000)}\n${"z".repeat(5000)} needle ${"z".repeat(5000)}\n`,
    });
    expect((await grep(wide, { pattern: "y" })).hits[0]!.text).toBe(
      `${"y".repeat(400)}…`
    );
    // A long line is cut around its first match
    const far = (await grep(wide, { pattern: "needle" })).hits[0]!.text;
    expect([
      far.length,
      far.indexOf("needle"),
      far.startsWith("…"),
      far.endsWith("…"),
    ]).toEqual([402, 81, true, true]);
  });

  test("/api/grep and /api/defs read the same with grep.column or submodule.recurse set in your git config", async () => {
    const dir = calls();
    write(dir, { "loose.ts": "export const mailbox = 1\n" });
    git(dir, "config", "grep.column", "true");
    git(dir, "config", "submodule.recurse", "true");
    const { json } = await start(dir);
    expect((await json("/api/grep?pattern=mailbox")).hits).toEqual([]);
    expect(
      (
        await json(
          `/api/grep?pattern=mailbox&entry=${encodeURIComponent(`worktree:${dir}`)}&side=head`
        )
      ).hits
    ).toEqual([
      { path: "loose.ts", line: 1, text: "export const mailbox = 1" },
    ]);
    expect(
      (await json("/api/defs?name=mail&from=src/mail.ts")).defs.map(
        (d: { path: string }) => d.path
      )
    ).toEqual(["src/mail.ts", "lib/mail.ts"]);
  });

  test("/api/grep reads git's lines as they come and ends git once it has the hits it shows, or once a newer search supersedes it", async () => {
    const { grep, gitLines } = await code();
    const big = repo({ "a.ts": "x\n".repeat(200_000) });
    // Its lines handed over as they come: git is ended at the first no, not read to its end
    const seen: string[] = [];
    await gitLines(["-C", big, "grep", "-n", "-e", "x"], (l) => {
      seen.push(l);
      return seen.length < 3;
    });
    expect(seen).toEqual(["a.ts:1:x", "a.ts:2:x", "a.ts:3:x"]);
    // One line of a few hundred chunks is whole, with the ones around it, and the last with no break after it
    const long = "ab,".repeat(500_000);
    write(big, { "min.js": `x\n${long}\ny\n\nz` });
    const all: string[] = [];
    await gitLines(
      ["-C", big, "diff", "--no-index", "/dev/null", "min.js"],
      (l) => Boolean(all.push(l))
    );
    expect(all.filter((l) => /^\+(?!\+)/.test(l))).toEqual([
      "+x",
      `+${long}`,
      "+y",
      "+",
      "+z",
    ]);
    expect(
      await grep(big, { pattern: "x" }, undefined, {
        hits: 2,
        perFile: 1_000_000,
      })
    ).toEqual({
      hits: [
        { path: "a.ts", line: 1, text: "x" },
        { path: "a.ts", line: 2, text: "x" },
      ],
      cut: true,
    });
    // A search superseded: its signal ends git, and it says so rather than answer
    const gone = new AbortController();
    const search = grep(big, { pattern: "x" }, undefined, {}, gone.signal);
    gone.abort();
    await expect(search).rejects.toThrow(/abort/i);
    // git's own refusal, in its words
    await expect(
      gitLines(["-C", big, "grep", "-E", "-e", "("], () => true)
    ).rejects.toThrow();
  });

  test("/api/grep and /api/defs refuse a bad request: 400 for a missing or bad pattern or name, an unsafe path or a side missing", async () => {
    const { get } = await start(calls());
    const status = async (path: string) => {
      const r = await get(path);
      expect((await r.json()).error).toBeTypeOf("string");
      return r.status;
    };
    for (const bad of [
      "/api/grep",
      "/api/grep?pattern=",
      `/api/grep?pattern=${"x".repeat(501)}`,
      "/api/grep?pattern=(&regex=1",
      "/api/grep?pattern=x&path=..%2Fx",
      "/api/grep?pattern=x&path=%2Fetc",
      `/api/grep?pattern=x&path=${encodeURIComponent(":(top)x")}`,
      "/api/grep?pattern=x&entry=branch:wt/mail",
      "/api/defs",
      "/api/defs?name=a%20b",
      "/api/defs?name=--all",
      "/api/defs?name=a.b",
      "/api/defs?name=x&from=..%2Fx",
      "/api/defs?name=x&entry=branch:wt/mail&side=middle",
    ]) {
      expect([bad, await status(bad)]).toEqual([bad, 400]);
    }
    expect(
      await status("/api/grep?pattern=x&entry=branch:nope&side=head")
    ).toBe(404);
  });

  test("/api/project: the repo's folder, to open a file in an editor, and its GitHub page when origin is on GitHub, never with a password", async () => {
    const dir = calls();
    git(dir, "remote", "add", "origin", "git@github.com:someone/sample.git");
    const wt = `${scratch()}/wt-mail`;
    git(dir, "worktree", "add", "-q", wt, "wt/mail");
    const p = await (await start(dir)).json("/api/project");
    expect([p.root, p.github]).toEqual([
      dir,
      "https://github.com/someone/sample",
    ]);
    // A branch checked out in a worktree is edited there
    expect(
      p.entries.find((e: { id: string }) => e.id === "branch:wt/mail").worktree
    ).toBe(wt);
    expect(
      (await (await start(fixture())).json("/api/project")).github
    ).toBeUndefined();
    const { github } = await import("../../shared/data");
    expect(
      [
        "https://github.com/someone/sample.git",
        "https://someone:secret@github.com/someone/sample",
        "ssh://git@github.com/someone/sample.git",
        "git@github.com:someone/sample",
        "https://gitlab.com/someone/sample.git",
        "https://github.com/someone",
        "",
      ].map(github)
    ).toEqual([
      "https://github.com/someone/sample",
      "https://github.com/someone/sample",
      "https://github.com/someone/sample",
      "https://github.com/someone/sample",
      undefined,
      undefined,
      undefined,
    ]);
  });

  /** A file three commits wrote: the base, a change to its second line, and a change of the third's indent alone. */
  const blamed = () => {
    const dir = repo({ "src/job.ts": t("one", "two", "three", "") });
    const second = commit(
      dir,
      { "src/job.ts": t("one", "TWO", "three", "") },
      "second"
    );
    commit(dir, { "src/job.ts": t("one", "TWO", "  three", "") }, "spaces");
    return { dir, base: git(dir, "rev-parse", "HEAD~2").trim(), second };
  };
  const who = (
    b: { lines: { rev: string; from: number; text: string }[] },
    revs: Record<string, string>
  ) =>
    b.lines.map(
      (l) => `${revs[l.rev] ?? l.rev.slice(0, 7)}:${l.from}:${l.text}`
    );

  test("/api/blame: each line by the commit that last changed it, whitespace and moves aside, each commit with the one before it", async () => {
    const { dir, base, second } = blamed();
    const { json } = await start(dir);
    const revs = { [base]: "base", [second]: "second" };
    const b = await json("/api/blame?path=src/job.ts");
    expect([who(b, revs), b.cut]).toEqual([
      ["base:1:one", "second:2:TWO", "base:3:  three"],
      false,
    ]);
    expect(b.commits[second]).toEqual({
      short: second.slice(0, 7),
      subject: "second",
      author: "t",
      date: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
      previous: { rev: base, path: "src/job.ts" },
    });
    expect(b.commits[base].previous).toBeUndefined();
    // The blame before a change: the file at the commit before it, by its lines then
    expect(
      who(await json(`/api/blame?path=src/job.ts&rev=${base}`), revs)
    ).toEqual(["base:1:one", "base:2:two", "base:3:three"]);
    // What isn't committed yet
    write(dir, { "src/job.ts": t("ONE", "TWO", "  three", "") });
    const now = await json("/api/blame?path=src/job.ts");
    expect([now.lines[0].rev, now.commits[now.lines[0].rev].subject]).toEqual([
      "0".repeat(40),
      "Not committed yet",
    ]);
  });

  test("/api/blame: the commit before a line's names its file as it is, one with an accent or a quote too, so the blame before a change opens", async () => {
    for (const path of ["src/é.ts", 'src/"é".ts']) {
      const dir = repo({ [path]: "one\ntwo\n" });
      const base = git(dir, "rev-parse", "HEAD").trim();
      const second = commit(dir, { [path]: "one\nTWO\n" });
      const { json } = await start(dir);
      const blame = (rev = "") =>
        json(`/api/blame?path=${encodeURIComponent(path)}${rev}`);
      const { previous } = (await blame()).commits[second];
      expect(previous).toEqual({ rev: base, path });
      expect((await blame(`&rev=${previous.rev}`)).lines).toHaveLength(2);
    }
  });

  test("/api/blame: a repo whose ids are SHA-256", async () => {
    const dir = scratch();
    git(dir, "init", "-qb", "main", "--object-format=sha256");
    const rev = commit(dir, { "a.ts": "one\ntwo\n" });
    const b = await (await start(dir)).json("/api/blame?path=a.ts");
    expect(who(b, { [rev]: "base" })).toEqual(["base:1:one", "base:2:two"]);
  });

  test("/api/blame: the commits .git-blame-ignore-revs names are skipped; a review's side, and a submodule's file, are blamed where they are", async () => {
    const { dir, base, second } = blamed();
    write(dir, { ".git-blame-ignore-revs": `${second}\n` });
    expect(
      who(await (await start(dir)).json("/api/blame?path=src/job.ts"), {
        [base]: "base",
      })
    ).toEqual(["base:1:one", "base:2:TWO", "base:3:  three"]);
    const f = fixture();
    const { json } = await start(f);
    expect(
      (
        await json("/api/blame?path=src/job.ts&entry=branch:wt/send&side=head")
      ).lines.map((l: { text: string }) => l.text)
    ).toEqual(SEND.trimEnd().split("\n"));
    const w = workspace();
    expect(
      (await (await start(w)).json("/api/blame?path=lib/lib.ts")).lines.map(
        (l: { text: string }) => l.text
      )
    ).toEqual(["export const load = () => 1"]);
    const { blame, io } = await code();
    expect(await blame(io, dir, "src/job.ts", undefined, 2)).toMatchObject({
      lines: [{ text: "one" }, { text: "TWO" }],
      cut: true,
    });
  });

  test("/api/blame: a .git-blame-ignore-revs that links out of the repo is none", async () => {
    const { dir, base, second } = blamed();
    const revs = { [base]: "base", [second]: "second" };
    const away = scratch();
    write(away, { revs: `${second}\n` });
    symlinkSync(`${away}/revs`, `${dir}/.git-blame-ignore-revs`);
    const blame = async () =>
      who(await (await start(dir)).json("/api/blame?path=src/job.ts"), revs);
    expect(await blame()).toEqual([
      "base:1:one",
      "second:2:TWO",
      "base:3:  three",
    ]);
  });

  test("/api/blame gives a file's text as it is, whatever program your git config has convert it for a diff", async () => {
    const { dir, base, second } = blamed();
    write(dir, { ".gitattributes": "*.ts diff=loud\n" });
    git(dir, "config", "diff.loud.textconv", "tr a-z A-Z <");
    expect(
      who(await (await start(dir)).json("/api/blame?path=src/job.ts"), {
        [base]: "base",
        [second]: "second",
      })
    ).toEqual(["base:1:one", "second:2:TWO", "base:3:  three"]);
  });

  test("/api/blame refuses a bad request: 400 for a path missing or unsafe, a rev that is no commit id, a side missing; 404 for a file not there", async () => {
    const { get } = await start(blamed().dir);
    for (const bad of [
      "/api/blame",
      "/api/blame?path=..%2Fx",
      "/api/blame?path=src/job.ts&rev=HEAD",
      "/api/blame?path=src/job.ts&rev=--all",
      "/api/blame?path=src/job.ts&entry=commit:abc",
    ]) {
      expect([bad, (await get(bad)).status]).toEqual([bad, 400]);
    }
    expect((await get("/api/blame?path=src/none.ts")).status).toBe(404);
  });

  /** Two functions changed one at a time, then a line put above them both. */
  const lived = () => {
    const dir = repo({
      "src/job.ts": t(
        "export function send() {",
        "  return 1",
        "}",
        "",
        "export function mail() {",
        "  return 2",
        "}",
        ""
      ),
    });
    commit(
      dir,
      {
        "src/job.ts": t(
          "export function send() {",
          "  return 10",
          "}",
          "",
          "export function mail() {",
          "  return 2",
          "}",
          ""
        ),
      },
      "send changes"
    );
    commit(
      dir,
      {
        "src/job.ts": t(
          "export function send() {",
          "  return 10",
          "}",
          "",
          "export function mail() {",
          "  return 20",
          "}",
          ""
        ),
      },
      "mail changes"
    );
    commit(
      dir,
      {
        "src/job.ts": t(
          "// jobs",
          "export function send() {",
          "  return 10",
          "}",
          "",
          "export function mail() {",
          "  return 20",
          "}",
          ""
        ),
      },
      "top"
    );
    return dir;
  };
  const subjects = (h: { commits: { subject: string }[] }) =>
    h.commits.map((c) => c.subject);

  test("/api/history: the commits that changed some lines, by git log -L, followed as they move; or a symbol's, its lines as the core finds them", async () => {
    const dir = lived();
    branch(dir, "wt/send", {
      "src/job.ts": t(
        "// jobs",
        "export function send() {",
        "  return 100",
        "}",
        "",
        "export function mail() {",
        "  return 20",
        "}",
        ""
      ),
    });
    const { json } = await start(dir);
    // "top" added the comment right above send, which is part of it
    expect(
      subjects(await json("/api/history?path=src/job.ts&symbol=send"))
    ).toEqual(["top", "send changes", "base"]);
    expect(
      await json("/api/history?path=src/job.ts&symbol=mail")
    ).toMatchObject({ lines: [6, 8], cut: false });
    expect(
      subjects(await json("/api/history?path=src/job.ts&symbol=mail"))
    ).toEqual(["mail changes", "base"]);
    expect(
      subjects(await json("/api/history?path=src/job.ts&lines=1,1"))
    ).toEqual(["top"]);
    // From a side of a review
    expect(
      subjects(
        await json(
          "/api/history?path=src/job.ts&symbol=send&entry=branch:wt/send&side=head"
        )
      )
    ).toEqual(["wt/send", "top", "send changes", "base"]);
    const { history, io } = await code();
    expect(
      await history(io, dir, "src/job.ts", { symbol: "send" }, undefined, 1)
    ).toMatchObject({ commits: [{ subject: "top" }], cut: true });
  });

  test("/api/history: lines of a file with uncommitted changes, as the page numbers them, are the ones HEAD has; new ones have no commit yet", async () => {
    const dir = lived();
    // HEAD: a comment, then send on 2 to 4 and mail on 6 to 8. Here five new lines first, and mail's own line changed
    write(dir, {
      "src/job.ts": t(
        "// 1",
        "// 2",
        "// 3",
        "// 4",
        "// 5",
        "// jobs",
        "export function send() {",
        "  return 10",
        "}",
        "",
        "export function mail() {",
        "  return 200",
        "}",
        ""
      ),
    });
    const { json } = await start(dir);
    const at = `&entry=${encodeURIComponent(`worktree:${dir}`)}&side=`;
    for (const [lines, side, commits] of [
      // send's own line, and the lines of both as one
      ["8,8", "", ["send changes", "base"]],
      ["7,13", "", ["mail changes", "send changes", "base"]],
      // A changed line is the one it took the place of
      ["12,12", "", ["mail changes", "base"]],
      ["12,12", `${at}head`, ["mail changes", "base"]],
      // The new lines alone, then with the first of the old ones
      ["2,4", "", []],
      ["2,6", "", ["top"]],
      // The side before the change is HEAD's own
      ["7,7", `${at}base`, ["mail changes", "base"]],
    ] as const) {
      expect([
        lines,
        subjects(
          await json(`/api/history?path=src/job.ts&lines=${lines}${side}`)
        ),
      ]).toEqual([lines, commits]);
    }
  });

  test("/api/history refuses a bad request: 400 for a path, lines or symbol amiss; 404 for a symbol not there; lines past the end read to it", async () => {
    const { get, json } = await start(lived());
    for (const bad of [
      "/api/history?path=src/job.ts",
      "/api/history?path=..%2Fx&lines=1,1",
      "/api/history?path=src/job.ts&lines=0,1",
      "/api/history?path=src/job.ts&lines=3,2",
      "/api/history?path=src/job.ts&lines=1",
      "/api/history?path=src/job.ts&symbol=a%20b",
      "/api/history?path=src/none.ts&lines=1,1",
    ]) {
      expect([bad, (await get(bad)).status]).toEqual([bad, 400]);
    }
    expect((await get("/api/history?path=src/job.ts&symbol=nope")).status).toBe(
      404
    );
    expect(
      subjects(await json("/api/history?path=src/job.ts&lines=1,999"))
    ).toEqual(["top", "mail changes", "send changes", "base"]);
  });

  /** A retry added, written about, then dropped. */
  const searched = () => {
    const dir = repo({
      "src/job.ts": "export function send() {}\n",
      "docs/a.md": "x\n",
    });
    commit(
      dir,
      { "src/job.ts": "export function send() { retryOnce() }\n" },
      "add a retry"
    );
    commit(dir, { "docs/a.md": "retryOnce is gone\n" }, "doc it");
    commit(
      dir,
      { "src/job.ts": "export function send() {}\n" },
      "drop the Retry"
    );
    return dir;
  };

  test("/api/commits: history search, by git log -G for what the lines added or removed held, --grep for the message, in the paths asked", async () => {
    const dir = searched();
    const { json } = await start(dir);
    expect(subjects(await json("/api/commits?contents=retryOnce"))).toEqual([
      "drop the Retry",
      "doc it",
      "add a retry",
    ]);
    expect(
      subjects(await json("/api/commits?contents=retryOnce&path=src/"))
    ).toEqual(["drop the Retry", "add a retry"]);
    // As written, not as a regular expression
    expect(
      subjects(
        await json(`/api/commits?contents=${encodeURIComponent("retryOnce()")}`)
      )
    ).toEqual(["drop the Retry", "add a retry"]);
    expect(subjects(await json("/api/commits?message=retry"))).toEqual([
      "drop the Retry",
      "add a retry",
    ]);
    expect(
      subjects(
        await json("/api/commits?message=retry&contents=retryOnce&path=docs/")
      )
    ).toEqual([]);
    const { commitsWith } = await code();
    expect(await commitsWith(dir, { contents: "retryOnce" }, 2)).toMatchObject({
      commits: [{ subject: "drop the Retry" }, { subject: "doc it" }],
      cut: true,
    });
    // By the words a file has, no program of the repo's git config run on them
    git(dir, "config", "diff.loud.textconv", "touch ran; tr a-z A-Z <");
    write(dir, { ".gitattributes": "* diff=loud\n" });
    const found = await commitsWith(dir, { contents: "retryOnce" });
    expect(found.commits.length).toBeGreaterThan(0);
    expect(existsSync(`${dir}/ran`)).toBe(false);
  });

  test("/api/commits refuses a bad request: 400 for nothing to look for, too long a word, or an unsafe path", async () => {
    const { get } = await start(searched());
    for (const bad of [
      "/api/commits",
      "/api/commits?path=src/",
      `/api/commits?contents=${"x".repeat(501)}`,
      "/api/commits?contents=x&path=..%2Fx",
      `/api/commits?contents=x&path=${encodeURIComponent(":(top)x")}`,
    ]) {
      expect([bad, (await get(bad)).status]).toEqual([bad, 400]);
    }
  });

  test("/api/commits: a newer search in the repo stops the one still running, as its request's end does; git ended, never read to its end", async () => {
    // A long history, each commit changing every line, so git log -G takes a while
    const dir = repo({ "a.ts": "0\n" });
    let stream = "";
    for (let i = 1; i <= 2000; i++) {
      const text = Array.from({ length: 200 }, (_, k) => `${k} ${i}`).join(
        "\n"
      );
      stream += `commit refs/heads/main\ncommitter t <t@t> ${1_700_000_000 + i} +0000\ndata 2\nc\n${i === 1 ? "from refs/heads/main^0\n" : ""}M 644 inline a.ts\ndata ${Buffer.byteLength(text)}\n${text}\n\n`;
    }
    execFileSync("git", ["-C", dir, "fast-import", "--quiet"], {
      input: stream,
    });
    const { commitsWith } = await code();
    const gone = new AbortController();
    const search = commitsWith(dir, { contents: "nowhere" }, 50, gone.signal);
    gone.abort();
    await expect(search).rejects.toThrow(/abort/i);
    const { get } = await start(dir);
    const answers = await Promise.all(
      ["nowhere", "elsewhere"].map(
        async (w) => (await get(`/api/commits?contents=${w}`)).status
      )
    );
    expect(answers.sort()).toEqual([200, 400]);
  });
});
