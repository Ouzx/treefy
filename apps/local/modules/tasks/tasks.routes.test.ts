import { cardFor } from "@treefy/core";
import { branch, commit, git, repo, t, write } from "@treefy/core/test/fixture";
import { describe, expect, test, vi } from "vitest";

import { askId } from "../../app/shared/queue";
import type { Task, Tasks } from "../../app/types";
import { DOC, JOB, MAIL, NOTE, PR, start } from "../../shared/fixture";
import {
  resolveNote,
  saveCard,
  saveDoubt,
  saveNote,
  savePrereview,
  saveProof,
  saveTour,
} from "../../shared/notes";

const FORM = "export const form = 1\n";
const CARD = t(
  "# Send full batches only",
  "## What it does",
  "An empty batch is no longer sent.",
  "## Does it work",
  "- not proven: The mail itself",
  "## Needs you",
  "- Keep the old name? → Keep it",
  "## Merge order",
  "- after wt/form: its field"
);

/**
 * A workspace of two repos: wt/send in both, wt/form in app touching the same line and giving a migration the same number, wt/stack
 * in app on wt/send, wt/form-web in web, with no PR, and wt/done, merged.
 */
function workspace() {
  const app = repo({
    "src/job.ts": JOB,
    "docs/job.md": DOC,
    "db/migrations/0001_init.sql": "one\n",
  });
  const web = repo({ "src/mail.ts": MAIL });
  const ws = repo({ "README.md": "ws\n" });
  for (const [path, from] of [
    ["app", app],
    ["web", web],
  ] as const) {
    git(ws, "submodule", "add", "-q", from, path);
  }
  git(ws, "commit", "-qm", "the repos");
  branch(`${ws}/app`, "wt/send", {
    "src/job.ts": JOB.replace("batch.length", "batch.length > 0"),
    "db/migrations/0002_send.sql": "send\n",
  });
  branch(`${ws}/web`, "wt/send", {
    "src/mail.ts": MAIL.replace("return to", "return to.trim()"),
  });
  branch(`${ws}/app`, "wt/form", {
    "src/job.ts": JOB.replace("batch.length", "batch.length + 1"),
    "db/migrations/0002_form.sql": "form\n",
  });
  git(`${ws}/web`, "checkout", "-qb", "wt/form-web");
  commit(`${ws}/web`, { "src/form.ts": FORM }, "fix: lint");
  git(`${ws}/web`, "checkout", "-q", "main");
  branch(`${ws}/app`, "wt/done", { "src/done.ts": FORM });
  git(`${ws}/app`, "checkout", "-qb", "wt/stack", "wt/send");
  commit(`${ws}/app`, { "src/stack.ts": FORM }, "stacked");
  git(`${ws}/app`, "checkout", "-q", "main");
  return ws;
}
const prs = (ws: string): Record<string, object[]> => ({
  [`${ws}/app`]: [
    {
      ...PR,
      title: "Send full batches",
      body: "Empty batches cost money.\n\nMore words.\n",
      statusCheckRollup: [
        { name: "test", status: "COMPLETED", conclusion: "FAILURE" },
      ],
    },
    {
      ...PR,
      number: 8,
      title: "Stacked",
      headRefName: "wt/stack",
      baseRefName: "wt/send",
    },
    {
      ...PR,
      number: 9,
      title: "✨ feat(app)!: the form's `batch` field",
      headRefName: "wt/form",
    },
    {
      ...PR,
      number: 6,
      title: "Done",
      headRefName: "wt/done",
      state: "MERGED",
      mergedAt: "2026-11-26T10:00:00Z",
      headRefOid: git(`${ws}/app`, "rev-parse", "wt/done").trim(),
    },
  ],
  [`${ws}/web`]: [{ ...PR, number: 3, title: "Send, in web" }],
});
const from =
  (all: Record<string, object[]>, calls: string[][] = []) =>
  async (args: string[], cwd: string) => {
    calls.push([cwd, ...args]);
    if (args[0] === "pr" && args[1] === "list") {
      return JSON.stringify(all[cwd] ?? []);
    }
    if (args[0] === "pr" && args[1] === "view") {
      return JSON.stringify({ id: "x", headRefOid: "f".repeat(40) });
    }
    return "";
  };
