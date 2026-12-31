import { spawnSync } from "node:child_process";
import { realpathSync, writeFileSync } from "node:fs";
import { basename } from "node:path";

import type { Tour, TourStep } from "@treefy/core";
import * as fx from "@treefy/core/test/fixture";
import { t } from "@treefy/core/test/shape";
import {
  prereview,
  saveNote,
  savePrereview,
  saveTour,
  tour,
} from "@treefy/local/shared/notes";
import { arrange } from "@treefy/local/shared/tasks";
import { describe, expect, test } from "vitest";

import { CLI } from "../shared/fixture";
import { run, workspace, note, TOUR, PRE } from "../shared/workspace";

/** The id of a flag of the change in a folder, the first or the one that names a file, as treefy flags gives it. */
const idOf = (dir: string, file = "") =>
  (
    JSON.parse(run(["flags", "wt/send", "--json"], dir)[1]) as {
      id: string;
      text: string;
    }[]
  ).find((f) => f.text.includes(file))!.id;

/** What a branch with no line in the merge order is asked for, and one that has it. */
const ORDER =
  '- No line in the merge order: say it in one sentence with treefy task set --says "<what it does>", and --after <branch> for each branch that has to merge before it';
const LINE = ["task", "--says", "An empty batch is no longer sent."];

test("a small change needs no tour, but with a must-read node or 150 lines; and a pre-review stands over tests, comments and clean merges, which are named (ADR-175)", () => {
  const doc = (sign = "") =>
    `# Jobs\n\n\`\`\`tree\n${sign && "Legend: ① must read\n"}jobs\n└── ${sign}send it → src/job.ts#send\n\`\`\`\n`;
  const job = (n: number, says = "") =>
    `${says}export function send(n: number) {\n${"  n += 1;\n".repeat(n)}  return n;\n}\n`;
  const dir = fx.repo({ "docs/index.md": doc(), "src/job.ts": job(0) });
  const asked = () => run(["ready"], dir)[1];
  const TOUR_ASKED = "- No tour: ";
  fx.branch(dir, "wt/small", { "src/job.ts": job(3) });
  fx.git(dir, "checkout", "-q", "wt/small");
  expect(asked()).not.toContain(TOUR_ASKED);
  expect(asked()).toContain("- No pre-review: ");
  savePrereview(`${dir}/.git/treefy`, {
    entry: "branch:wt/small",
    steps: [
      { at: { file: "src/job.ts" }, call: "✓", text: "Fine.", title: "It" },
    ],
    title: "Read",
    written: new Date(Date.now() + 1000).toISOString(),
  });
  const later = (files: fx.Files, title: string) => {
    process.env.GIT_COMMITTER_DATE = `${Math.floor(Date.now() / 1000) + 60} +0000`;
    fx.commit(dir, files, title);
    delete process.env.GIT_COMMITTER_DATE;
  };
  later({ "test/job.test.ts": "send(1);\n" }, "test: send");
  later({ "src/job.ts": job(3, "// Sends it\n") }, "docs: why");
  const said = asked();
  expect(said).not.toContain("pre-review is older");
  expect(said).toMatch(
    /Not read by the pre-review, as they change nothing it says: \w{8} test: send \(tests alone\), \w{8} docs: why \(comments alone\)/
  );
  later({ "src/job.ts": job(4, "// Sends it\n") }, "fix: one more");
  expect(asked()).toContain("- The pre-review is older than");
  fx.git(dir, "checkout", "-q", "main");
  for (const [name, files] of [
    ["wt/long", { "src/job.ts": job(151) }],
    ["wt/must", { "docs/index.md": doc("① "), "src/job.ts": job(2) }],
  ] as const) {
    fx.branch(dir, name, files);
    fx.git(dir, "checkout", "-q", name);
    expect([name, asked().includes(TOUR_ASKED)]).toEqual([name, true]);
    fx.git(dir, "checkout", "-q", "main");
  }
});

