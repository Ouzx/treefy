import type { Io } from "@treefy/core";
import { describe, expect, test } from "vitest";

import type { Gh } from "../prs/prs";
import { aboutOf, prCounts, sumPrs } from "./about";

/** git as a repo with these answers prints them, by the command's words after -C <folder>; an answer left out fails, as git does. */
const fake = (
  answers: Record<string, string>,
  asked: string[] = [],
  modules = ""
): Io => ({
  git: async (args) => {
    const at = args[0] === "-C" ? `${args[1]}: ` : "";
    const words = `${at}${args.slice(args[0] === "-C" ? 2 : 0).join(" ")}`;
    asked.push(words);
    const hit = answers[words];
    if (hit === undefined) {
      throw new Error(`fatal: ${words}`);
    }
    return hit;
  },
  read: async (dir) => (dir === ROOT ? modules : undefined),
});

const ROOT = "/work/kettle";
const NEWEST = Date.parse("2026-11-18T10:00:00Z") / 1000;
const TIP = "a".repeat(40);
const SINCE = new Date(NEWEST * 1000 - 90 * 86_400_000).toISOString();
/** The base's newest 90 days as git logs them, a commit a line: when, in seconds, `ago` days before the newest, then who. */
const log = (...by: [name: string, commits: number, ago?: number][]) =>
  by
    .flatMap(([name, n, ago = 0]) =>
      Array.from({ length: n }, () => `${NEWEST - ago * 86_400}\t${name}\n`)
    )
    .join("");
const LOG = `log --since=${SINCE} --format=%ct%x09%aN`;
const repo = (more: Record<string, string> = {}) => ({
  [`${ROOT}: symbolic-ref --short refs/remotes/origin/HEAD`]: "origin/main\n",
  [`${ROOT}: for-each-ref --format=%(refname:lstrip=2) refs/heads`]:
    "main\nwt/lid\nwt/spout\n",
  [`${ROOT}: rev-list --count refs/heads/main`]: "1234\n",
  [`${ROOT}: worktree list --porcelain`]: [
    `worktree ${ROOT}\nHEAD aaa\nbranch refs/heads/main\n`,
    "worktree /work/wt-lid\nHEAD bbb\nbranch refs/heads/wt/lid\n",
    "worktree /work/wt-old\nHEAD ccc\nbranch refs/heads/wt/old\nprunable gitdir file points to non-existent location\n",
    "worktree /work/wt-spout\nHEAD ddd\ndetached\n",
  ].join("\n"),
  [`${ROOT}: rev-parse --git-dir --show-toplevel`]: `.git\n${ROOT}\n`,
  [`${ROOT}: log -1 --format=%H %ct refs/heads/main`]: `${TIP} ${NEWEST}\n`,
  [`${ROOT}: ${LOG} refs/heads/main`]: log(
    ["Mo Tran", 1, 89],
    ["Robin Ash", 12],
    ["Kit Moss", 3, 40],
    ["Sam Lee", 7, 1],
    ["Al Fern", 2, 40],
    ["Jo Reed", 1]
  ),
  ...more,
});
const none: Gh = async () => {
  throw new Error("no gh here");
};