const JSONLY = { "content-type": "application/json" };
const by = (x: Tasks, id: string): Task => x.tasks.find((y) => y.id === id)!;

describe("/api/tasks: the work here as tasks, each a branch name across the workspace's repos (ADR-133)", () => {
  test("one task for a name in two repos, its parts each with their PR; one merged apart, to clean up", async () => {
    const ws = workspace();
    const { json } = await start(ws, { gh: from(prs(ws)) });
    const x: Tasks = await json("/api/tasks");
    expect(x.tasks.map((y) => y.id).sort()).toEqual([
      "wt/form",
      "wt/form-web",
      "wt/send",
      "wt/stack",
    ]);
    const send = by(x, "wt/send");
    expect(send).toMatchObject({
      title: "Send full batches",
      lead: "Empty batches cost money.",
      branches: [{ name: "wt/send", entry: "branch:wt/send" }],
    });
    expect(send.card).toBeUndefined();
    // With no card and no PR its branch names it: its newest commit says what was done last, not what it is
    expect(by(x, "wt/form-web").title).toBe("wt/form-web");
    expect(by(x, "wt/form").title).toBe("The form's `batch` field");
    expect(
      send.parts.map((p) => [p.repo, p.name, p.branch, p.pr?.number])
    ).toEqual([
      ["app", "app", "wt/send", 7],
      ["web", "web", "wt/send", 3],
    ]);
    expect(send.parts[0]).toMatchObject({ added: 2, removed: 1 });
    expect(x.merged).toMatchObject([
      { id: "wt/done", title: "Done", parts: [{ repo: "app" }] },
    ]);
  });

  /** Merges a branch into main in one repo as GitHub's squash leaves it: its work there, its commits not. */
  const squash = (dir: string, name: string) => {
    git(dir, "merge", "-q", "--squash", name);
    git(dir, "commit", "-qm", `${name}, squashed`);
  };

  test("a part's PR is at the head its review read, though the PRs are a minute's: a verdict goes to what the card showed", async () => {
    const ws = workspace();
    const { json } = await start(ws, { gh: from(prs(ws)) });
    await json("/api/tasks");
    git(`${ws}/app`, "checkout", "-q", "wt/send");
    const head = commit(`${ws}/app`, { "src/late.ts": FORM }, "one more");
    git(`${ws}/app`, "checkout", "-q", "main");
    const send = by(await json("/api/tasks?again=1"), "wt/send");
    expect(send.branches[0]!.rev).toContain(head.slice(0, 7));
    expect(send.parts.map((p) => p.pr?.tip)).toEqual([
      head,
      git(`${ws}/web`, "rev-parse", "wt/send").trim(),
    ]);
  });

  test("read again when what it's compared with moves, its own head as it was: the branch under it merged, or its PR's base changed", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const ws = workspace();
      const all = prs(ws);
      const stacked = all[`${ws}/app`]!.find(
        (p) => (p as { number: number }).number === 8
      ) as { baseRefName: string };
      // Its PR against main at first, so all of the branch under it is in it
      stacked.baseRefName = "main";
      const { json } = await start(ws, { gh: from(all) });
      const added = async (path = "/api/tasks?again=1") =>
        by(await json(path), "wt/stack").parts[0]!.added;
      expect(await added("/api/tasks")).toBe(3);
      // Pointed at that branch on GitHub, read there once a minute
      stacked.baseRefName = "wt/send";
      vi.advanceTimersByTime(61_000);
      expect(await added()).toBe(1);
      stacked.baseRefName = "main";
      vi.advanceTimersByTime(61_000);
      expect(await added()).toBe(3);
      // The branch under it merged into main, and fetched
      git(`${ws}/app`, "merge", "-q", "--no-ff", "-m", "merged", "wt/send");
      git(`${ws}/app`, "update-ref", "refs/remotes/origin/main", "main");
      expect(await added()).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  test("a submodule served as a repo of its own counts the places its trees mark: a call written from the workspace's top is on its code", async () => {
    const ws = workspace();
    const store = `${ws}/.git/treefy`;
    // One place: the call and the doubt are on the same change, the doubt's path from its own repo's top
    savePrereview(store, {
      entry: "branch:wt/send",
      title: "Pre-review",
      intro: "",
      written: "2026-11-26T10:00:00Z",
      steps: [
        {
          title: "Enough?",
          text: "Look.",
          at: { file: "app/src/job.ts" },
          call: "?",
        },
      ],
    });
    saveDoubt(store, {
      id: "d1",
      file: "src/job.ts",
      line: 2,
      lines: ["  return batch.length > 0"],
      why: "Is an empty batch ever right?",
      created: "2026-11-26T10:00:00Z",
    });
    const { json, connect } = await start(ws, { gh: from(prs(ws)) });
    expect(by(await json("/api/tasks"), "wt/send").looks).toBe(1);
    await connect({ path: `${ws}/app` });
    expect(by(await json("/api/tasks?project=app"), "wt/send").looks).toBe(1);
  });

  test("a part with work and no PR says so, where GitHub has the repo's others", async () => {
    const ws = workspace();
    const all = prs(ws);
    const { json } = await start(ws, {
      gh: from({ ...all, [`${ws}/web`]: [] }),
    });
    const x: Tasks = await json("/api/tasks");
    expect(by(x, "wt/send").parts.map((p) => [p.name, p.early])).toEqual([
      ["app", undefined],
      ["web", true],
    ]);
  });

  test("a task merged in one repo stays one while its work in another has no PR; merged in both, it's to clean up", async () => {
    const ws = workspace();
    squash(`${ws}/app`, "wt/done");
    branch(`${ws}/web`, "wt/done", { "src/more.ts": FORM });
    const { json } = await start(ws, { gh: from(prs(ws)) });
    const x: Tasks = await json("/api/tasks");
    expect(x.merged).toEqual([]);
    expect(by(x, "wt/done").parts.map((p) => [p.repo, p.pr?.state])).toEqual([
      ["app", "merged"],
      ["web", undefined],
    ]);
    squash(`${ws}/web`, "wt/done");
    const y: Tasks = await json("/api/tasks?again=1");
    expect(by(y, "wt/done")).toBeUndefined();
    expect(y.merged.map((m) => m.id)).toEqual(["wt/done"]);
  });

  test("a branch merged with no PR is no task, unless its worktree has changes not committed, as the inbox has it", async () => {
    const ws = workspace();
    squash(`${ws}/web`, "wt/form-web");
    const wt = `${ws}/worktrees/wt-form-web`;
    git(`${ws}/web`, "worktree", "add", "-q", wt, "wt/form-web");
    const { json } = await start(ws, { gh: from(prs(ws)) });
    expect(by(await json("/api/tasks"), "wt/form-web")).toBeUndefined();
    write(wt, { "src/form.ts": "export const form = 2\n" });
    const x: Tasks = await json("/api/tasks?again=1");
    expect(by(x, "wt/form-web")).toMatchObject({ id: "wt/form-web" });
  });

  test("one that can't be read is listed still, saying why, and the others with it", async () => {
    const ws = workspace();
    write(`${ws}/.git/treefy/cards`, { "branch%3Awt%2Fform.json": "{" });
    const { json } = await start(ws, { gh: from(prs(ws)) });
    const x: Tasks = await json("/api/tasks");
    expect(x.tasks).toHaveLength(4);
    expect(by(x, "wt/form").left).toEqual([
      { text: expect.stringMatching(/^It couldn't be read: /) },
    ]);
  });

  test("what's left for its agent: open flags, its tour, pre-review and card, failing checks; none once it's all there", async () => {
    const ws = workspace();
    const { json } = await start(ws, { gh: from(prs(ws)) });
    const x: Tasks = await json("/api/tasks");
    const { left } = by(x, "wt/send");
    // What's left alone, for you; what settles it apart, for the agent
    expect(left.map((l) => l.text)).toEqual([
      "2 open flags",
      "app #7: its checks fail",
      "No tour",
      "No pre-review",
      "No task card",
    ]);
    expect(left.map((l) => l.how?.split(" ").slice(0, 2).join(" "))).toEqual([
      "fix what",
      undefined,
      "write one",
      "have a",
      "write one",
    ]);
    // The card's own, apart: it holds nothing back by itself
    expect(left.map((l) => l.card)).toEqual([
      ...Array(4).fill(undefined),
      true,
    ]);
    expect(by(x, "wt/send").left[1]!.items).toEqual(["test"]);
    expect(by(x, "wt/send").open).toBe(2);
  });

  test("its card's words, its questions, and the order: after the task its PR is stacked on and the ones its card names", async () => {
    const ws = workspace();
    const store = `${ws}/.git/treefy`;
    const entry = "branch:wt/send";
    const written = new Date(Date.now() + 1000).toISOString();
    saveCard(store, cardFor(CARD, { entry, written }));
    const step = (file: string, call?: "?") => ({
      title: "Look",
      at: { file },
      text: "Words.",
      ...(call && { call }),
    });
    const tour = {
      entry,
      title: "Send",
      intro: "",
      written,
      steps: [step("app/src/job.ts"), step("web/src/mail.ts")],
    };
    saveTour(store, tour);
    savePrereview(store, {
      ...tour,
      steps: [step("app/src/job.ts", "?"), step("web/src/mail.ts")],
    });
    const { json } = await start(ws, { gh: from(prs(ws)) });
    const x: Tasks = await json("/api/tasks");
    const send = by(x, "wt/send");
    expect(send.title).toBe("Send full batches only");
    expect(send.card?.needs).toEqual([
      { question: "Keep the old name?", default: "Keep it" },
    ]);
    expect(send.works).toMatchObject([
      { state: "not", text: "The mail itself" },
    ]);
    expect([send.lane, send.looks]).toEqual(["look", 1]);
    expect(send.left.map((l) => l.text)).toEqual([
      expect.stringMatching(/^2 open flags/),
      "app #7: its checks fail",
    ]);
    // A note on it is told apart from the rest: its agent has it already. A doubt is one more place to look at, as in Review+
    saveNote(store, NOTE);
    saveDoubt(store, {
      id: "d1",
      file: "web/src/mail.ts",
      line: 2,
      lines: ["  return to.trim()"],
      why: "Can an address hold a space?",
      created: "2026-11-26T10:00:00Z",
    });
    const y: Tasks = await json("/api/tasks?again=1");
    expect(by(y, "wt/send").looks).toBe(2);
    expect(by(y, "wt/send").left.at(-1)).toMatchObject({
      text: "1 open note on it",
      notes: true,
    });
    // The queue's own ask is no note of yours: when it went, and what its agent answered, stand on the task
    saveNote(store, {
      ...NOTE,
      id: `${askId("branch:wt/send")}1`,
      created: "2026-11-26T10:00:00.000Z",
    });
    const asked = by(await json("/api/tasks?again=1"), "wt/send");
    expect(asked.left.at(-1)?.text).toBe("1 open note on it");
    expect(asked.asked).toEqual({ at: "2026-11-26T10:00:00.000Z" });
    resolveNote(store, `${askId("branch:wt/send")}1`, "A tour, and the test.");
    expect(by(await json("/api/tasks?again=1"), "wt/send").asked).toMatchObject(
      {
        answered: expect.any(String),
        reply: "A tour, and the test.",
      }
    );
    expect(send.after).toEqual(["wt/form"]);
    expect(by(x, "wt/stack").after).toEqual(["wt/send"]);
    const at = (id: string) => x.tasks.findIndex((y) => y.id === id);
    expect(at("wt/form")).toBeLessThan(at("wt/send"));
    expect(at("wt/send")).toBeLessThan(at("wt/stack"));
  });

  test("two tasks that change the same lines, or give a migration the same number, say so on both; a stacked one doesn't clash with its base", async () => {
    const ws = workspace();
    const { json } = await start(ws, { gh: from(prs(ws)) });
    const x: Tasks = await json("/api/tasks");
    expect(by(x, "wt/send").clashes).toEqual([
      {
        with: "wt/form",
        files: ["app/src/job.ts"],
        numbers: ["app/db/migrations/0002_send.sql"],
      },
    ]);
    expect(by(x, "wt/form").clashes.map((c) => [c.with, c.numbers])).toEqual([
      ["wt/send", ["app/db/migrations/0002_form.sql"]],
    ]);
  });

  test("a task with no open PR, where GitHub has the others', isn't up for review: last, clashing with none and holding none", async () => {
    const ws = workspace();
    // The branch the others' PRs merge into, with commits of its own, and one that gives a migration their number
    branch(`${ws}/app`, "wt/all", {
      "src/job.ts": JOB.replace("batch.length", "batch.length * 2"),
      "db/migrations/0002_all.sql": "all\n",
    });
    const all = prs(ws);
    all[`${ws}/app`] = all[`${ws}/app`]!.map((p) =>
      "number" in p && p.number === 7 ? { ...p, baseRefName: "wt/all" } : p
    );
    const { json } = await start(ws, { gh: from(all) });
    const x: Tasks = await json("/api/tasks");
    expect(x.tasks.map((t) => [t.id, t.early])).toEqual([
      ["wt/form", undefined],
      ["wt/send", undefined],
      ["wt/stack", undefined],
      ["wt/form-web", true],
      ["wt/all", true],
    ]);
    expect(by(x, "wt/all").clashes).toEqual([]);
    expect(by(x, "wt/send").after).toEqual([]);
    expect(by(x, "wt/send").clashes.map((c) => c.with)).toEqual(["wt/form"]);
    // Where no GitHub can say, a branch is all there is to go by
    const off = await start(ws, {
      gh: async () => {
        throw new Error("no gh here");
      },
    });
    const y: Tasks = await off.json("/api/tasks?again=1");
    expect(y.tasks.filter((t) => t.early)).toEqual([]);
  });

  test("quick once its card is enough: with a run behind what it says works, not on its agent's word alone", async () => {
    const ws = workspace();
    const entry = "branch:wt/form-web";
    const store = `${ws}/.git/treefy`;
    const works = [{ proven: true, text: "It sends: `pnpm test form`" }];
    const base = { title: "The form", does: "It sends.", needs: [], order: [] };
    saveCard(store, {
      ...base,
      entry,
      works,
      reviews: [],
      written: "2026-12-20T10:00:00Z",
    });
    const { json } = await start(ws, { gh: from(prs(ws)) });
    expect(by(await json("/api/tasks"), "wt/form-web").lane).toBe("look");
    saveProof(store, entry, {
      repo: "web",
      command: "pnpm test form",
      code: 0,
      tree: git(`${ws}/web`, "rev-parse", "wt/form-web^{tree}").trim(),
      ms: 1,
      at: "2026-12-20T10:00:00Z",
      tail: "",
    });
    expect(by(await json("/api/tasks?again=1"), "wt/form-web").lane).toBe(
      "quick"
    );
  });

  test("while the first answer is read, how far it is: the repos' PRs, then the tasks; nothing once it's there", async () => {
    const ws = workspace();
    const ask = from(prs(ws));
    let go = () => {};
    const held = new Promise<void>((resolve) => (go = resolve));
    const { json } = await start(ws, {
      gh: async (args: string[], cwd: string) => {
        if (args[1] === "list" && cwd.endsWith("/web")) {
          await held;
        }
        return ask(args, cwd);
      },
    });
    const far = () => json("/api/tasks?far=1");
    expect(await far()).toEqual({});
    const first = json("/api/tasks");
    await vi.waitFor(async () =>
      expect(await far()).toEqual({ step: "prs", done: 2, of: 3 })
    );
    go();
    const seen: string[] = [];
    void (async () => {
      for (;;) {
        const { step, done, of } = await far();
        if (!step) {
          break;
        }
        seen.push(`${step} ${done}/${of}`);
      }
    })();
    const x: Tasks = await first;
    expect(x.tasks).toHaveLength(4);
    expect(seen.some((s) => /^tasks \d\/5$/.test(s))).toBe(true);
    expect(await far()).toEqual({});
  });

  test("a task's clashes come in one order, by name, so an answer that says the same is the same", async () => {
    const ws = workspace();
    branch(`${ws}/app`, "wt/early", {
      "src/job.ts": JOB.replace("batch.length", "batch.length + 11"),
    });
    branch(`${ws}/web`, "wt/zed", { "src/zed.ts": FORM });
    const all = prs(ws);
    all[`${ws}/app`]!.push({ ...PR, number: 21, headRefName: "wt/early" });
    const { json, send } = await start(ws, { gh: from(all) });
    // One task under the later name, read in the earlier one's place
    await send(
      "POST",
      "/api/tasks",
      JSON.stringify({ branch: "wt/early", with: "wt/zed" }),
      JSONLY
    );
    // Asked again, git's answers are kept, and only the order they're listed in is left to say which comes first
    await json("/api/tasks?again=1");
    const x: Tasks = await json("/api/tasks?again=1");
    expect(by(x, "wt/send").clashes.map((c) => c.with)).toEqual([
      "wt/form",
      "wt/zed",
    ]);
  });

  test("POST /api/tasks makes two names one task, and apart again; only names of branches here, as JSON", async () => {
    const ws = workspace();
    const { json, send } = await start(ws, { gh: from(prs(ws)) });
    const post = async (body: object) =>
      (await send("POST", "/api/tasks", JSON.stringify(body), JSONLY)).status;
    expect(await post({ branch: "wt/form-web", with: "wt/form" })).toBe(200);
    const x: Tasks = await json("/api/tasks?again=1");
    expect(x.tasks.map((y) => y.id).sort()).toEqual([
      "wt/form",
      "wt/send",
      "wt/stack",
    ]);
    expect(
      by(x, "wt/form").parts.map((p) => [p.repo, p.branch, p.entry])
    ).toEqual([
      ["app", "wt/form", "branch:wt/form"],
      ["web", "wt/form-web", "branch:wt/form-web"],
    ]);
    // A card written for the one that joined is the task's while it has none of its own
    saveCard(
      `${ws}/.git/treefy`,
      cardFor(CARD, {
        entry: "branch:wt/form-web",
        written: new Date().toISOString(),
      })
    );
    expect(by(await json("/api/tasks?again=1"), "wt/form").title).toBe(
      "Send full batches only"
    );
    // What each branch has left, once when both say the same
    const texts = by(x, "wt/form").left.map((l) => l.text);
    expect(texts.filter((l) => l.includes("No tour"))).toHaveLength(1);
    expect(await post({ branch: "wt/form-web" })).toBe(200);
    expect((await json("/api/tasks?again=1")).tasks).toHaveLength(4);
    for (const bad of [
      {},
      { branch: "nope" },
      { branch: "wt/form", with: "wt/form" },
      { branch: "wt/form", with: "nope" },
      { branch: "wt/form", more: 1 },
    ]) {
      expect([bad, await post(bad)]).toEqual([bad, 400]);
    }
  });
});
