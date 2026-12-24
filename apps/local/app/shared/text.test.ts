import { expect, test } from "vitest";

import type { Source } from "../types";

// The store sets the page's theme and sizes on the document: a stand-in for the browser's
(globalThis as { document?: unknown }).document = {
  documentElement: {
    setAttribute() {},
    removeAttribute() {},
    style: { setProperty() {} },
    classList: { toggle() {} },
  },
};
(globalThis as { screen?: unknown }).screen = { width: 1440 };
const { changes, src } = await import("../store");
const { readSince } = await import("./text");

let says = "one";
const asked: string[] = [];
src.value = {
  file: async (_: string, path: string, at?: { entry: string }) => {
    asked.push(at ? `${at.entry} ${path}` : path);
    return says;
  },
} as unknown as Source;
/** The files asked for since the last time this was called. */
const reads = () => asked.splice(0);

test("a file is read once for each change the server tells, however many places show it; one a commit holds, once", async () => {
  const head = { entry: "branch:wt/pay", side: "head" } as const;
  const commit = { entry: "commit:c1", side: "head" } as const;
  expect(await readSince("src/pay.ts")).toBe("one");
  await Promise.all([
    readSince("src/pay.ts"),
    readSince("src/pay.ts", head),
    readSince("src/pay.ts", commit),
  ]);
  expect(reads()).toEqual([
    "src/pay.ts",
    "branch:wt/pay src/pay.ts",
    "commit:c1 src/pay.ts",
  ]);
  says = "two";
  changes.value++;
  // Read a moment ago, but before the change: read again, by the first that asks
  expect(
    await Promise.all([
      readSince("src/pay.ts", head),
      readSince("src/pay.ts", head),
      readSince("src/pay.ts", commit),
    ])
  ).toEqual(["two", "two", "one"]);
  expect(reads()).toEqual(["branch:wt/pay src/pay.ts"]);
  expect(await readSince("src/pay.ts", head)).toBe("two");
  expect(reads()).toEqual([]);
});