describe("aboutOf: what Overview tells of a repo beyond its tree docs", () => {
  test("its base's commits, its branches, its worktrees but its own folder and a deleted one, and the five who wrote most on the base", async () => {
    const asked: string[] = [];
    const about = await aboutOf(fake(repo(), asked), ROOT, {
      prs: Promise.resolve(undefined),
      linked: {},
      served: () => undefined,
    });
    expect(about).toEqual({
      base: "main",
      commits: 1234,
      branches: 3,
      worktrees: 2,
      related: [],
      contributors: [
        { name: "Robin Ash", commits: 12 },
        { name: "Sam Lee", commits: 7 },
        { name: "Kit Moss", commits: 3 },
        { name: "Al Fern", commits: 2 },
        { name: "Jo Reed", commits: 1 },
      ],
      pulse: { to: "2026-11-18T10:00:00.000Z", days: expect.any(Array) },
    });
    // A number a day, the newest commit's last
    expect(about.pulse!.days).toHaveLength(90);
    expect(
      about.pulse!.days.flatMap((n, i) => (n ? [[89 - i, n]] : []))
    ).toEqual([
      [89, 1],
      [40, 5],
      [1, 7],
      [0, 13],
    ]);
    // Over the 90 days to the base's newest commit, not to today: a repo left a while reads the same
    expect(asked).toContain(`${ROOT}: ${LOG} refs/heads/main`);
    // Names and counts only: no email is ever asked for
    expect(asked.join("\n")).not.toMatch(/%[ac][eE]|email/);
  });

  test("in a workspace, the branches and worktrees of every repo inside it, and how many repos (ADR-142); the commits its own", async () => {
    const about = await aboutOf(
      fake(
        repo({
          [`${ROOT}: --literal-pathspecs ls-files -s -z -- .gitmodules lid`]: `160000 ${TIP} 0\tlid\0`,
          [`${ROOT}/lid: --literal-pathspecs --git-dir=.git ls-files -s -z -- .gitmodules`]:
            "",
          [`${ROOT}/lid: for-each-ref --format=%(refname) refs/heads`]:
            "refs/heads/main\nrefs/heads/wt/lid\n",
          [`${ROOT}/lid: worktree list --porcelain`]: [
            `worktree ${ROOT}/lid\nHEAD aaa\nbranch refs/heads/main\n`,
            "worktree /work/lid-2\nHEAD bbb\nbranch refs/heads/wt/lid\n",
          ].join("\n"),
          [`${ROOT}/lid: rev-parse --git-dir --show-toplevel`]: `.git\n${ROOT}/lid\n`,
        }),
        [],
        '[submodule "lid"]\n\tpath = lid\n'
      ),
      ROOT,
      { prs: Promise.resolve(undefined), linked: {}, served: () => undefined }
    );
    expect(about).toMatchObject({
      commits: 1234,
      branches: 5,
      worktrees: 3,
      repos: 2,
    });
  });

  test("the base as git has it: origin's when there is no branch of its name here, as a fresh clone has", async () => {
    const about = await aboutOf(
      fake({
        ...repo(),
        [`${ROOT}: for-each-ref --format=%(refname:lstrip=2) refs/heads`]:
          "wt/lid\n",
        [`${ROOT}: rev-list --count refs/remotes/origin/main`]: "40\n",
        [`${ROOT}: log -1 --format=%H %ct refs/remotes/origin/main`]: `${"b".repeat(40)} ${NEWEST}\n`,
        [`${ROOT}: ${LOG} refs/remotes/origin/main`]: log(["Robin Ash", 40]),
      }),
      ROOT,
      { prs: Promise.resolve(undefined), linked: {}, served: () => undefined }
    );
    expect([about.base, about.commits, about.branches]).toEqual([
      "main",
      40,
      1,
    ]);
    expect(about.contributors).toEqual([{ name: "Robin Ash", commits: 40 }]);
  });

  test("its PRs by state, as gh counted them; none when gh can't", async () => {
    const about = await aboutOf(fake(repo()), ROOT, {
      prs: Promise.resolve({ open: 4, merged: 310, closed: 12 }),
      linked: {},
      served: () => undefined,
    });
    expect(about.prs).toEqual({ open: 4, merged: 310, closed: 12 });
  });

  test("the repos linked to it, each with the branch it has out and its name here when served; a detached one has none", async () => {
    const about = await aboutOf(
      fake(
        repo({
          "/work/teapot: symbolic-ref -q HEAD": "refs/heads/wt/handle\n",
          // Detached, git -q says nothing and exits 1
          "/work/cups: symbolic-ref -q HEAD": "",
        })
      ),
      ROOT,
      {
        prs: Promise.resolve(undefined),
        linked: { teapot: "/work/teapot", cups: "/work/cups", gone: "/x" },
        served: (top) => (top === "/work/teapot" ? "teapot" : undefined),
      }
    );
    expect(about.related).toEqual([
      {
        name: "teapot",
        path: "/work/teapot",
        branch: "wt/handle",
        project: "teapot",
      },
      { name: "cups", path: "/work/cups" },
      { name: "gone", path: "/x" },
    ]);
  });

  test("its parent: the repo it's a submodule of, by its folder and its name here when served; its upstream remote's URL, never a password", async () => {
    const about = await aboutOf(
      fake(
        repo({
          [`${ROOT}: rev-parse --show-superproject-working-tree`]:
            "/work/harbor\n",
          [`${ROOT}: remote get-url upstream`]:
            "https://robin:ghp_secret@github.com/example/kettle-base.git\n",
        })
      ),
      ROOT,
      {
        prs: Promise.resolve(undefined),
        linked: {},
        served: (top) => (top === "/work/harbor" ? "harbor" : undefined),
      }
    );
    expect(about.parent).toEqual({
      of: { path: "/work/harbor", project: "harbor" },
      upstream: "https://github.com/example/kettle-base.git",
    });
    // An ssh one keeps its user, which is no secret; a superproject not served has no name here
    const ssh = await aboutOf(
      fake(
        repo({
          [`${ROOT}: rev-parse --show-superproject-working-tree`]: "",
          [`${ROOT}: remote get-url upstream`]:
            "git@github.com:example/kettle-base.git\n",
        })
      ),
      ROOT,
      { prs: Promise.resolve(undefined), linked: {}, served: () => undefined }
    );
    expect(ssh.parent).toEqual({
      upstream: "git@github.com:example/kettle-base.git",
    });
    const sub = await aboutOf(
      fake(
        repo({
          [`${ROOT}: rev-parse --show-superproject-working-tree`]:
            "/work/harbor\n",
        })
      ),
      ROOT,
      { prs: Promise.resolve(undefined), linked: {}, served: () => undefined }
    );
    expect(sub.parent).toEqual({ of: { path: "/work/harbor" } });
  });

  test("its base's commits and who made them, which walk its history, are counted once a tip: asked again with the base where it was, neither runs", async () => {
    const newest = `${ROOT}: log -1 --format=%H %ct refs/heads/main`;
    const answers = repo({ [newest]: `${"c".repeat(40)} ${NEWEST}\n` });
    const asked: string[] = [];
    const ask = () =>
      aboutOf(fake(answers, asked), ROOT, {
        prs: Promise.resolve(undefined),
        linked: {},
        served: () => undefined,
      });
    const first = await ask();
    expect(asked.filter((a) => /rev-list|--since/.test(a))).toHaveLength(2);
    asked.length = 0;
    expect(await ask()).toEqual(first);
    expect(asked.filter((a) => /rev-list|--since/.test(a))).toEqual([]);
    // The base moved: counted again
    answers[newest] = `${"d".repeat(40)} ${NEWEST}\n`;
    answers[`${ROOT}: rev-list --count refs/heads/main`] = "1235\n";
    expect((await ask()).commits).toBe(1235);
  });

  test("a repo with no commit yet: nothing counted, no one wrote it, and no parent", async () => {
    const about = await aboutOf(
      fake({
        [`${ROOT}: for-each-ref --format=%(refname:lstrip=2) refs/heads`]: "",
        [`${ROOT}: symbolic-ref -q HEAD`]: "refs/heads/main\n",
        [`${ROOT}: worktree list --porcelain`]: `worktree ${ROOT}\nHEAD 0000\nbranch refs/heads/main\n`,
        [`${ROOT}: rev-parse --git-dir --show-toplevel`]: `.git\n${ROOT}\n`,
      }),
      ROOT,
      { prs: Promise.resolve(undefined), linked: {}, served: () => undefined }
    );
    expect(about).toEqual({
      base: "main",
      commits: 0,
      branches: 0,
      worktrees: 0,
      related: [],
      contributors: [],
    });
  });
});

