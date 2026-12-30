import { chmodSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, delimiter, join } from "node:path";

import type { Doubt } from "@treefy/core";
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

import { snapshot as source } from "./app/source";
import { fileKey } from "./app/types";
import type { Note, Snapshot, Tour } from "./app/types";
import { pr } from "./modules/prs/fixture";
import { io } from "./shared/io";
import {
  saveDoubt,
  saveNote,
  savePrereview,
  saveTaskLine,
  saveTour,
} from "./shared/notes";
import { arrange } from "./shared/tasks";
import { snapshot } from "./snapshot";

const JOB = t(
  "export function send(batch: string[]) {",
  "  return batch.length",
  "}",
  ""
);
const SEND = JOB.replace("batch.length", "batch.length > 0");
const LINES = t("one", "two", "three", "four", "five", "");
/** Code that could close the page's script, and a character a bad decode leaves. */
const UTIL = "export const tag = '</script><!--'\n// \uFFFD\n";
const DOC = t(
  "# Uploads",
  "",
  "```text",
  "Upload job (src/job.ts)",
  "├── tag it → `src/util.ts`",
  "└── send it → src/job.ts#send, else src/missing.ts",
  "```",
  ""
);

/** A fake build: a page with a stylesheet, the app's script, and a script from elsewhere. */
const build = () =>
  `${write(scratch(), {
    "dist/index.html": t(
      "<!doctype html><html><head>",
      '<link rel="stylesheet" crossorigin href="./app.css">',
      '<script src="https://example.com/x.js"></script>',
      '<script type="module" crossorigin src="./app.js"></script>',
      "</head><body></body></html>"
    ),
    "dist/app.css": 'body{color:red}.a:after{content:"</style>"}\n',
    "dist/app.js":
      'document.body.textContent="</script>"+window.TREEFY_SNAPSHOT\n',
  })}/dist`;

/** A repo with a branch that edits and renames, a worktree elsewhere with a change, a change of its own, and a tree doc. */
const fixture = () => {
  const dir = repo({
    "src/job.ts": JOB,
    "src/old.ts": LINES,
    "src/util.ts": UTIL,
    "docs/job.md": DOC,
  });
  branch(dir, "wt/send", {
    "src/job.ts": SEND,
    "src/old.ts": null,
    "src/new.ts": LINES.replace("five", "five!"),
  });
  commit(dir, { "README.md": "treefy\n" }, "readme");
  const other = `${scratch()}/wt-x`;
  git(dir, "worktree", "add", "-q", "-b", "wt/x", other, "main");
  write(other, { "src/job.ts": "elsewhere\n" });
  write(dir, { "src/job.ts": "on disk\n" });
  return { dir, other };
};

/** The data a page holds, as the app reads it. */
const data = (html: string) =>
  JSON.parse(
    /<script>window\.TREEFY_SNAPSHOT = (.*?)<\/script>/s.exec(html)![1]!
  ) as Snapshot;

