import * as fx from "@treefy/core/test/fixture";
import type { Gh } from "@treefy/local/modules/prs/prs";
import { arrange, arranged, tasksSaid } from "@treefy/local/shared/tasks";
import { describe, expect, test } from "vitest";

import { run, workspace } from "../shared/workspace";
import { orderText } from "./order";

/** A workspace with three branches at work: wt/send in lib, and two of its own, wt/stamp on wt/pack. */
const busy = () => {
  const made = workspace();
  fx.branch(made.ws, "wt/pack", { "a.md": "a\n" });
  fx.branch(made.ws, "wt/stamp", { "a.md": "b\n" });
  return made;
};
const pr = (number: number, head: string, more: object = {}) => ({
  number,
  title: `feat: ${head}`,
  state: "OPEN",
  isDraft: false,
  baseRefName: "main",
  headRefName: head,
  createdAt: "2026-12-20T10:00:00Z",
  url: `https://example.test/pull/${number}`,
  additions: number * 10,
  deletions: 1,
  files: [],
  ...more,
});
/** gh, faked: each repo's PRs by its folder; it answers nothing else. */
const gh =
  (prs: Record<string, object[]>): Gh =>
  async (args, cwd) => {
    if (args[1] !== "list") {
      throw new Error("not asked here");
    }
    return JSON.stringify(prs[cwd.endsWith("/lib") ? "lib" : "top"] ?? []);
  };
const ALL = {
  lib: [pr(3, "wt/send")],
  top: [pr(1, "wt/pack"), pr(2, "wt/stamp", { baseRefName: "wt/pack" })],
};

