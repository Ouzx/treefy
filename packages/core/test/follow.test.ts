import { describe, expect, test } from "vitest";

import {
  addedNode,
  changedNode,
  deletedDoc,
  deletedNode,
  movedDoc,
  movedNode,
} from "../src";
import type { Spot } from "../src";
import { io, repo, t } from "./fixture";

const RETRY = t(
  "# Retries",
  "",
  "```tree",
  "Retry job",
  "├── 1. Wait a minute",
  "└── 2. Try again",
  "```",
  "",
  "## Wait a minute",
  "",
  "Twice as long each time.",
  ""
);
const UPLOAD = t(
  "# Uploads",
  "",
  "```tree",
  "Upload job",
  "├── Send it → src/upload.ts#send",
  "└── Failed → alert ← see [[docs/retry]]",
  "      after [[retry#Wait a minute|a while]], twice",
  "```",
  "",
  "As [[docs/retry#Wait a minute]] says, in a table: [[docs/retry#Wait a minute\\|wait]].",
  "",
  "```md",
  "[[docs/retry#Wait a minute]] in code",
  "```",
  ""
);
const files = {
  "docs/index.md": t(
    "# App",
    "",
    "```tree",
    "App",
    "├── Uploads → [[docs/upload]]",
    "└── Retries → [[docs/retry]]",
    "```",
    ""
  ),
  "docs/retry.md": RETRY,
  "docs/upload.md": UPLOAD.replaceAll("\n", "\r\n"),
  "README.md": "Words with [[docs/retry]], no tree doc.\n",
};
const lf = (x?: string) => x?.replaceAll("\r\n", "\n");

