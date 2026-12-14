import { writeFileSync } from "node:fs";
import { join } from "node:path";

import * as fx from "@treefy/core/test/fixture";
import { describe, expect, test } from "vitest";

import { run } from "../shared/workspace";

describe("treefy check --commit: a commit refused while a flag of what it holds is neither fixed nor answered (the commit-msg hook)", () => {
  const job =
    "export function send(batch: string[]) {\n  return batch.length\n}\n";
  const doc = (tail = "") =>
    `# Uploads\n\n\`\`\`text\nUpload job (src/job.ts)\n└── send it → src/job.ts#send\n\`\`\`\n${tail}`;
  const msg = (dir: string, text: string) => {
    const file = join(dir, ".git", "COMMIT_EDITMSG");
    writeFileSync(file, text);
    return file;
  };

  test("a staged file no node explains refuses the commit, naming the flag and how to answer it", () => {
    const dir = fx.repo({ "src/job.ts": job, "docs/job.md": doc() });
    fx.write(dir, { "src/other.ts": "export const x = 1;\n" });
    fx.git(dir, "add", "src/other.ts");
    const [status, out] = run(
      ["check", "--commit", msg(dir, "feat: other\n")],
      dir
    );
    expect(status).toBe(1);
    expect(out).toContain("src/other.ts: 1 hunk no node explains");
    expect(out).toContain("Flags answered:");
  });

  test("answered under a Flags answered: paragraph naming the flag's place, it passes; a doc's node by its doc and its label's first words", () => {
    const dir = fx.repo({ "src/job.ts": job, "docs/job.md": doc() });
    fx.write(dir, { "src/other.ts": "export const x = 1;\n" });
    fx.git(dir, "add", "-A");
    const answered =
      "feat: other\n\nFlags answered:\n- src/other.ts: a scratch file, not a flow\n\nCo-Authored-By: x\n";
    expect(run(["check", "--commit", msg(dir, answered)], dir)[0]).toBe(0);
    // A tree doc's node changed with no code: its doc › its label
    fx.git(dir, "commit", "-qm", "other");
    fx.write(dir, { "docs/job.md": doc().replace("send it", "send them") });
    fx.git(dir, "add", "-A");
    const [refused, out] = run(
      ["check", "--commit", msg(dir, "docs: words\n")],
      dir
    );
    expect([refused, out]).toEqual([
      1,
      expect.stringContaining("docs/job.md › send them"),
    ]);
    expect(
      run(
        [
          "check",
          "--commit",
          msg(
            dir,
            "docs: words\n\nFlags answered:\n- docs/job.md › send them: words only\n"
          ),
        ],
        dir
      )[0]
    ).toBe(0);
  });

  test("only what the commit holds counts: a flag of a file left unstaged doesn't hold it back; nothing staged, nothing to check", () => {
    const dir = fx.repo({ "src/job.ts": job, "docs/job.md": doc() });
    fx.write(dir, {
      "src/other.ts": "export const x = 1;\n",
      "notes.txt": "a\n",
    });
    fx.git(dir, "add", "notes.txt");
    const [status, out] = run(
      ["check", "--commit", msg(dir, "chore: notes\n")],
      dir
    );
    expect(out).not.toContain("src/other.ts");
    expect(out).toContain("notes.txt");
    expect(status).toBe(1);
    fx.git(dir, "reset", "-q");
    expect(
      run(["check", "--commit", msg(dir, "chore: nothing\n")], dir)[0]
    ).toBe(0);
  });
});