test("sumPrs: the PRs of every repo gh could read, as one count; none when it could read none", () => {
  const a = { open: 2, merged: 5, closed: 1 };
  expect(sumPrs([a, undefined, { open: 1, merged: 0, closed: 3 }])).toEqual({
    open: 3,
    merged: 5,
    closed: 4,
  });
  expect(sumPrs([undefined, undefined])).toBeUndefined();
});

describe("prCounts: a repo's PRs by state, as GitHub counts them", () => {
  test("one GraphQL ask through gh, its owner and name the folder's own; drafts counted among the open", async () => {
    const asks: [string[], string][] = [];
    const run: Gh = async (args, cwd) => {
      asks.push([args, cwd]);
      return JSON.stringify({
        data: {
          repository: {
            open: { totalCount: 4 },
            merged: { totalCount: 310 },
            closed: { totalCount: 12 },
          },
        },
      });
    };
    expect(await prCounts(run, ROOT)).toEqual({
      open: 4,
      merged: 310,
      closed: 12,
    });
    expect(asks).toHaveLength(1);
    const [args, cwd] = asks[0]!;
    expect(cwd).toBe(ROOT);
    expect(args.slice(0, 6)).toEqual([
      "api",
      "graphql",
      "-F",
      "owner={owner}",
      "-F",
      "name={repo}",
    ]);
    expect(args.join(" ")).toMatch(/pullRequests\(states: OPEN\)/);
  });

  test("none when gh can't: not installed, signed out, no GitHub remote, or an answer that isn't GitHub's", async () => {
    expect(await prCounts(none, ROOT)).toBeUndefined();
    expect(
      await prCounts(async () => '{"data":{"repository":null}}', ROOT)
    ).toBeUndefined();
    expect(await prCounts(async () => "not json", ROOT)).toBeUndefined();
  });
});
