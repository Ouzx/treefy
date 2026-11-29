import { describe, expect, test } from "vitest";

import { reviewFile } from "../src";
import type { Reviewed } from "../src";

const mine = (over: Partial<Reviewed> = {}): Reviewed => ({
  marks: [],
  marked: {},
  answers: {},
  ...over,
});

describe("reviewFile: the store's review.json as every part reads it", () => {
  const path = "/repo/.git/treefy/review.json";
  const text = JSON.stringify({
    version: 1,
    projects: { lib: { entries: { "branch:x": mine({ marks: ["c:a:1"] }) } } },
  });

  test("a repo's entries by its path from the home's root; none for another repo, or no file", () => {
    expect(
      reviewFile(text, path).projects.lib?.entries["branch:x"]!.marks
    ).toEqual(["c:a:1"]);
    expect(reviewFile(text, path).projects[""]).toBeUndefined();
    expect(reviewFile(undefined, path).projects).toEqual({});
  });

  test("a version it doesn't know, or text that isn't JSON, is an error that names the file", () => {
    expect(() => reviewFile('{"version":2}', path)).toThrow(
      `${path} is version 2`
    );
    expect(() => reviewFile("nope", path)).toThrow();
  });
});
