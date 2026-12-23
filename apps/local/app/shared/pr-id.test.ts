import { idIn, idWords } from "@treefy/core";
import { describe, expect, test } from "vitest";

import { PR } from "../../shared/http";

describe("a PR's id says the repo it's in, so #7 of two repos are two", () => {
  test("the workspace's own stay as they were; one inside has its repo's path, which a note and a link take", () => {
    expect(idIn(undefined, "pr:7")).toBe("pr:7");
    expect(idIn("", "branch:wt/x")).toBe("branch:wt/x");
    expect(idIn("packages/app", "pr:7")).toBe("pr:packages/app:7");
    expect(idIn("app", "branch:wt/x")).toBe("branch:app:wt/x");
    for (const id of ["pr:7", "pr:packages/app:7", "branch:app:wt/x"]) {
      expect([id, PR.test(id)]).toEqual([id, true]);
    }
    for (const id of ["pr:", "pr:app:x", "pr:app:7 or", "pr::7", "7"]) {
      expect([id, PR.test(id)]).toEqual([id, false]);
    }
  });

  test("in words: its repo's name, then its number or its branch", () => {
    expect(
      ["pr:7", "pr:packages/app:7", "branch:wt/x", "branch:app:fix#3"].map(
        idWords
      )
    ).toEqual(["#7", "app #7", "branch wt/x", "app branch fix#3"]);
  });
});