describe("links follow what they name", () => {
  test("a node's new label is in every link to it, in a tree and in words, never in code; a CRLF doc stays one", async () => {
    const dir = repo(files);
    const { at, files: out } = await changedNode(
      io,
      dir,
      "docs/retry.md#Wait a minute",
      { label: "Hold on" }
    );
    expect(at).toBe("docs/retry.md#Hold on");
    expect([...out.keys()]).toEqual(["docs/retry.md", "docs/upload.md"]);
    expect(out.get("docs/retry.md")).toBe(
      RETRY.replaceAll("Wait a minute", "Hold on")
    );
    expect(lf(out.get("docs/upload.md"))).toBe(
      UPLOAD.replace("[[retry#Wait a minute|", "[[retry#Hold on|")
        .replace("As [[docs/retry#Wait a minute]]", "As [[docs/retry#Hold on]]")
        .replace("[[docs/retry#Wait a minute\\|", "[[docs/retry#Hold on\\|")
    );
    expect(out.get("docs/upload.md")).toContain("\r\n");
    await expect(
      changedNode(io, dir, "docs/retry.md#Wait a minute", { label: "a [b]" })
    ).rejects.toThrow('no link can name "a [b]"');
  });

  test("a link never comes to name another node: one that would come before the node it names, or take its name, is refused", async () => {
    const at = "docs/retry.md";
    const why = 'docs/upload.md links to "Wait a minute"';
    // With no section, whose heading would refuse some of these first
    const bare = repo({ ...files, [at]: RETRY.split("\n## ")[0]! });
    const add = (spot: Spot) => addedNode(io, bare, spot, "Wait a minute");
    await expect(add({ before: `${at}#Wait a minute` })).rejects.toThrow(why);
    expect((await add({ before: `${at}#Try again` })).names).toEqual([
      `${at}#Retry job › Wait a minute:2`,
    ]);
    const twice = (label: string) =>
      changedNode(io, bare, `${at}#${label}`, { label: "Wait a minute" });
    // A later node of the name leaves the link where it was
    expect((await twice("Try again")).files.size).toBe(1);
    await expect(twice("")).rejects.toThrow(why);
    // Renamed to an earlier one's, its own links would go to that one
    await expect(
      changedNode(io, bare, `${at}#Wait a minute`, { label: "Retry job" })
    ).rejects.toThrow(why);
    await expect(
      movedNode(
        io,
        repo({
          ...files,
          [at]: RETRY.split("\n## ")[0]!,
          "docs/late.md": t(
            "# Late",
            "",
            "```tree",
            "Late",
            "└── Wait a minute",
            "```",
            ""
          ),
        }),
        `${at}#Wait a minute`,
        { under: "docs/late.md#" }
      )
    ).rejects.toThrow(why);
  });

  test("a node that goes to a doc with one of its name there, no link by it: that one's links stay", async () => {
    const dir = repo({
      ...files,
      "docs/jobs.md": t(
        "# Jobs",
        "",
        "```tree",
        "Jobs",
        "├── Try again",
        "└── Wait a minute",
        "```",
        ""
      ),
      "docs/upload.md": UPLOAD.replaceAll("retry#Wait", "jobs#Wait"),
      "docs/retry.md": RETRY.split("\n## ")[0]!,
    });
    const { at } = await movedNode(io, dir, "docs/retry.md#Wait a minute", {
      under: "docs/jobs.md#",
    });
    expect(at).toBe("docs/jobs.md#Jobs › Wait a minute:2");
  });

  test("a doc's new path is in every link to it; one that names it still by the end of its path stays", async () => {
    const dir = repo(files);
    const out = await movedDoc(io, dir, "docs/retry.md", "docs/jobs/retry.md");
    expect(out.get("docs/retry.md")).toBeUndefined();
    expect(out.has("docs/retry.md")).toBe(true);
    expect(out.get("docs/jobs/retry.md")).toBe(RETRY);
    expect(out.get("docs/index.md")).toContain("[[docs/jobs/retry]]");
    const up = lf(out.get("docs/upload.md"))!;
    expect(up).toContain("alert ← see [[docs/jobs/retry]]");
    expect(up).toContain("after [[retry#Wait a minute|a while]], twice");
    expect(up).toContain("As [[docs/jobs/retry#Wait a minute]] says");
    await expect(
      movedDoc(io, dir, "docs/retry.md", "docs/upload.md")
    ).rejects.toThrow("docs/upload.md is there already");
    await expect(movedDoc(io, dir, "README.md", "a.md")).rejects.toThrow(
      "no tree doc README.md: treefy docs lists them"
    );
  });

  test("a link that named another doc by the end of its path names it still, once a doc of that name comes", async () => {
    const dir = repo(files);
    const out = await movedDoc(io, dir, "docs/index.md", "jobs/retry.md");
    expect(lf(out.get("docs/upload.md"))).toContain(
      "after [[docs/retry#Wait a minute|a while]], twice"
    );
  });

  test("a doc deleted leaves no arrow or cross-link to it; a link among other words stays, to reword", async () => {
    const out = await deletedDoc(io, repo(files), "docs/retry.md");
    expect([out.has("docs/retry.md"), out.get("docs/retry.md")]).toEqual([
      true,
      undefined,
    ]);
    expect(out.get("docs/index.md")).toContain("└── Retries\n");
    const up = lf(out.get("docs/upload.md"))!;
    expect(up).toContain("└── Failed → alert\n");
    expect(up).toContain("after [[retry#Wait a minute|a while]], twice");
  });

  test("a node moved to another doc takes its section and the links to it along", async () => {
    const dir = repo(files);
    const { at, files: out } = await movedNode(
      io,
      dir,
      "docs/retry.md#Wait a minute",
      { before: "docs/upload.md#Failed" }
    );
    expect(at).toBe("docs/upload.md#Wait a minute");
    expect(out.get("docs/retry.md")).not.toContain("Wait a minute");
    const up = lf(out.get("docs/upload.md"))!;
    expect(up).toContain("├── 1. Wait a minute\n└── Failed");
    expect(up).toContain("## Wait a minute\n\nTwice as long each time.");
    expect(up).toContain("after [[docs/upload#Wait a minute|a while]], twice");
    expect(up).toContain("alert ← see [[docs/retry]]");
    const inside = await movedNode(io, dir, "docs/retry.md#Wait a minute", {
      after: "docs/retry.md#Try again",
    });
    expect([...inside.files.keys()]).toEqual(["docs/retry.md"]);
  });

  test("a node deleted says which sections went with it", async () => {
    const { files: out, sections } = await deletedNode(
      io,
      repo(files),
      "docs/retry.md#Wait a minute"
    );
    expect(sections).toEqual(["Wait a minute"]);
    expect(out.get("docs/retry.md")).toBe(
      t("# Retries", "", "```tree", "Retry job", "└── 2. Try again", "```", "")
    );
  });
});