test("cases that don't say where they are in their function are told once for it, in next too, and hold nothing back (ADR-163)", () => {
  const dir = fx.repo({
    "src/job.ts": "export function send(n: number) {\n  return n;\n}\n",
    "docs/index.md":
      "# Jobs\n\n```tree\njobs\n└── send it → src/job.ts#send\n```\n",
  });
  fx.branch(dir, "wt/cases", {
    "src/job.ts":
      "export function send(n: number) {\n  if (!n) {\n    return;\n  }\n  return n;\n}\n",
    "docs/index.md":
      "# Jobs\n\n```tree\njobs\n└── send it → src/job.ts#send\n    ├── nothing there\n    └── a few\n```\n",
  });
  fx.git(dir, "checkout", "-q", "wt/cases");
  const asks =
    "2 cases of docs/index.md#send it don't say where in src/job.ts#send: end the line of each that has one place there with # and the first words of its code in backticks: treefy node set 'docs/index.md#<case>' '<its line> #`<words>`'";
  expect(run(["ready"], dir)[1]).toContain(
    `Easier to read with, and nothing waits on it:\n- ${asks}\n  - nothing there\n  - a few\n`
  );
  const { left, also } = JSON.parse(run(["ready", "--json"], dir)[1]);
  expect(also).toHaveLength(1);
  expect(JSON.stringify(left)).not.toContain("don't say where");
  expect(run(["next"], dir)[1]).toContain(`- ${asks}\n`);
  fx.write(dir, {
    "docs/index.md":
      "# Jobs\n\n```tree\njobs\n└── send it → src/job.ts#send\n    ├── nothing there #`if (!n)`\n    └── a few #`return n`\n```\n",
  });
  fx.commit(dir, {}, "say where");
  expect(run(["ready"], dir)[1]).not.toContain("Easier to read");
});

describe("treefy ready reads the change's place in the merge order (ADR-139)", () => {
  const left = (dir: string) => run(["ready"], dir)[1];

  test("a branch wants its sentence; what waits for it can't be what it waits for", () => {
    const { ws, wt } = workspace();
    expect(left(wt)).toContain("- No line in the merge order: say it in one");
    run(LINE, wt);
    expect(left(wt)).not.toContain("merge order");
    fx.branch(ws, "wt/other", { "a.md": "a\n" });
    run([...LINE, "--after", "wt/other"], wt);
    expect(left(wt)).not.toContain("It waits for work that waits for it");
    run(
      ["task", "wt/other", "--says", "Another thing.", "--after", "wt/send"],
      ws
    );
    expect(left(wt)).toContain(
      "- It waits for work that waits for it: one of them merges first: treefy task set --after <branch>, or --after none\n  - wt/other"
    );
  });

  test("three that wait for each other in a ring are each told, one waiting for none of them isn't", () => {
    const { ws } = workspace();
    for (const b of ["wt/a", "wt/b", "wt/c", "wt/d"]) {
      fx.branch(ws, b, { [`${b.slice(3)}.md`]: "x\n" });
    }
    for (const [b, after] of [
      ["wt/a", "wt/b"],
      ["wt/b", "wt/c"],
      ["wt/c", "wt/a"],
      ["wt/d", "wt/a"],
    ] as const) {
      run(["task", b, "--says", "A thing.", "--after", after], ws);
    }
    const told = (b: string) =>
      run(["ready", b], ws)[1].match(
        /It waits for work that waits for it.*\n {2}- (.*)/
      )?.[1];
    expect(["wt/a", "wt/b", "wt/c", "wt/d"].map(told)).toEqual([
      "wt/b",
      "wt/c",
      "wt/a",
      undefined,
    ]);
  });
});

test("a repo inside a repo inside is its own: its code isn't explained by its parent's flow, nor walked by its parent's step", () => {
  const ui = fx.repo({ "a.ts": "a\n" });
  const libs = fx.repo({ "b.ts": "b\n" });
  fx.git(libs, "submodule", "add", "-q", ui, "ui");
  fx.commit(libs, {}, "add ui");
  const ws = fx.repo({ "c.md": "c\n" });
  fx.git(ws, "submodule", "add", "-q", libs, "libs");
  fx.git(ws, "submodule", "update", "-q", "--init", "--recursive");
  fx.commit(ws, {}, "add libs");
  const code = Array.from({ length: 30 }, (_, i) => `let a${i};\n`).join("");
  fx.branch(`${ws}/libs/ui`, "wt/deep", { "ui.ts": code });
  fx.branch(`${ws}/libs`, "wt/deep", {
    "docs/index.md":
      "# Libs\n\n```tree\nlibs\n└── send it → src/send.ts\n```\n",
    "src/send.ts": code,
  });
  expect(run(["ready", "wt/deep"], ws)[1]).toContain(
    "- No flow explains any of its code in libs/ui, so its trees are empty"
  );
  // Its flag is its own part's, never its parent's too
  expect(run(["ready", "wt/deep"], ws)[1]!.match(/open flags? in .*/g)).toEqual(
    [expect.stringContaining("open flag in libs/ui")]
  );
  run(
    ["tour", "wt/deep", "--write", "-"],
    ws,
    "# Deep\n\nTwo repos.\n\n## Below\ncode: libs/ui/ui.ts:1\n\nHere.\n"
  );
  expect(run(["ready", "wt/deep"], ws)[1]).toContain(
    "The tour has no step in libs:"
  );
});

