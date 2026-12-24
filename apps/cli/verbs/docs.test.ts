import { symlinkSync } from "node:fs";

import * as fx from "@treefy/core/test/fixture";
import { t } from "@treefy/core/test/shape";
import { doubts } from "@treefy/local/shared/notes";
import { expect, test } from "vitest";

import { treefy } from "../shared/fixture";
import { run } from "../shared/workspace";

test("treefy docs lists the tree docs here; given files, the ones whose nodes name them, with those nodes", () => {
  const dir = fx.repo({
    "src/job.ts":
      "export function send(batch: string[]) {\n  return batch.length\n}\n",
    "src/retry.ts": "export const again = 3\n",
    "docs/job.md": t(
      "# Uploads",
      "",
      "```text",
      "Upload job (src/job.ts)",
      "├── pick the batch",
      "│     the oldest first, by src/job.ts:2",
      "└── send it → job.ts#send",
      "```",
      "",
      "## send it",
      "",
      "A failure retries by `../src/retry.ts#again`.",
      ""
    ),
    "docs/notes.md": t(
      "# Notes",
      "",
      "Words come first, so this is no tree doc.",
      "",
      "```text",
      "Upload job",
      "└── send it → src/job.ts#send",
      "```",
      ""
    ),
    "docs/restore.md": t(
      "# Restores",
      "",
      "```text",
      "Restore check",
      "└── a stale volume → back up now (/src/retry.ts)",
      "```",
      ""
    ),
  });
  expect(treefy(["docs"], dir)).toBe(
    t("docs/job.md: Uploads", "docs/restore.md: Restores", "")
  );
  expect(treefy(["docs", "src/job.ts"], dir)).toBe(
    t(
      "docs/job.md: Uploads",
      "- Upload job (src/job.ts)",
      "- pick the batch (src/job.ts:2)",
      "- send it (job.ts#send)",
      ""
    )
  );
  // Paths from the folder it runs in; a reference names a file from the repo's top, the doc's folder, or as the one file whose path ends with it
  expect(treefy(["docs", "retry.ts"], `${dir}/src`)).toBe(
    t(
      "docs/job.md: Uploads",
      "- send it (../src/retry.ts#again)",
      "docs/restore.md: Restores",
      "- a stale volume (/src/retry.ts)",
      ""
    )
  );
  expect(treefy(["docs", "src/other.ts"], dir)).toBe("");
});

test("treefy docs <file> says which of the nodes that name it are must-read", () => {
  const dir = fx.repo({
    "src/pay.ts": "export function charge() {}\n",
    "docs/pay.md": t(
      "# Pay",
      "",
      "```tree",
      "Legend: ① must read",
      "Pay",
      "└── charge the card ① → src/pay.ts#charge",
      "```",
      ""
    ),
  });
  expect(treefy(["docs", "src/pay.ts"], dir)).toBe(
    "docs/pay.md: Pay\n- charge the card (src/pay.ts#charge), must read\n"
  );
});

test("a repo named by an absolute path through a link to it is the repo: docs finds the file's nodes, doc add its flags, doubt its lines", () => {
  const dir = fx.repo({
    "src/pay.ts": "export function charge() {}\n",
    "docs/index.md": t(
      "# Pay",
      "",
      "```tree",
      "Pay",
      "└── charge the card → src/pay.ts#charge",
      "```",
      ""
    ),
  });
  const link = `${fx.scratch()}/link`;
  symlinkSync(dir, link);
  const named = "docs/index.md: Pay\n- charge the card (src/pay.ts#charge)\n";
  expect(treefy(["docs", `${link}/src/pay.ts`], dir)).toBe(named);
  expect(
    run(
      ["doc", "add", `${link}/docs/refund.md`, "Refund"],
      dir,
      "Refund\n└── give it back\n"
    )
  ).toEqual([
    0,
    t(
      "Wrote docs/refund.md; the review flags it, each with its fix:",
      "- docs/refund.md: the root tree, docs/index.md, can't reach it → link it from a node of a doc the root reaches",
      ""
    ),
  ]);
  expect(treefy(["doubt", `${link}/src/pay.ts:1`, "a", "guess"], dir)).toMatch(
    /^Saved the doubt/
  );
  expect(doubts(`${dir}/.git/treefy`)[0]!.file).toBe("src/pay.ts");
});
