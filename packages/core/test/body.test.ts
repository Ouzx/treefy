import { describe, expect, test } from "vitest";

import {
  answered,
  carries,
  CONTINUED,
  flows,
  header,
  parts,
  quiet,
  unanswered,
} from "../src";
import type { DocChange, Doubted, Review } from "../src";

// A PR body, written by the CLI and read back by the app: its parts here, the CLI's treefy review --body and check in its own tests

const review = {
  repos: [{ path: "", base: "a", head: "b" }],
  flags: [
    {
      kind: "unexplained",
      file: "src/log.ts",
      hunks: [0],
      text: "src/log.ts: 1 hunk no node explains",
    },
    {
      kind: "unbacked",
      doc: "docs/brew.md",
      node: "0.1",
      text: "docs/brew.md › heat: @kettle backs no code",
    },
  ],
} as unknown as Review;

test("a PR body's answers (ADR-122): each flag's after its arrow, the flag as the body writes it, GitHub's line ends too; none for one left open", () => {
  const body =
    "Why it changes.\r\n\r\n## Flags\r\n\r\n- src/log.ts: 1 hunk no node explains → a debug log, gone before merge\r\n- docs/brew.md › heat: @<!-- -->kettle backs no code → \r\n";
  expect(answered(review, body)).toEqual({
    "src/log.ts: 1 hunk no node explains": "a debug log, gone before merge",
  });
  expect(unanswered(review, body).map((f) => f.text)).toEqual([
    "docs/brew.md › heat: @kettle backs no code",
  ]);
});

test("that no doc covers it yet is no answer to code no node explains: it says what the flag does, not why it needs none", () => {
  const says = (why: string) =>
    Object.values(
      answered(review, `- src/log.ts: 1 hunk no node explains → ${why}`)
    );
  for (const why of [
    "no tree doc covers it yet; its flows are drawn above",
    "No doc for this area.",
    "There is no flow here yet",
    "not documented yet",
    "no existing node names it",
  ]) {
    expect([why, says(why)]).toEqual([why, []]);
  }
  for (const why of [
    "a log line; no flow names logging",
    "no behavior changes: a rename",
    "Not used in production: a dev script",
  ]) {
    expect(says(why)).toEqual([why]);
  }
  // Another kind of flag is about a doc, and may well say there is none
  expect(
    answered(
      review,
      "- docs/brew.md › heat: @<!-- -->kettle backs no code → no doc change needed"
    )
  ).toHaveProperty(["docs/brew.md › heat: @kettle backs no code"]);
});

test("a workspace's flags are answered by the PR of the repo each is in, as that repo's own review words them", () => {
  const text = "src/log.ts: 1 hunk no node explains";
  const workspace = {
    repos: [
      { path: "", base: "a", head: "b" },
      { path: "app", base: "a", head: "b" },
      { path: "web", base: "a", head: "b" },
    ],
    flags: ["app", "web"].map((repo) => ({
      kind: "unexplained",
      file: `${repo}/src/log.ts`,
      hunks: [0],
      text: `${repo}/${text}`,
    })),
  } as unknown as Review;
  expect(
    answered(workspace, { app: `- ${text} → a debug log`, web: "Words." })
  ).toEqual({ [`app/${text}`]: "a debug log" });
});

describe("body: a PR body's parts", () => {
  const changed = {
    ...review,
    docs: [
      {
        path: "docs/brew.md",
        title: "Brewing @home",
        status: "renamed",
        from: "docs/tea.md",
        tree: "Brewing\n└── heat → src/kettle.ts\n\n",
        sections: [
          {
            heading: "heat",
            change: "~",
            lines: [" ```ts", "-boil()", "+boil(90)", " ```"],
          },
          { heading: "", change: "+", lines: ["+Why it brews"] },
          { heading: "pour", lines: [" as it was"] },
        ],
      },
    ],
  } as unknown as Review;

  test("the flows under ## Flow, each section changed in a diff block fenced past the fences in it; the flags to answer; the doubts; the heading treefy files writes under", () => {
    const doubts = [
      {
        file: "src/kettle.ts",
        hunk: 0,
        lines: [3, 5],
        doubt: { why: "is 90 right for @green tea?" },
      },
      { file: "src/log.ts", hunk: 0, lines: [7, 7], doubt: { why: "kept?" } },
    ] as unknown as Doubted[];
    expect(parts(changed, doubts)).toEqual({
      comments: [],
      body: [
        "## Flow",
        "",
        "### docs/brew.md: Brewing @<!-- -->home (renamed from docs/tea.md)",
        "",
        "Brewing",
        "└── heat → src/kettle.ts",
        "",
        "#### heat (changed)",
        "",
        "````diff",
        " ```ts",
        "-boil()",
        "+boil(90)",
        " ```",
        "````",
        "",
        "#### (under the tree) (added)",
        "",
        "```diff",
        "+Why it brews",
        "```",
        "",
        "## Flags",
        "",
        "- src/log.ts: 1 hunk no node explains",
        "- docs/brew.md › heat: @<!-- -->kettle backs no code",
        "",
        "## Doubts",
        "",
        "- `src/kettle.ts:3-5`: is 90 right for @<!-- -->green tea?",
        "- `src/log.ts:7`: kept?",
        "",
        "## Changed files",
        "",
      ].join("\n"),
    });
    // Printed as a review, not a PR body: the words as written
    expect(flows(changed, "##")[0]).toBe(
      "## docs/brew.md: Brewing @home (renamed from docs/tea.md)"
    );
  });

  test("no flow touched, no ## Flow; no flag, None.", () => {
    expect(
      parts({ ...review, flags: [], docs: [] } as unknown as Review).body
    ).toBe("## Flags\n\nNone.\n\n## Changed files\n");
  });

  test("an @ mentions no one, a code span kept as written; a hunk's header as git writes it", () => {
    expect(quiet("@kettle and `@kettle`")).toBe(
      "@<!-- -->kettle and `@kettle`"
    );
    expect(header({ old: 3, oldLines: 1, new: 3, newLines: 2 } as never)).toBe(
      "@@ -3 +3,2 @@"
    );
  });
});

