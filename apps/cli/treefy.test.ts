import { readFileSync } from "node:fs";

import { expect, test } from "vitest";

import { treefy } from "./shared/fixture";

test("treefy --version prints the CLI's version, the one its package.json holds", () => {
  const { version } = JSON.parse(
    readFileSync(`${import.meta.dirname}/package.json`, "utf-8")
  );
  expect(version).toMatch(/^\d+\.\d+\.\d+$/);
  expect(treefy(["--version"])).toBe(`${version}\n`);
});