describe("treefy order: the merge order, as the agents arrange it (ADR-146)", () => {
  test("every piece of work with a PR open in any repo, each with its PRs, its size and commits, what it merges after and whose lines it changes", async () => {
    const { ws, wt } = busy();
    const top = ws.slice(ws.lastIndexOf("/") + 1);
    run(["task", "--says", "An empty batch is no longer sent."], wt);
    expect(await orderText(wt, [], gh(ALL))).toBe(
      [
        "The merge order, as the person reads it: 3 pieces of work, the first to merge first.",
        "1. wt/pack: Wt/pack",
        `   ${top}#1 · +10 −1 · 1 commit · opened 2026-12-20 · not placed yet`,
        "   changes the same lines as wt/stamp",
        "2. wt/stamp: Wt/stamp",
        `   ${top}#2 · +20 −1 · 1 commit · opened 2026-12-20 · not placed yet`,
        "   merges after wt/pack",
        "   changes the same lines as wt/pack",
        "3. wt/send: An empty batch is no longer sent.",
        "   lib#3 · +30 −1 · 1 commit · opened 2026-12-20 · not placed yet",
        "Nobody arranged it yet, so it goes by size. Arrange it whole: treefy order set wt/pack wt/stamp …, every branch above, the first to merge first.",
        "",
      ].join("\n")
    );
  });

  test("given branches, it's that order from now on; one left out that had a place keeps it after them, a new one comes last", async () => {
    const { ws, store } = busy();
    const first = await orderText(
      ws,
      ["wt/send", "wt/pack", "wt/stamp"],
      gh(ALL)
    );
    expect(first).toMatch(/1\. wt\/send[^]*2\. wt\/pack[^]*3\. wt\/stamp/);
    expect(first).not.toContain("not placed yet");
    expect(tasksSaid(store).order).toEqual(["wt/send", "wt/pack", "wt/stamp"]);
    await orderText(ws, ["wt/pack"], gh(ALL));
    expect(arranged(store)).toEqual(["wt/pack", "wt/send", "wt/stamp"]);
    const more = {
      ...ALL,
      lib: [...ALL.lib, pr(9, "wt/new", { additions: 1 })],
    };
    expect(await orderText(ws, [], gh(more))).toMatch(
      /4\. wt\/new[^]*not placed yet\n[^]*\n1 not placed yet, last\. Arrange it whole/
    );
  });

  test("refused, nothing changed: work before what it's stacked on, a branch with no PR open; and with GitHub silent, it says so", async () => {
    const { ws, store } = busy();
    await expect(
      orderText(ws, ["wt/stamp", "wt/pack"], gh(ALL))
    ).rejects.toThrow(
      "wt/stamp can't merge before wt/pack, which it's stacked on: put wt/pack first"
    );
    await expect(orderText(ws, ["wt/nope"], gh(ALL))).rejects.toThrow(
      "no PR of wt/nope is open here"
    );
    await expect(
      orderText(ws, [], async () => {
        throw new Error("signed out");
      })
    ).rejects.toThrow("check gh auth status");
    expect(arranged(store)).toEqual([]);
  });

  test("a repo GitHub doesn't answer for keeps its work's places, printed or arranged, and is named", async () => {
    const { ws, store } = busy();
    arrange(store, ["wt/send", "wt/pack", "wt/stamp"]);
    const some =
      (gone: "lib" | "top"): Gh =>
      async (args, cwd) => {
        if ((cwd.endsWith("/lib") ? "lib" : "top") === gone) {
          throw new Error("HTTP 502");
        }
        return gh(ALL)(args, cwd);
      };
    // One piece left to see, but not the only one there is
    arrange(store, ["wt/pack", "wt/stamp"]);
    expect(await orderText(ws, [], some("top"))).toContain(
      "GitHub didn't answer for "
    );
    expect(arranged(store)).toEqual(["wt/pack", "wt/stamp"]);
    arrange(store, ["wt/send", "wt/pack", "wt/stamp"]);
    await orderText(ws, ["wt/pack", "wt/stamp"], some("lib"));
    expect(arranged(store)).toEqual(["wt/pack", "wt/stamp", "wt/send"]);
  });

  test("work put before what its agent said it waits for is refused with how to take that back", async () => {
    const { ws } = busy();
    run(["task", "wt/pack", "--says", "Packs.", "--after", "wt/send"], ws);
    await expect(
      orderText(ws, ["wt/pack", "wt/send", "wt/stamp"], gh(ALL))
    ).rejects.toThrow(
      "wt/pack can't merge before wt/send, which its agent said it waits for: put wt/send first, or, where it no longer does, say what it still waits for, none with nothing: treefy task set wt/pack --after none"
    );
  });

  test("two that wait for each other hold nobody, as if they didn't", async () => {
    const { ws, store } = busy();
    run(["task", "wt/pack", "--says", "Packs.", "--after", "wt/send"], ws);
    run(["task", "wt/send", "--says", "Sends.", "--after", "wt/pack"], ws);
    await orderText(ws, ["wt/send", "wt/pack", "wt/stamp"], gh(ALL));
    expect(arranged(store)).toEqual(["wt/send", "wt/pack", "wt/stamp"]);
    await orderText(ws, ["wt/pack", "wt/send", "wt/stamp"], gh(ALL));
    expect(arranged(store)).toEqual(["wt/pack", "wt/send", "wt/stamp"]);
  });

  test("whose lines it changes too, by its head on GitHub, its branch here or not; one never fetched says it wasn't checked, and the base is no one's work", async () => {
    const { ws } = busy();
    const at = (b: string) => fx.git(ws, "rev-parse", b).trim();
    const [pack, stamp] = [at("wt/pack"), at("wt/stamp")];
    // Origin's alone now; and main moved on over the same lines, with a fork's PR from its own main
    fx.git(ws, "branch", "-D", "wt/stamp");
    fx.commit(ws, { "a.md": "main's\n" });
    const said = await orderText(
      ws,
      [],
      gh({
        top: [
          pr(1, "wt/pack", { headRefOid: pack }),
          pr(2, "wt/stamp", { headRefOid: stamp }),
          pr(4, "main", {
            headRefOid: "a".repeat(40),
            isCrossRepository: true,
          }),
        ],
      })
    );
    const of = (id: string) =>
      said.split(/^(?=\d+\. )/m).find((x) => x.includes(`. ${id}: `))!;
    expect(of("wt/pack")).toContain("changes the same lines as wt/stamp\n");
    expect(of("wt/stamp")).toContain("changes the same lines as wt/pack\n");
    expect(of("pr:4")).toMatch(/conflicts not checked for .*#4/);
  });

  test("the only work open has its place at once; none open says so", async () => {
    const { ws, store } = busy();
    const one = await orderText(ws, [], gh({ lib: ALL.lib }));
    expect(one).toContain("1 piece of work");
    expect(one).not.toContain("Arrange it");
    expect(arranged(store)).toEqual(["wt/send"]);
    expect(await orderText(ws, [], gh({}))).toBe(
      "No PR is open here, so there's nothing to merge.\n"
    );
  });
});
