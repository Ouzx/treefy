import { describe, expect, test } from "vitest";

import { githubUrl, vscodeUrl } from "./editor";

describe("where you would edit", () => {
  test("VS Code opens a file at a line by its absolute path, a Windows drive's too", () => {
    expect(vscodeUrl("/home/me/shop", "src/job.ts", 12)).toBe(
      "vscode://file/home/me/shop/src/job.ts:12"
    );
    expect(vscodeUrl("/home/me/my shop", "src/a b.ts", 1)).toBe(
      "vscode://file/home/me/my%20shop/src/a%20b.ts:1"
    );
    expect(vscodeUrl("C:/work/shop", "src/job.ts", 3)).toBe(
      "vscode://file/C:/work/shop/src/job.ts:3"
    );
  });

  test("GitHub shows a file at a commit or branch, at a line when given", () => {
    expect(
      githubUrl("https://github.com/someone/sample", "main", "src/job.ts", 12)
    ).toBe("https://github.com/someone/sample/blob/main/src/job.ts#L12");
    expect(
      githubUrl("https://github.com/someone/sample", "wt/send", "docs/a b.md")
    ).toBe("https://github.com/someone/sample/blob/wt/send/docs/a%20b.md");
  });
});
