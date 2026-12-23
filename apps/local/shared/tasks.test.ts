import { taskOf } from "@treefy/core";
import { scratch } from "@treefy/core/test/fixture";
import { describe, expect, test } from "vitest";

import { aloneTask, branchesOf, joined, joinTask } from "./tasks";

describe("tasks.json: the branches linked by hand into one task (ADR-133)", () => {
  test("a branch is a task of its own until it joins another's; the ones that had joined it go with it", () => {
    const store = scratch();
    expect(joined(store)).toEqual({});
    expect(branchesOf(store, "a")).toEqual(["a"]);
    joinTask(store, "b", "a");
    joinTask(store, "d", "c");
    // c's task joins b's, which is a's
    joinTask(store, "c", "b");
    expect(joined(store)).toEqual({ b: "a", c: "a", d: "a" });
    expect(taskOf(joined(store), "d")).toBe("a");
    expect(branchesOf(store, "c")).toEqual(["a", "b", "c", "d"]);
    expect(() => joinTask(store, "a", "d")).toThrow(
      "a and d are one task already"
    );
  });

  test("alone again: only that branch leaves; when it's the one the others joined, they stay together", () => {
    const store = scratch();
    joinTask(store, "b", "a");
    joinTask(store, "c", "a");
    joinTask(store, "d", "a");
    aloneTask(store, "d");
    expect(joined(store)).toEqual({ b: "a", c: "a" });
    aloneTask(store, "a");
    expect(joined(store)).toEqual({ c: "b" });
    aloneTask(store, "a");
    expect(joined(store)).toEqual({ c: "b" });
  });
});
