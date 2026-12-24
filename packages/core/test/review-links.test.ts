import { describe, expect, onTestFinished, test } from "vitest";

import { review } from "../src";
import type { Io } from "../src";
import { io, branch, repo, t } from "./fixture";
import { JOB, doc, base, SEND } from "./review-helpers";

/** The repo the test is on; wt reviews one of its branches. */
let dir = "";
const wt = (name: string) => review(io, dir, { kind: "branch", name });

describe("links: each hunk to the nodes that explain it", () => {
  test("a hunk links to the node whose path#symbol it changes", async () => {
    dir = base();
    branch(dir, "wt/send", { "src/job.ts": SEND });
    const r = await wt("wt/send");
    expect(r.links).toEqual([
      {
        file: "src/job.ts",
        hunk: 0,
        doc: "docs/job.md",
        node: "0.1",
        ref: "src/job.ts#send",
        by: "symbol",
        lines: { side: "+", first: 5, last: 8 },
      },
    ]);
    expect(r.docs.map((d) => [d.path, d.status, d.title])).toEqual([
      ["docs/job.md", "unchanged", "Uploads"],
    ]);
    expect(r.flags).toEqual([]);
  });

  test("code removed with its node links to the node as it was", async () => {
    dir = base();
    branch(dir, "wt/drop", {
      "src/job.ts": JOB.slice(JOB.indexOf("export function send")),
      "docs/job.md": doc("└── 2. send it → src/job.ts#send"),
    });
    const r = await wt("wt/drop");
    expect(r.docs[0]!.tree).toBe(
      t(
        "```diff",
        " Upload job (src/job.ts)",
        "-├── 1. pick the batch → src/job.ts#pick",
        " └── 2. send it → src/job.ts#send",
        "```",
        ""
      )
    );
    expect(r.links).toEqual([
      {
        file: "src/job.ts",
        hunk: 0,
        doc: "docs/job.md",
        node: "0.0",
        ref: "src/job.ts#pick",
        by: "symbol",
        lines: { side: "-", first: 1, last: 3 },
      },
    ]);
    expect(r.flags).toEqual([]);
  });

  test("a hunk outside every symbol named in its file links to the nodes that name the whole file", async () => {
    dir = base();
    branch(dir, "wt/retry", {
      "src/job.ts": `${JOB}export function retry() {\n  return 3\n}\n`,
    });
    const r = await wt("wt/retry");
    expect(r.links).toEqual([
      {
        file: "src/job.ts",
        hunk: 0,
        doc: "docs/job.md",
        node: "0",
        ref: "src/job.ts",
        by: "path",
      },
    ]);
    expect(r.flags).toEqual([]);
  });

  test("git ended as the hunks are linked fails the review alone, whatever else waited on it: no failure is left for the process", async () => {
    dir = base();
    branch(dir, "wt/both", {
      "src/job.ts": SEND.replace("slots[0]", "slots[1]"),
    });
    const left: unknown[] = [];
    const hear = (e: unknown) => left.push(e);
    process.on("unhandledRejection", hear);
    onTestFinished(() => void process.off("unhandledRejection", hear));
    const ended: Io = {
      ...io,
      texts: (at, names) =>
        names.some((n) => n.endsWith("src/job.ts"))
          ? Promise.reject(new Error("git was ended"))
          : Promise.all(
              names.map((n) =>
                io.git(["-C", at, "show", n]).catch(() => undefined)
              )
            ),
    };
    await expect(
      review(ended, dir, { kind: "branch", name: "wt/both" })
    ).rejects.toThrow("git was ended");
    await new Promise((done) => setTimeout(done, 50));
    expect(left).toEqual([]);
  });

  test("a section names code for its node; a line reference names its file", async () => {
    dir = repo({
      "src/job.ts": JOB,
      "docs/job.md": `${doc("├── 1. pick the batch → src/job.ts:1", "└── 2. send it")}\n## send it\n\nCalls \`src/job.ts#send\`.\n`,
    });
    branch(dir, "wt/send", { "src/job.ts": SEND });
    branch(dir, "wt/pick", {
      "src/job.ts": JOB.replace("slots[0]", "slots[1]"),
    });
    expect(
      (await wt("wt/send")).links.map((l) => [l.node, l.ref, l.by])
    ).toEqual([["0.1", "src/job.ts#send", "symbol"]]);
    expect(
      (await wt("wt/pick")).links.map((l) => [l.node, l.ref, l.by])
    ).toEqual([
      ["0", "src/job.ts", "path"],
      ["0.0", "src/job.ts:1", "path"],
    ]);
  });
});