test("a change no flow explains wants its flow, whatever its flags are answered with; a few lines, or one node on any of it, don't", () => {
  const lines = (n: number) =>
    Array.from({ length: n }, (_, i) => `export const a${i} = ${i};\n`).join(
      ""
    );
  const left = (files: Record<string, string>) => {
    const dir = fx.repo({ "a.ts": "a\n" });
    fx.branch(dir, "wt/big", files);
    fx.git(dir, "checkout", "-q", "wt/big");
    return run(["ready"], dir)[1];
  };
  const NONE = "- No flow explains any of its code, so its trees are empty: ";
  expect(left({ "src/pour.ts": lines(30) })).toContain(NONE);
  expect(left({ "src/pour.ts": lines(20) })).not.toContain(NONE);
  expect(left({ "src/pour.test.ts": lines(30) })).not.toContain(NONE);
  expect(
    left({
      "docs/index.md": t(
        "# Tea",
        "",
        "```tree",
        "Tea",
        "└── pour → src/pour.ts",
        "```",
        ""
      ),
      "src/pour.ts": lines(30),
      "src/other.ts": lines(30),
    })
  ).not.toContain(NONE);
});

test("with git set to show signatures in its log, a signed commit still says when the change was last made: an older tour is old", () => {
  const { wt, store } = workspace();
  run(["tour", "--write", "-"], wt, TOUR);
  const walk = tour(store, "branch:wt/send")!;
  saveTour(store, { ...walk, written: "2000-01-01T00:00:00.000Z" });
  // The branch's commit again, signed by no key git knows here: it says so before the date
  const [head, ...words] = fx
    .git(wt, "cat-file", "commit", "HEAD")
    .split("\n\n");
  const file = `${fx.scratch()}/commit`;
  writeFileSync(
    file,
    [
      `${head}\ngpgsig -----BEGIN SSH SIGNATURE-----\n \n bm9uZQ==\n -----END SSH SIGNATURE-----`,
      ...words,
    ].join("\n\n")
  );
  const signed = fx.git(wt, "hash-object", "-t", "commit", "-w", file).trim();
  fx.git(wt, "update-ref", "refs/heads/wt/send", signed);
  fx.git(wt, "config", "log.showSignature", "true");
  expect(fx.git(wt, "log", "-1", "--format=%ct")).toContain("No signature");
  expect(run(["ready"], wt)[1]).toContain(
    "- The tour is older than the change's last commit"
  );
});

test("a repo the branch is merged in already asks for nothing: no tour step there, no word on whose PR goes first", () => {
  const { ws, wt } = workspace();
  fx.git(
    ws,
    "submodule",
    "add",
    "-q",
    fx.repo({ "src/app.ts": "run()\n" }),
    "app"
  );
  fx.git(ws, "commit", "-qm", "add app");
  // Its branch stands where main does: all of it is in
  fx.git(`${ws}/app`, "branch", "wt/send");
  run(LINE, wt);
  run(["tour", "--write", "-"], wt, TOUR);
  const left = run(["ready"], wt)[1];
  expect(left).not.toContain("no step in");
  expect(left).not.toContain("which of its PRs");
});