describe("a PR's flows past GitHub's 65,536 characters (ADR-128)", () => {
  /** A doc added with a tree of about `size` characters. */
  const big = (path: string, size: number) =>
    ({
      path,
      title: path,
      status: "added",
      tree: `${"+├── a step of the flow → src/x.ts\n".repeat(Math.ceil(size / 34))}`,
      sections: [],
    }) as unknown as DocChange;
  const of = (...docs: DocChange[]) => ({ ...review, docs }) as Review;
  const shown = (d: DocChange) =>
    flows(of(d), "###", quiet).join("\n").trimEnd();

  test("the body holds the docs, in order, while it stays within half the limit, the other half for the author's words, answers and changed files; the rest continue in comments, each within the limit, a doc never cut", () => {
    const [a, b, c, d, e] = [
      big("docs/a.md", 20_000),
      big("docs/b.md", 20_000),
      big("docs/c.md", 20_000),
      big("docs/d.md", 30_000),
      big("docs/e.md", 70_000),
    ];
    const { body, comments } = parts(of(a, b, c, d, e));
    expect(body.length).toBeLessThanOrEqual(65_536 / 2);
    expect(body).toContain(shown(a));
    expect(body).toContain(
      "_The flows of `docs/b.md`, `docs/c.md`, `docs/d.md`, `docs/e.md` are in the comments below, each headed Flow, continued: a PR body holds at most 65,536 characters._"
    );
    expect(body.indexOf("## Flags")).toBeGreaterThan(body.indexOf(shown(a)));
    expect(comments.map((x) => x.split("\n")[0])).toEqual([
      `${CONTINUED} (1/3)`,
      `${CONTINUED} (2/3)`,
      `${CONTINUED} (3/3)`,
    ]);
    expect(comments[0]).toContain(`${shown(b)}\n\n${shown(c)}`);
    expect(comments[1]).toContain(shown(d));
    // A doc past the limit alone has a comment of its own, which GitHub refuses: that doc wants splitting
    expect(comments[2]).toBe(`${CONTINUED} (3/3)\n\n${shown(e)}\n`);
    expect(comments.slice(0, 2).every((x) => x.length <= 65_536)).toBe(true);
    // Every doc is shown whole, once, by the body or one comment
    expect([a, b, c, d, e].every((x) => carries([body, ...comments], x))).toBe(
      true
    );
  });

  test("a workspace's own PR leaves a repo whose own PR shows its flows to that PR, a line linking it", () => {
    const own = big("docs/index.md", 100);
    const lib = big("lib/docs/job.md", 100);
    const { body } = parts(of(own, lib), [], {
      lib: "https://github.com/o/lib/pull/7",
    });
    expect(body).toContain(
      "## Flow\n\n- lib: its flows are in its own PR, https://github.com/o/lib/pull/7\n\n### docs/index.md"
    );
    expect(body).not.toContain("lib/docs/job.md");
  });

  test("a PR shows a doc's flows as they are now when its body or one comment holds them whole, with no section after them only an older copy has", () => {
    const d = {
      ...big("docs/a.md", 100),
      sections: [{ heading: "send it", change: "+", lines: ["+One."] }],
    } as unknown as DocChange;
    const now = shown(d);
    expect(carries([`Why.\n\n## Flow\n\n${now}\n\n## Flags\n`], d)).toBe(true);
    expect(carries(["Why.", `${CONTINUED} (1/1)\n\n${now}\n`], d)).toBe(true);
    // An older copy: its tree, or a section the doc no longer changes after it
    expect(carries([now.replace("a step", "one step")], d)).toBe(false);
    expect(
      carries([`${now}\n\n#### pour (added)\n\n\`\`\`diff\n+Hot.\n\`\`\`\n`], d)
    ).toBe(false);
    // Cut across two comments, it isn't shown whole
    const half = now.length / 2;
    expect(carries([now.slice(0, half), now.slice(half)], d)).toBe(false);
  });
});
