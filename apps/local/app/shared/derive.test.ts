import type { Flag } from "@treefy/core";
import { expect, test } from "vitest";

import { flagAfter } from "./derive";

const flag = (kind: Flag["kind"], text: string) =>
  ({ kind, text, doc: "docs/a.md" }) as unknown as Flag;

test("the flag after one, in the order Flags lists them: going on, the next with no answer after it, around the end; going back, the one before, answered or not", () => {
  // Listed by kind: u1, u2, b1, s1
  const flags = [
    flag("stale", "s1"),
    flag("unexplained", "u1"),
    flag("unexplained", "u2"),
    flag("unbacked", "b1"),
  ];
  const open =
    (...answered: string[]) =>
    (f: Flag) =>
      !answered.includes(f.text);
  const after = (from: string | undefined, o: (f: Flag) => boolean) =>
    flagAfter(flags, from, o)?.text;
  // Answered the one it was on: the next after it, not the first left
  expect(after("u2", open("u2"))).toBe("b1");
  expect(after("s1", open("u1"))).toBe("u2");
  expect(after(undefined, open())).toBe("u1");
  expect(after("u1", open("u1", "u2", "b1", "s1"))).toBeUndefined();
  const before = (from: string) => flagAfter(flags, from, () => true, true);
  expect([before("u1")?.text, before("b1")?.text]).toEqual(["s1", "u2"]);
});