describe("a change with nothing to review", () => {
  test("a clean checkout, and a branch that stands where its base does, ask for nothing and pass", () => {
    const dir = fx.repo({ "a.ts": "a\n" });
    expect(run(["ready"], dir)).toEqual([
      0,
      `Nothing to review in worktree:${dir}: nothing changed there.\n`,
    ]);
    fx.git(dir, "branch", "wt/new");
    for (const name of ["main", "wt/new"]) {
      expect(run(["ready", `branch:${name}`], dir)).toEqual([
        0,
        `Nothing to review in branch:${name}: nothing changed there.\n`,
      ]);
    }
    expect(run(["next"], dir)[1]).toMatch(/^Nothing to do now in worktree:/);
  });

  test("submodules moved and nothing else: said so, and it passes; a file beside them is a change", () => {
    const ws = fx.repo({ "README.md": "workspace\n" });
    for (const name of ["lib", "app"]) {
      const inner = fx.repo({ "a.ts": "a\n" });
      fx.git(ws, "submodule", "add", "-q", inner, name);
    }
    fx.git(ws, "commit", "-qm", "add both");
    fx.git(ws, "checkout", "-qb", "wt/bump");
    const bump = (...names: string[]) => {
      for (const name of names) {
        fx.git(`${ws}/${name}`, "commit", "-qm", "next", "--allow-empty");
      }
      fx.git(ws, "commit", "-qam", "bump");
      return run(["ready"], ws);
    };
    expect(bump("lib")).toEqual([
      0,
      "Nothing to review in branch:wt/bump: only 1 submodule moved.\nNeeds no node: 1 submodule, by rule\n",
    ]);
    expect(bump("app")[1]).toContain("only 2 submodules moved.");
    fx.write(ws, { "run.ts": "run()\n" });
    fx.git(ws, "add", "run.ts");
    expect(bump("lib")).toEqual([
      1,
      expect.stringMatching(/- No pre-review: [^]*- No line/),
    ]);
  });

  test("a tree doc changed alone is a change; and a note left open on one with nothing in it still is", () => {
    const dir = fx.repo({
      "docs/index.md": t("# Tea", "", "```tree", "Tea", "└── pour", "```", ""),
    });
    fx.write(dir, {
      "docs/index.md": t(
        "# Tea",
        "",
        "```tree",
        "Tea",
        "└── pour it",
        "```",
        ""
      ),
    });
    expect(run(["ready"], dir)[1]).toContain("- No pre-review: ");
    fx.git(dir, "checkout", "-q", ".");
    saveNote(
      `${dir}/.git/treefy`,
      note("n1", "s1", 0, { entry: `worktree:${dir}` })
    );
    const [code, said] = run(["ready"], dir);
    expect(code).toBe(1);
    expect(said).toContain("- 1 open note on it: ");
    expect(said).not.toContain("tour");
  });
});

