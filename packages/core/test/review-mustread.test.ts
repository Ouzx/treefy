import { describe, expect, test } from "vitest";

import { review, changeMark, docsNaming, mustReads } from "../src";
import { branch, io, repo, t } from "./fixture";

/** The repo the test is on; wt reviews one of its branches. */
let dir = "";
const wt = (name: string) => review(io, dir, { kind: "branch", name });

describe("must read: the changes a must-read node explains", () => {
  test("a hunk a link ties to a must-read node, or one under it, is must-read, by its change's mark; the rest aren't", async () => {
    const fn = (name: string) =>
      t(`export function ${name}() {`, "  return 1", "}", "");
    dir = repo({
      "src/pay.ts": fn("charge"),
      "src/log.ts": fn("log"),
      "docs/pay.md": t(
        "# Pay",
        "",
        "```tree",
        "Legend: ① must read",
        "Pay",
        "├── charge the card ① → src/pay.ts#charge",
        "└── log it → src/log.ts#log",
        "```",
        ""
      ),
    });
    const two = (name: string) => fn(name).replace("1", "2");
    branch(dir, "wt/two", {
      "src/pay.ts": two("charge"),
      "src/log.ts": two("log"),
    });
    const r = await wt("wt/two");
    const pay = r.files.find((f) => f.path === "src/pay.ts")!;
    expect(r.files).toHaveLength(2);
    expect([...mustReads(r)]).toEqual([changeMark(pay, 0)]);
    // The nodes that name a file say they're must-read, so an agent about to change it knows
    expect(
      (await docsNaming(io, dir, ["src/pay.ts", "src/log.ts"]))[0]!.nodes
    ).toEqual([
      {
        id: "0.0",
        label: "charge the card",
        refs: ["src/pay.ts#charge"],
        must: true,
      },
      { id: "0.1", label: "log it", refs: ["src/log.ts#log"] },
    ]);
  });
});