describe("snapshot", () => {
  test("names no branch only origin has: it holds no review of one (ADR-121)", async () => {
    const { dir } = fixture();
    git(dir, "update-ref", "refs/remotes/origin/wt/theirs", "wt/send");
    git(dir, "branch", "-qD", "wt/send");
    const out = data(await snapshot(io, [dir], { commits: 1, dist: build() }));
    const p = out.projects[basename(dir)]!;
    expect(p.project.remote).toBeUndefined();
    expect(Object.keys(p.reviews)).not.toContain("branch:wt/theirs");
  });

  test("holds the project, a review of every entry, the files they read and the logs of the flows", async () => {
    const { dir, other } = fixture();
    const name = basename(dir);
    const out = data(await snapshot(io, [dir], { commits: 2, dist: build() }));
    expect(Object.keys(out.projects)).toEqual([name]);
    const p = out.projects[name]!;
    const me = `worktree:~/${name}`;
    // The other worktree is in a temp folder of its own: /tmp/treefy-…/wt-x
    const them = `worktree:${other.replace(/^\/(home\/[^/]+|tmp)\//, "~/")}`;
    const [head, first] = [
      git(dir, "rev-parse", "HEAD").trim(),
      git(dir, "rev-parse", "HEAD~").trim(),
    ];
    expect(p.project.entries.map((e) => e.id)).toEqual([
      "branch:wt/send",
      me,
      them,
      `commit:${head}`,
      `commit:${first}`,
    ]);
    expect(Object.keys(p.reviews)).toEqual(p.project.entries.map((e) => e.id));
    expect(p.reviews[me]!.target).toEqual({
      kind: "worktree",
      path: `~/${name}`,
    });
    expect(p.files).toEqual({
      [fileKey("src/job.ts", { entry: "branch:wt/send", side: "head" })]: SEND,
      [fileKey("src/job.ts", { entry: "branch:wt/send", side: "base" })]: JOB,
      [fileKey("src/new.ts", { entry: "branch:wt/send", side: "head" })]:
        LINES.replace("five", "five!"),
      [fileKey("src/old.ts", { entry: "branch:wt/send", side: "base" })]: LINES,
      [fileKey("src/job.ts", { entry: me, side: "head" })]: "on disk\n",
      [fileKey("src/job.ts", { entry: me, side: "base" })]: JOB,
      [fileKey("src/job.ts", { entry: them, side: "head" })]: "elsewhere\n",
      [fileKey("src/job.ts", { entry: them, side: "base" })]: JOB,
      [fileKey("README.md", { entry: `commit:${head}`, side: "head" })]:
        "treefy\n",
      // The first commit has no base
      [fileKey("src/job.ts", { entry: `commit:${first}`, side: "head" })]: JOB,
      [fileKey("src/old.ts", { entry: `commit:${first}`, side: "head" })]:
        LINES,
      [fileKey("src/util.ts", { entry: `commit:${first}`, side: "head" })]:
        UTIL,
      // The flows from the working tree, and the files their code references name, if there
      [fileKey("docs/job.md")]: DOC,
      [fileKey("src/util.ts")]: UTIL,
      [fileKey("src/job.ts")]: "on disk\n",
    });
    expect(Object.keys(p.logs)).toEqual(["docs/job.md"]);
    expect(p.logs["docs/job.md"]!.map((c) => c.subject)).toEqual(["base"]);
  });

  test("reviews a branch stacked on another from its open PR's base, as the app does, never from main", async () => {
    const dir = repo({ "a.ts": "a\n" });
    branch(dir, "wt/base", { "b.ts": "b\n" });
    git(dir, "checkout", "-qb", "wt/top", "wt/base");
    commit(dir, { "c.ts": "c\n" }, "top");
    git(dir, "checkout", "-q", "main");
    // A stand-in gh, as this machine's own would ask GitHub
    const list = JSON.stringify([pr(2, "wt/top", "wt/base")]);
    const bin = write(scratch(), {
      gh: `#!/bin/sh\n[ "$1" = pr ] && echo '${list}'\n`,
    });
    chmodSync(`${bin}/gh`, 0o755);
    const path = process.env.PATH;
    process.env.PATH = `${bin}${delimiter}${path}`;
    try {
      const out = data(
        await snapshot(io, [dir], { commits: 1, dist: build() })
      );
      const { reviews } = out.projects[basename(dir)]!;
      expect(reviews["branch:wt/top"]!.files.map((f) => f.path)).toEqual([
        "c.ts",
      ]);
    } finally {
      process.env.PATH = path;
    }
  });

  test("holds each entry's tour, keyed by the entry's id as the page writes it, and the app's Source reads it", async () => {
    const { dir, other } = fixture();
    const name = basename(dir);
    const tour = (entry: string): Tour => ({
      entry,
      title: `A walk through ${entry}`,
      steps: [
        {
          title: "send it",
          at: { doc: "docs/job.md", node: "send it" },
          text: "Check the guard.",
        },
      ],
      written: "2026-11-25T10:00:00.000Z",
    });
    for (const entry of ["branch:wt/send", `worktree:${dir}`, "branch:gone"]) {
      saveTour(`${dir}/.git/treefy`, tour(entry));
    }
    const out = data(await snapshot(io, [dir], { commits: 1, dist: build() }));
    const me = `worktree:~/${name}`;
    // The entry, in the id and in the words, written as the page writes the entries: no absolute path; a tour no entry has is left out
    expect(out.projects[name]!.tours).toEqual({
      "branch:wt/send": tour("branch:wt/send"),
      [me]: tour(me),
    });
    const src = source(out);
    expect(await src.tour(name, me)).toEqual(out.projects[name]!.tours![me]!);
    expect(
      await src.tour(
        name,
        `worktree:${other.replace(/^\/(home\/[^/]+|tmp)\//, "~/")}`
      )
    ).toBeUndefined();
  });

  test("holds each entry's pre-review, and only the doubts its reviews hold; the app's Source reads them", async () => {
    const { dir } = fixture();
    const name = basename(dir);
    const store = `${dir}/.git/treefy`;
    const pre: Tour = {
      entry: "branch:wt/send",
      title: "Fine",
      steps: [
        {
          title: "send it",
          call: "✓",
          at: { doc: "docs/job.md", node: "send it" },
          text: "Fine.",
        },
      ],
      written: "2026-11-25T10:00:00.000Z",
    };
    savePrereview(store, pre);
    const sent = SEND.split("\n").find((l) => l.includes("> 0"))!;
    const held: Doubt = {
      id: "d1",
      file: "src/job.ts",
      line: 2,
      lines: [sent],
      why: "A guess.",
      created: "2026-11-25T10:00:00.000Z",
    };
    // Another change's words stay out of a page that doesn't hold that change
    saveDoubt(store, held);
    saveDoubt(store, { ...held, id: "d2", lines: ["not in any change"] });
    const out = data(await snapshot(io, [dir], { commits: 1, dist: build() }));
    expect(out.projects[name]!.prereviews).toEqual({ "branch:wt/send": pre });
    expect(out.projects[name]!.doubts).toEqual([held]);
    const src = source(out);
    expect(await src.prereview(name, "branch:wt/send")).toEqual(pre);
    expect(await src.prereview(name, "branch:gone")).toBeUndefined();
    expect(await src.doubts(name)).toEqual([held]);
  });

  test("a workspace's holds the PRs of the repos in it, what its agents say of its branches, and its sessions' notes only when told, to read", async () => {
    const top = repo({ "README.md": "workspace\n" });
    git(top, "submodule", "add", "-q", repo({ "src/job.ts": JOB }), "lib");
    git(top, "commit", "-qm", "add lib");
    branch(`${top}/lib`, "wt/send", { "src/job.ts": SEND });
    const store = `${top}/.git/treefy`;
    const line = { says: "Sends.", after: ["wt/gone"], repos: ["lib"] };
    const written = "2026-11-25T10:00:00.000Z";
    for (const b of ["wt/send", "wt/gone"]) {
      saveTaskLine(store, {
        ...line,
        entry: `branch:${b}`,
        session: "a-claude-session",
        written,
      });
    }
    arrange(store, ["wt/gone", "wt/send"], "a-claude-session");
    const said = (id: string, more: Partial<Note>): Note => ({
      id,
      session: "s1",
      entry: "branch:wt/send",
      at: {
        file: "lib/src/job.ts",
        lines: [2, 2],
        from: { view: "diff", label: "Diff" },
      },
      text: `Words of ${id}`,
      created: written,
      ...more,
    });
    saveNote(store, said("n1", { kind: "must-fix" }));
    saveNote(store, said("n2", { entry: "branch:wt/gone" }));
    const list = JSON.stringify([pr(3, "wt/send", "main")]);
    const bin = write(scratch(), {
      gh: `#!/bin/sh\ncase "$(pwd)" in */lib) echo '${list}' ;; *) exit 1 ;; esac\n`,
    });
    chmodSync(`${bin}/gh`, 0o755);
    const path = process.env.PATH;
    process.env.PATH = `${bin}${delimiter}${path}`;
    try {
      const name = basename(top);
      const html = await snapshot(io, [top], { commits: 1, dist: build() });
      expect(html).not.toContain("a-claude-session");
      expect(html).not.toContain("Words of");
      expect(html).not.toContain("wt/gone");
      const src = source(data(html));
      expect((await src.prsInside!(name)).map((g) => [g.repo, g.prs])).toEqual([
        ["lib", [expect.objectContaining({ id: "pr:lib:3", repo: "lib" })]],
      ]);
      expect(await src.tasks!(name)).toEqual({
        lines: [{ ...line, after: [], entry: "branch:wt/send", written }],
        links: {},
        order: ["wt/send"],
      });
      expect((await src.sessions(name)).sessions).toEqual([]);

      const told = await snapshot(io, [top], {
        dist: build(),
        withNotes: true,
      });
      expect(told).not.toContain("Words of n2");
      const its = source(data(told));
      expect(await its.notes(name, "s1")).toEqual([
        said("n1", {
          kind: "must-fix",
          at: { file: "lib/src/job.ts", lines: [2, 2] },
        }),
      ]);
      expect((await its.sessions(name)).active).toBe("s1");
      expect(its.given!(name, "n1")).toBe(true);
      await expect(its.deleteNote(name, "n1")).rejects.toThrow("here to read");
      await expect(its.resolve(name, "n1", true)).rejects.toThrow("to read");
      // Yours beside it, as ever
      await its.saveNote(name, said("mine", {}));
      await its.deleteNote(name, "mine");
      expect(await its.notes(name, "s1")).toHaveLength(1);
    } finally {
      process.env.PATH = path;
    }
  });

  test("a submodule's snapshot holds its tours' places from its own top, as the CLI wrote them from the workspace's", async () => {
    const top = repo({ "README.md": "workspace\n" });
    git(top, "submodule", "add", "-q", repo({ "src/job.ts": JOB }), "lib");
    git(top, "commit", "-qm", "add lib");
    const lib = `${top}/lib`;
    git(lib, "switch", "-qc", "wt/send");
    commit(lib, { "src/job.ts": SEND }, "send a full batch");
    git(lib, "switch", "-q", "-");
    const at = { file: "lib/src/job.ts", lines: [1, 1] as [number, number] };
    saveTour(`${top}/.git/treefy`, {
      entry: "branch:wt/send",
      title: "Send",
      steps: [{ title: "The send", at, text: "Check it." }],
      written: "2026-11-25T10:00:00.000Z",
    });
    const out = data(await snapshot(io, [lib], { commits: 1, dist: build() }));
    expect(out.projects.lib!.tours!["branch:wt/send"]!.steps[0]!.at).toEqual({
      ...at,
      file: "src/job.ts",
    });
  });

  test("a repo's inside a workspace holds nothing said of the workspace's others: no task, and of a tour, a pre-review and the notes what is on its own files", async () => {
    const top = repo({ "README.md": "workspace\n" });
    for (const name of ["pub", "client"]) {
      git(top, "submodule", "add", "-q", repo({ "src/b.ts": "b\n" }), name);
      branch(`${top}/${name}`, "wt/send", { "src/b.ts": "b\nadded\n" });
    }
    git(top, "commit", "-qm", "add both");
    const store = `${top}/.git/treefy`;
    const entry = "branch:wt/send";
    const written = "2026-11-25T10:00:00.000Z";
    const step = (title: string, file?: string, more = {}) => ({
      title,
      at: file ? { file } : {},
      text: title,
      ...more,
    });
    const steps = [
      step("ours", "pub/src/b.ts"),
      step("SECRET", "client/src/b.ts"),
      step("SECRET of all"),
    ];
    saveTour(store, {
      entry,
      title: "SECRET",
      intro: "SECRET",
      steps,
      written,
    });
    savePrereview(store, {
      entry,
      title: "SECRET",
      steps: steps.map((x) => ({ ...x, call: "?" as const })),
      written,
    });
    saveTaskLine(store, {
      entry,
      title: "SECRET",
      says: "SECRET",
      after: [],
      repos: ["client"],
      written,
    });
    // Its file is named from its own repo's top, which another's may be too
    saveDoubt(store, {
      id: "d1",
      file: "src/b.ts",
      line: 2,
      lines: ["added"],
      why: "SECRET",
      created: written,
    });
    const say = (id: string, at: Note["at"], refs?: Note["at"][]) =>
      saveNote(store, {
        id,
        session: "s1",
        entry,
        at,
        ...(refs && { refs }),
        text: id,
        created: written,
      });
    const ours = { file: "pub/src/b.ts", lines: [2, 2] as [number, number] };
    say("ours-note", ours);
    say("SECRET-1", { file: "client/src/b.ts" });
    say("SECRET-2", ours, [{ file: "client/src/b.ts" }]);
    say("SECRET-3", {});
    say("SECRET-4", { pr: "pr:client:3" });
    const html = await snapshot(io, [`${top}/pub`], {
      dist: build(),
      withNotes: true,
    });
    expect(html).not.toContain("SECRET");
    expect(html).not.toContain("client");
    const p = data(html).projects.pub!;
    for (const t of [p.tours![entry]!, p.prereviews![entry]!]) {
      expect(t.steps.map((x) => [x.title, x.at.file])).toEqual([
        ["ours", "src/b.ts"],
      ]);
      expect([t.title, t.intro]).toEqual(["", undefined]);
    }
    expect(p.notes!.map((n) => [n.id, n.at.file])).toEqual([
      ["ours-note", "src/b.ts"],
    ]);
  });

  test("what is said of a file the page doesn't hold isn't there either, its name, its lines and the words on it", async () => {
    const { dir } = fixture();
    write(dir, { "src/loose.ts": "HIDDEN\n", "docs/loose.md": DOC });
    const store = `${dir}/.git/treefy`;
    const entry = `worktree:${dir}`;
    const written = "2026-11-25T10:00:00.000Z";
    const on = (file: string) => ({ title: file, at: { file }, text: file });
    saveTour(store, {
      entry,
      title: "Of loose.ts",
      steps: [on("src/job.ts"), on("src/loose.ts")],
      written,
    });
    const note = (id: string, at: Note["at"]) => ({
      id,
      session: "s1",
      entry,
      at,
      text: id,
      created: written,
    });
    saveNote(store, note("kept", { file: "src/job.ts", quote: "on disk" }));
    saveNote(store, note("general", {}));
    saveNote(store, {
      ...note("loose-1", { file: "src/loose.ts", quote: "HIDDEN" }),
      suggest: { from: "HIDDEN", to: "x" },
    });
    saveNote(store, note("loose-2", { doc: "docs/loose.md", node: "x" }));
    const html = await snapshot(io, [dir], { dist: build(), withNotes: true });
    expect(html).not.toContain("HIDDEN");
    expect(html).not.toContain("loose");
    const p = data(html).projects[basename(dir)]!;
    expect(p.notes!.map((n) => n.id).sort()).toEqual(["general", "kept"]);
    const [t] = Object.values(p.tours!);
    expect([t!.title, t!.steps.map((x) => x.title)]).toEqual([
      "",
      ["src/job.ts"],
    ]);
  });

  test("the app's Source keeps a snapshot's review sessions in this browser, in memory where there is no storage", async () => {
    const { dir } = fixture();
    const name = basename(dir);
    const src = source(
      data(await snapshot(io, [dir], { commits: 1, dist: build() }))
    );
    const note = (id: string, created: string, session = "s1"): Note => ({
      id,
      session,
      entry: "branch:wt/send",
      at: { file: "src/job.ts", lines: [1, 3] },
      text: id,
      created,
    });
    expect(await src.sessions(name)).toEqual({
      active: null,
      sessions: [],
      asked: [],
    });
    expect(await src.notes(name, "s1")).toEqual([]);
    await src.saveNote(name, note("late", "2026-11-25T11:00:00.000Z"));
    await src.saveNote(name, note("early", "2026-11-25T09:00:00.000Z"));
    await src.saveNote(
      name,
      note("elsewhere", "2026-11-25T10:00:00.000Z", "s2")
    );
    expect((await src.notes(name, "s1")).map((n) => n.id)).toEqual([
      "early",
      "late",
    ]);
    expect(
      await src.saveNote(name, {
        ...note("late", "2026-11-25T11:00:00.000Z"),
        reply: "done",
      })
    ).toMatchObject({ reply: "done" });
    expect(await src.notes(name, "s1")).toEqual([
      note("early", "2026-11-25T09:00:00.000Z"),
      { ...note("late", "2026-11-25T11:00:00.000Z"), reply: "done" },
    ]);
    await src.deleteNote(name, "early");
    expect((await src.notes(name, "s1")).map((n) => n.id)).toEqual(["late"]);
    expect((await src.notes(name, "s2")).map((n) => n.id)).toEqual([
      "elsewhere",
    ]);
    // The newest session is active until another is
    expect((await src.sessions(name)).active).toBe("s1");
    await src.activate(name, "s3");
    expect(await src.sessions(name)).toEqual({
      active: "s3",
      sessions: [
        { id: "s3", title: "", notes: 0, open: 0 },
        {
          id: "s1",
          started: "2026-11-25T11:00:00.000Z",
          title: "late",
          notes: 1,
          open: 1,
        },
        {
          id: "s2",
          started: "2026-11-25T10:00:00.000Z",
          title: "elsewhere",
          notes: 1,
          open: 1,
        },
      ],
      asked: [],
    });
  });

  test("holds no absolute path: a root is ~/<name>, any other home or temp folder ~", async () => {
    const { dir, other } = fixture();
    const html = await snapshot(io, [dir], { commits: 1, dist: build() });
    expect(html).not.toContain(dir);
    expect(html).not.toContain(other);
    expect(html).not.toMatch(/(?<![\w~])\/(tmp|home)\//);
    expect(html).toContain(`"id":"worktree:~/${basename(dir)}"`);
  });

  test("holds no file outside the repo: a committed link a tree doc names, to a key, is no file of the page's", async () => {
    const secret = `${write(scratch(), { id_ed25519: "PRIVATE KEY\n" })}/id_ed25519`;
    const dir = repo({
      "docs/job.md": DOC.replace("`src/util.ts`", "`src/util.ts`, src/key.ts"),
      "src/util.ts": UTIL,
    });
    symlinkSync(secret, `${dir}/src/key.ts`);
    git(dir, "add", ".");
    git(dir, "commit", "-qm", "a link");
    const html = await snapshot(io, [dir], { commits: 2, dist: build() });
    expect(html).not.toContain("PRIVATE KEY");
    expect(
      data(html).projects[basename(dir)]!.files[fileKey("src/util.ts")]
    ).toBe(UTIL);
  });

  test("holds only what git tracks: none it ignores or hasn't added, by a tree, a link, a worktree or a repo inside", async () => {
    const lib = repo({ ".gitignore": ".env\n", "src/send.ts": "sent\n" });
    const dir = repo({
      ".gitignore": ".dev.vars\nkeys/\nsecret.png\n",
      "src/util.ts": UTIL,
      "src/set.ts": "tracked\n",
      "docs/job.md": t(
        "# Uploads",
        "",
        "```text",
        "Upload job",
        "├── its settings → `api/.dev.vars`, `src/link.ts`, `keys/a.ts`, `secret.png`",
        "├── what is new → `src/loose.ts`, `src/set.ts`",
        "├── a repo in it → `inner/src/in.ts`",
        "└── send it → src/util.ts, `lib/src/send.ts`, `lib/.env`",
        "```",
        ""
      ),
    });
    git(dir, "submodule", "add", "-q", lib, "lib");
    symlinkSync("../api/.dev.vars", `${dir}/src/link.ts`);
    git(dir, "add", ".");
    git(dir, "commit", "-qm", "a link and a submodule");
    git(dir, "update-index", "--skip-worktree", "src/set.ts");
    const inner = { "src/in.ts": "HIDDEN in a repo inside\n" };
    repo(inner, write(`${dir}/inner`, inner));
    write(dir, {
      "api/.dev.vars": "KEY=HIDDEN\n",
      "keys/a.ts": "HIDDEN\n",
      "secret.png": "HIDDEN",
      "src/loose.ts": "HIDDEN\n",
      "src/set.ts": "HIDDEN\n",
      "docs/loose.md": DOC.replace("Upload job", "HIDDEN job"),
      "lib/.env": "HIDDEN\n",
      "lib/src/loose.ts": "HIDDEN\n",
      "src/util.ts": `${UTIL}// edited\n`,
    });
    const html = await snapshot(io, [dir], { commits: 2, dist: build() });
    expect(html).not.toContain("HIDDEN");
    const p = data(html).projects[basename(dir)]!;
    expect(Object.keys(p.files).filter((k) => !k.includes("commit:"))).toEqual([
      fileKey("src/util.ts", {
        entry: `worktree:~/${basename(dir)}`,
        side: "head",
      }),
      fileKey("src/util.ts", {
        entry: `worktree:~/${basename(dir)}`,
        side: "base",
      }),
      fileKey("docs/job.md"),
      fileKey("src/util.ts"),
      fileKey("lib/src/send.ts"),
    ]);
    expect(html).not.toContain('loose.ts","status');
    expect(p.project.catalog.flows.map((f) => f.path)).toEqual(["docs/job.md"]);
  });

  test("holds no home or temp folder of this machine's, as each OS names them: $HOME and $TMPDIR, macOS's /Users/<name> and /var/folders", async () => {
    const dir = repo({
      "notes.md": t(
        "/srv/people/me/.ssh/config",
        "/var/folders/ab/cd123/T/build.log",
        "/Users/someone/code/x.ts",
        "/private/tmp/y",
        "/opt/stays/z",
        ""
      ),
    });
    const dist = build();
    const [home, tmp] = [process.env.HOME, process.env.TMPDIR];
    try {
      process.env.HOME = "/srv/people/me";
      process.env.TMPDIR = "/scratch/t";
      write(dir, { "more.md": "/scratch/t/w\n" });
      git(dir, "add", ".");
      git(dir, "commit", "-qm", "more");
      const html = await snapshot(io, [dir], { commits: 2, dist });
      for (const gone of [
        "/srv/people/me/",
        "/var/folders/",
        "/Users/someone/",
        "/private/tmp/",
        "/scratch/t/",
      ]) {
        expect(html).not.toContain(gone);
      }
      expect(html).toContain("~/.ssh/config");
      expect(html).toContain("/opt/stays/z");
    } finally {
      Object.assign(process.env, { HOME: home, TMPDIR: tmp });
      if (tmp === undefined) {
        delete process.env.TMPDIR;
      }
    }
  });

  test("holds the version of treefy that made it, which the page's Settings show; the tour's sample, made from the data alone, none", async () => {
    const cli = JSON.parse(
      readFileSync(`${import.meta.dirname}/../cli/package.json`, "utf-8")
    ) as { version: string };
    const out = data(
      await snapshot(io, [repo({ "a.ts": "a\n" })], { dist: build() })
    );
    expect(out.version).toBe(cli.version);
    expect(await source(out).version?.()).toBe(cli.version);
    const sample = JSON.parse(
      readFileSync(`${import.meta.dirname}/app/sample.json`, "utf-8")
    ) as Snapshot;
    expect(sample.version).toBeUndefined();
  });

  test("holds several repos, each under its name", async () => {
    const [a, b] = [repo({ "a.ts": "a\n" }), repo({ "b.ts": "b\n" })];
    const out = data(await snapshot(io, [a, b], { dist: build() }));
    expect(Object.keys(out.projects)).toEqual([basename(a), basename(b)]);
    await expect(snapshot(io, [a, a], { dist: build() })).rejects.toThrow(
      `two repos are named ${basename(a)}`
    );
  });

  test("writes a NUL of the build's script as an escape: a browser reads one in a page as another character, and the script is no longer the one its policy lets run", async () => {
    const dist = build();
    writeFileSync(join(dist, "app.js"), "const key = 'a\0b';\n");
    const html = await snapshot(io, [repo({ "a.ts": "a\n" })], { dist });
    expect(html).not.toContain("\0");
    expect(html).toContain(String.raw`const key = 'a\x00b';`);
  });

  test("inlines the build's script and stylesheet, after the data, so nothing in them or the data closes their tag", async () => {
    const { dir } = fixture();
    const html = await snapshot(io, [dir], { commits: 1, dist: build() });
    const json = /<script>window\.TREEFY_SNAPSHOT = (.*?)<\/script>/s.exec(
      html
    )![1]!;
    expect(json).not.toContain("<");
    expect(json).not.toContain("\uFFFD");
    expect(json).toContain(String.raw`'\u003c/script>\u003c!--'\n// \ufffd\n`);
    expect(html).toContain(
      '<style>body{color:red}.a:after{content:"<\\/style>"}\n</style>'
    );
    expect(html).toContain(
      '<script type="module" crossorigin>document.body.textContent="\\x3C/script>"+window.TREEFY_SNAPSHOT\n</script>'
    );
    expect(html).toContain('<script src="https://example.com/x.js"></script>');
    expect(html.indexOf("window.TREEFY_SNAPSHOT =")).toBeLessThan(
      html.indexOf('<script src="https://example.com/x.js">')
    );
    expect(html).not.toContain("app.js");
    expect(html).not.toContain("app.css");
    // Every tag the page opens, it closes where it meant to
    expect(html.match(/<\/script>/g)).toHaveLength(3);
  });

  test("without a build, it says how to make one", async () => {
    await expect(
      snapshot(io, [repo({ "a.ts": "a\n" })], { dist: scratch() })
    ).rejects.toThrow(/no build in .*: run `pnpm build` in apps\/local\//);
  });
});