describe("treefy notes and treefy tour", () => {
  /** gh, faked: a repo's PR for wt/send is what <bin>/<its folder>.json holds, none without it; and the CLI and treefy ready, run with it from `cwd`. */
  const faked = (cwd: string) => {
    const bin = fx.scratch();
    writeFileSync(
      `${bin}/gh`,
      `#!/bin/sh\n[ "$*" = "pr view wt/send --json baseRefName,body,comments,headRefName,headRefOid,state,url" ] && cat "${bin}/$(basename "$(pwd -P)").json" 2>/dev/null || exit 1\n`,
      { mode: 0o755 }
    );
    const cli = (words: string[], at = cwd) => {
      const done = spawnSync("bun", [`${CLI}`, ...words], {
        cwd: at,
        encoding: "utf-8",
        env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
      });
      return [done.status, done.stdout + done.stderr];
    };
    const ready = (words: string[] = [], at = cwd) =>
      cli(["ready", ...words], at);
    return { bin, cli, ready };
  };

  test("a PR gh couldn't read is left to read, never taken for none; with none, or off GitHub, nothing is said of one", () => {
    const { wt } = workspace();
    const { bin, ready } = faked(wt);
    const says = (words: string) =>
      writeFileSync(`${bin}/gh`, `#!/bin/sh\necho '${words}' >&2\nexit 1\n`, {
        mode: 0o755,
      });
    says("error connecting to api.github.com");
    expect(ready()[1]).not.toContain("GitHub");
    fx.git(wt, "remote", "set-url", "origin", "https://github.com/o/lib.git");
    expect(ready()).toEqual([
      1,
      expect.stringContaining(
        `- Its PR couldn't be read from GitHub, so what its body lacks isn't known: gh said "error connecting to api.github.com": run treefy ready again once it answers\n`
      ),
    ]);
    says('no pull requests found for branch "wt/send"');
    expect(ready()[1]).not.toContain("GitHub");
    // Ended with no word, and on a company's own GitHub
    fx.git(wt, "remote", "set-url", "origin", "git@github.tea.example:o/l.git");
    writeFileSync(`${bin}/gh`, "#!/bin/sh\nexit 4\n");
    expect(ready()[1]).toContain('gh said "nothing, and ended with 4"');
  });

  test("a branch named by a number has its own PR read, never the PR of that number, as gh would take it", () => {
    const { wt } = workspace();
    fx.git(wt, "branch", "-m", "412");
    const { bin, cli } = faked(wt);
    const pr = (headRefName: string, headRefOid?: string) =>
      writeFileSync(
        `${bin}/gh`,
        `#!/bin/sh\ncat <<'EOF'\n${JSON.stringify({
          baseRefName: "main",
          headRefName,
          headRefOid,
          body: "Theirs.",
          comments: [],
          state: "OPEN",
          url: "https://github.com/o/lib/pull/412",
        })}\nEOF\n`,
        { mode: 0o755 }
      );
    pr("wt/other");
    expect(cli(["ready"])[1]).not.toContain("The PR's flows");
    pr("412");
    expect(cli(["ready"])[1]).toContain("The PR's flows");
    // And whether GitHub has what's here
    const at = (rev: string) => fx.git(wt, "rev-parse", rev).trim();
    pr("412", at("HEAD"));
    expect(cli(["ready"])[1]).not.toContain("pushed");
    pr("412", at("HEAD~"));
    expect(cli(["ready"])[1]).toContain("- 1 commit not pushed to the PR: ");
    pr("412", "1".repeat(40));
    expect(cli(["ready"])[1]).toContain(
      "- GitHub has the PR at another commit than the branch here: git fetch"
    );
  });

  test("treefy ready lists at once what's left before a change is ready to merge: open flags, its PR body's flows, its tour and pre-review, their ✗ calls and its open notes; a worktree named by its path reads as treefy run in it", () => {
    const { ws, wt, store } = workspace();
    // A script no node names: a flag
    fx.commit(wt, { "scripts/job.ts": "send([1])\n" }, "send one");
    const { bin, ready } = faked(wt);
    const pr = `${bin}/lib.json`;
    const FLAG = "scripts/job.ts: 1 hunk no node explains";
    const flagged = [
      '- 1 open flag: fix what each points at, or keep an answer to it with treefy flag set <id> "<why>", for the PR body: why the code needs no node, not that no doc covers it yet',
      `  - ${idOf(wt)} ${FLAG}`,
    ];
    // Once its PR answers it: said apart from what's left, with the agent's reason
    const EXCUSED = [
      "Needs no node: 1 file excused by its agent:",
      "  - lib/scripts/job.ts → the script only calls it",
    ];
    const NONE = [
      "- No pre-review: have a fresh agent write one with treefy prereview set, on stdin",
    ];
    expect(ready()).toEqual([
      1,
      t("Left in branch:wt/send:", ...flagged, ...NONE, ORDER, ""),
    ]);
    // Named by its path, from lib's own checkout, the worktree reads as treefy run in it: its branch, which has commits of its own;
    // worktree:<path> still names its uncommitted changes, none here
    const PATH = "../worktrees/wt-lib-send";
    expect(ready([PATH], `${ws}/lib`)).toEqual(ready());
    expect(ready([`worktree:${wt}`])).toEqual([
      0,
      t(`Nothing to review in worktree:${wt}: nothing changed there.`, ""),
    ]);

    const file = `${fx.scratch()}/tour.md`;
    writeFileSync(file, TOUR);
    run(["tour", "--write", file, PATH], `${ws}/lib`);
    writeFileSync(file, PRE);
    run(["prereview", "--write", file], wt);
    run(LINE, wt);
    saveNote(
      store,
      note("n-open", "s1", 1, { text: "Log the skipped batch.\n\nOnce." })
    );
    saveNote(
      store,
      note("n-done", "s1", 2, { resolved: "2026-11-25T11:00:00.000Z" })
    );
    saveNote(store, note("n-other", "s2", 3, { entry: "branch:main" }));
    const NOTED = [
      '- 1 open note on it: act on each, then treefy note set <id> --resolve --reply "<what you did>"',
      "  - n-open: Log the skipped batch.",
    ];
    expect(ready()).toEqual([
      1,
      t(
        "Left in branch:wt/send:",
        ...flagged,
        "- 1 place the pre-review calls ✗: fix each and pre-review again, or say why in the PR body",
        "  - The guard (lib/docs/job.md › send it)",
        ...NOTED,
        ""
      ),
    ]);

    // A commit after them: both are older than the change, and the old pre-review's calls no longer count
    const before = (x: Tour): Tour => ({
      ...x,
      written: "2000-01-01T00:00:00.000Z",
    });
    saveTour(store, before(tour(store, "branch:wt/send")!));
    savePrereview(store, before(prereview(store, "branch:wt/send")!));
    expect(ready()).toEqual([
      1,
      t(
        "Left in branch:wt/send:",
        ...flagged,
        "- The tour is older than the change's last commit: set right the steps it made wrong with treefy tour set <step>; where it still holds, say so with treefy tour get | treefy tour set",
        "- The pre-review is older than the change's last commit: have a fresh agent pre-review it again",
        ...NOTED,
        ""
      ),
    ]);

    // Its PR answers the flag, but its flows are out of date; then the body as treefy review --body writes it now
    const body = run(["review", "--body"], wt)[1].replace(
      `- ${FLAG}`,
      `- ${FLAG} → the script only calls it`
    );
    const opened = (text: string, base = "main", comments: string[] = []) =>
      writeFileSync(
        pr,
        JSON.stringify({
          baseRefName: base,
          headRefName: "wt/send",
          body: text,
          comments: comments.map((x) => ({ body: x })),
          state: "OPEN",
          url: "https://github.com/o/lib/pull/1",
        })
      );
    opened(body.replace("send it", "send"));
    writeFileSync(file, TOUR);
    run(["tour", "--write", file], wt);
    writeFileSync(
      file,
      t("# Fine", "", "## ✓ The guard", "at: docs/job.md › send it", "")
    );
    run(["prereview", "--write", file], wt);
    run(LINE, wt);
    // Its PR open, its place among the others is an agent's to say (ADR-146)
    expect(ready()[1]).toContain(
      "- Nobody gave it a place in the merge order: treefy order lists every open PR's work; arrange it with treefy order set <branch> <branch> …, all of them, the first to merge first\n"
    );
    arrange(store, ["wt/send"]);
    run(["notes", "--resolve", "n-open"], wt);
    expect(ready()).toEqual([
      1,
      t(
        "Left in branch:wt/send:",
        "- The PR's flows are out of date: write its body again with treefy review --body, your own words above it, then gh pr edit; and the comments they continue in, from treefy review --comments <folder>",
        ...EXCUSED,
        ""
      ),
    ]);
    opened(body.replaceAll("\n", "\r\n"));
    const NOTHING = [
      0,
      t(
        "Nothing left in branch:wt/send: no open flag, its tour and pre-review current, its place in the merge order said, no open note.",
        ...EXCUSED,
        ""
      ),
    ];
    expect(ready()).toEqual(NOTHING);
    // Flows past a body's room continue in comments headed Flow, continued (ADR-128): each doc shown whole in the body or one of
    // them counts; a comment headed otherwise doesn't
    const [at, end] = [body.indexOf("### "), body.indexOf("## Flags")];
    const shown = body.slice(at, end);
    const rest = body.slice(0, at) + body.slice(end);
    opened(rest, "main", [
      "Looks good",
      `## Flow, continued (1/1)\r\n\r\n${shown}`,
    ]);
    expect(ready()).toEqual(NOTHING);
    opened(rest, "main", [`Older notes\n\n${shown}`]);
    expect(ready()[1]).toContain("- The PR's flows are out of date");
    // A PR with over a megabyte of conversation is still the change's PR, its body read
    opened(
      body,
      "main",
      Array.from({ length: 20 }, () => "A bot's words. ".repeat(4000))
    );
    expect(ready()).toEqual(NOTHING);
    opened(body);
    // One tour and one pre-review cover the branch in every repo of the workspace: written by another repo's agent with no step in lib,
    // they miss lib's part
    const [whole, judged] = [
      tour(store, "branch:wt/send")!,
      prereview(store, "branch:wt/send")!,
    ];
    const map = { doc: "docs/index.md", node: "uploads" };
    saveTour(store, {
      ...whole,
      steps: [{ title: "The map", at: map, text: "" }],
    });
    savePrereview(store, {
      ...judged,
      steps: [{ title: "The map", at: map, text: "", call: "✓" }],
    });
    expect(ready()).toEqual([
      1,
      t(
        "Left in branch:wt/send:",
        "- The tour has no step in lib: one tour covers the whole change: add a step there with treefy tour add",
        "- The pre-review has no step in lib: one covers the whole change: have a fresh agent add its calls there with treefy prereview add",
        ...EXCUSED,
        ""
      ),
    ]);
    saveTour(store, whole);
    savePrereview(store, judged);
    // A PR stacked on another branch is read since that branch, as treefy check reads its body: here only the script, no flow. Since
    // origin's, which GitHub compares against: the local one is behind
    fx.git(wt, "branch", "wt/base", "HEAD~2");
    fx.git(wt, "update-ref", "refs/remotes/origin/wt/base", "HEAD~1");
    const answers = t(
      "## Flags",
      "",
      `- ${FLAG} → the script only calls it`,
      ""
    );
    opened(answers, "wt/base");
    expect(ready()).toEqual(NOTHING);
    // Its remedy names the PR's base, so the body it writes is the one ready compares
    fx.git(wt, "branch", "wt/old", "main");
    fx.git(wt, "update-ref", "refs/remotes/origin/wt/old", "main");
    opened(answers, "wt/old");
    expect(ready()[1]).toContain(
      "write its body again with treefy review --body commit:origin/wt/old..wt/send, your own words"
    );
    opened(answers);
    expect(ready()).toEqual([
      1,
      t(
        "Left in branch:wt/send:",
        "- The PR's flows are out of date: write its body again with treefy review --body, your own words above it, then gh pr edit; and the comments they continue in, from treefy review --comments <folder>",
        ...EXCUSED,
        ""
      ),
    ]);
    // A closed PR answers nothing
    writeFileSync(pr, JSON.stringify({ body, state: "CLOSED" }));
    expect(ready()).toEqual([1, t("Left in branch:wt/send:", ...flagged, "")]);
  });

  test("a stacked PR's branch and its base that share their names with tags are read, and named, as the branches", () => {
    const dir = fx.repo({ "a.ts": "a\n" });
    fx.branch(dir, "wt/base", { "src/one.ts": "one\n" });
    fx.git(dir, "checkout", "-qb", "wt/send", "wt/base");
    fx.commit(dir, {
      "src/two.ts": "two\n",
      "docs/tea.md": t("# Tea", "", "```tree", "Tea", "└── pour", "```", ""),
    });
    for (const tag of ["wt/base", "wt/send"]) {
      fx.git(dir, "tag", tag, "main");
    }
    const { bin, cli, ready } = faked(dir);
    writeFileSync(
      `${bin}/${basename(dir)}.json`,
      JSON.stringify({
        baseRefName: "wt/base",
        headRefName: "wt/send",
        body: "",
        comments: [],
        state: "OPEN",
        url: "https://github.com/o/tea/pull/2",
      })
    );
    const [, left] = ready();
    expect(left).toContain(" src/two.ts: 1 hunk no node explains\n");
    expect(left).not.toContain("src/one.ts");
    // The command it says to run reads the same change
    const word = /treefy review --body (commit:\S+),/.exec(String(left))![1]!;
    const files = JSON.parse(String(cli(["review", "--json", word])[1])).files;
    expect(files.map((f: { path: string }) => f.path)).toEqual(["src/two.ts"]);
  });

  test("treefy ready covers the whole change: every repo its branch is in, each one's flags answered by that repo's own PR, one tour and one pre-review with a step in each", () => {
    const { ws, wt, store } = workspace();
    // app, a second repo of the workspace, on the same branch: a file no node explains
    fx.git(
      ws,
      "submodule",
      "add",
      "-q",
      fx.repo({ "src/app.ts": "run()\n" }),
      "app"
    );
    fx.commit(ws, {}, "add app");
    fx.git(`${ws}/app`, "checkout", "-qb", "wt/send");
    fx.commit(`${ws}/app`, { "src/app.ts": "run(1)\n" }, "run one");
    const { bin, cli, ready } = faked(wt);
    const APP = "src/app.ts: 1 hunk no node explains";
    const EXCUSED = [
      "Needs no node: 1 file excused by its agent:",
      "  - app/src/app.ts → a call only",
    ];
    expect(ready()).toEqual([
      1,
      t(
        "Left in branch:wt/send:",
        '- 1 open flag in app: fix what each points at, or keep an answer to it with treefy flag set <id> "<why>", for the PR body: why the code needs no node, not that no doc covers it yet',
        `  - ${idOf(wt)} ${APP}`,
        "- No pre-review: have a fresh agent write one with treefy prereview set, on stdin",
        ORDER.replace(
          ", and",
          " --repos app,lib (the repo whose PR merges first, first), and"
        ),
        ""
      ),
    ]);
    // From the workspace's top, by the branch's name: the same change
    expect(ready(["wt/send"], ws)).toEqual(ready());

    // app's own PR answers its flag; a tour and a pre-review with a step in lib only miss app
    writeFileSync(
      `${bin}/app.json`,
      JSON.stringify({
        baseRefName: "main",
        headRefName: "wt/send",
        body: `- ${APP} → a call only`,
        comments: [],
        state: "OPEN",
        url: "https://github.com/o/app/pull/2",
      })
    );
    const lib = {
      title: "Send",
      at: { doc: "lib/docs/job.md", node: "send it" },
      text: "",
    };
    const app = { title: "Run", at: { file: "app/src/app.ts" }, text: "" };
    const both = (steps: TourStep[]) => {
      const written = new Date().toISOString();
      saveTour(store, {
        entry: "branch:wt/send",
        title: "Send",
        steps,
        written,
      });
      savePrereview(store, {
        entry: "branch:wt/send",
        title: "Send",
        steps: steps.map((s) => ({ ...s, call: "✓" as const })),
        written,
      });
    };
    run(LINE, wt);
    arrange(store, ["wt/send"]);
    // A PR in each of two repos: which merges first is the agent's to say
    expect(ready()[1]).toContain(
      "- It changes app and lib, and nothing says which of its PRs merges first: treefy task set --repos app,lib, the first to merge first"
    );
    run(["task", "--repos", "lib,app"], wt);
    both([lib]);
    expect(ready()).toEqual([
      1,
      t(
        "Left in branch:wt/send:",
        "- The tour has no step in app: one tour covers the whole change: add a step there with treefy tour add",
        "- The pre-review has no step in app: one covers the whole change: have a fresh agent add its calls there with treefy prereview add",
        ...EXCUSED,
        ""
      ),
    ]);
    both([lib, app]);
    const NOTHING: [number, string] = [
      0,
      t(
        "Nothing left in branch:wt/send: no open flag, its tour and pre-review current, its place in the merge order said, no open note.",
        ...EXCUSED,
        ""
      ),
    ];
    expect(ready()).toEqual(NOTHING);

    // The workspace on the branch too: its own PR answers the whole change's flags, and shows the flows no other PR of the branch
    // does (ADR-128): lib's, which has no PR, linking app's in place of its flows
    fx.git(ws, "checkout", "-qb", "wt/send");
    fx.commit(ws, { "notes.txt": "x\n" }, "a note");
    both([lib, app, { title: "Note", at: { file: "notes.txt" }, text: "" }]);
    const home = `${bin}/${basename(realpathSync(ws))}.json`;
    const said = (text: string) =>
      writeFileSync(
        home,
        JSON.stringify({
          baseRefName: "main",
          headRefName: "wt/send",
          body: text,
          comments: [],
          state: "OPEN",
          url: "https://github.com/o/ws/pull/3",
        })
      );
    // app's own PR gives its flag's answer already, so the whole's body does too
    const whole = (
      cli(["review", "--body", "wt/send"], ws)[1] as string
    ).replace(/^(- notes\.txt: .*)$/m, "$1 → a note");
    expect(whole).toContain(`- app/${APP} → a call only\n`);
    expect(whole).toContain(
      "## Flow\n\n- app: its flows are in its own PR, https://github.com/o/app/pull/2\n\n<details>\n<summary>1 flow: "
    );
    said(whole);
    // The workspace's pointer to a repo needs no node by rule, counted by kind; its note's flag, its agent's word
    const SPARE = [
      "Needs no node: 1 submodule, by rule; 2 files excused by its agent:",
      "  - notes.txt → a note",
      ...EXCUSED.slice(1),
    ];
    const DONE = [0, t(NOTHING[1].split("\n")[0]!, ...SPARE, "")];
    expect(ready()).toEqual(DONE);
    // With no PR of its own, the workspace lists only what no PR answers: app's flag is answered in app's
    writeFileSync(home, JSON.stringify({ state: "CLOSED" }));
    expect(ready()).toEqual([
      1,
      t(
        "Left in branch:wt/send:",
        `- 1 open flag in ${basename(ws)}: fix what each points at, or keep an answer to it with treefy flag set <id> "<why>", for the PR body: why the code needs no node, not that no doc covers it yet`,
        `  - ${idOf(ws, "notes.txt")} notes.txt: 1 hunk no node explains`,
        "Needs no node: 1 submodule, by rule; 1 file excused by its agent:",
        ...EXCUSED.slice(1),
        ""
      ),
    ]);
    const without = whole.replace(
      /### lib\/docs\/job\.md[^]*?(?=## Flags)/,
      ""
    );
    said(without);
    expect(ready()).toEqual([
      1,
      t(
        "Left in branch:wt/send:",
        `- The PR's flows in ${basename(ws)} are out of date: write its body again with treefy review --body, your own words above it, then gh pr edit; and the comments they continue in, from treefy review --comments <folder>`,
        ...SPARE,
        ""
      ),
    ]);
    // Once lib's own PR shows its flows, the workspace's needn't
    writeFileSync(
      `${bin}/lib.json`,
      JSON.stringify({
        baseRefName: "main",
        headRefName: "wt/send",
        body: cli(["review", "--body"])[1],
        comments: [],
        state: "OPEN",
        url: "https://github.com/o/lib/pull/1",
      })
    );
    expect(ready()).toEqual(DONE);
    expect(cli(["review", "--body", "wt/send"], ws)[1]).not.toContain(
      "### lib/docs/job.md"
    );
  });
});
