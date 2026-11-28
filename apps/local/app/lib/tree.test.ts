import { parse } from "@treefy/core";
import type { Span } from "@treefy/core";
import { describe, expect, test } from "vitest";

import { parts } from "./tree";

const node = (line: string) =>
  parse(`root\n└── ${line}`).roots[0]!.children[0]!.spans;
const words = (list: Span[]): string =>
  list.map((s) => ("spans" in s ? words(s.spans) : s.text)).join("");
const refs = (line: string) => parts(node(line)).refs.map((r) => r.text);

describe("parts: a node read as its name, what it says about it, and the code it names", () => {
  test("the name before the first arrow, what follows it, its code apart", () => {
    const p = parts(
      node("1. treefy web [--port N] → the outermost repo here → cli/treefy.ts")
    );
    expect(words(p.name)).toBe("1. treefy web [--port N]");
    expect(words(p.desc)).toBe("the outermost repo here");
    expect(p.refs.map((r) => r.text)).toEqual(["cli/treefy.ts"]);
  });

  test("the name before leader dots", () => {
    const p = parts(
      node("/api/project ... where HEAD is, the catalog → web/data.ts#project")
    );
    expect(words(p.name)).toBe("/api/project");
    expect(words(p.desc)).toBe("where HEAD is, the catalog");
    expect(p.refs.map((r) => r.text)).toEqual(["web/data.ts#project"]);
  });

  test("code in parentheses leaves its words behind", () => {
    const p = parts(
      node("a request → refused: 127.0.0.1 only (web/data.ts#safe)")
    );
    expect(words(p.desc)).toBe("refused: 127.0.0.1 only");
    expect(p.refs.map((r) => r.text)).toEqual(["web/data.ts#safe"]);
  });

  test("a list of code is only code: no description is left of it", () => {
    const p = parts(
      node("the look → web/app/styles.css, web/app/ui/icons.tsx")
    );
    expect(words(p.name)).toBe("the look");
    expect(p.desc).toEqual([]);
    expect(p.refs.map((r) => r.text)).toEqual([
      "web/app/styles.css",
      "web/app/ui/icons.tsx",
    ]);
  });

  test("a name alone, its code in parentheses", () => {
    const p = parts(node("just a name (src/a.ts)"));
    expect(words(p.name)).toBe("just a name");
    expect(p.desc).toEqual([]);
    expect(refs("just a name (src/a.ts)")).toEqual(["src/a.ts"]);
  });

  test("code between two outcomes leaves no arrow hanging", () => {
    const p = parts(node("a job → src/job.ts → runs it again"));
    expect(words(p.desc)).toBe("runs it again");
    expect(p.refs.map((r) => r.text)).toEqual(["src/job.ts"]);
  });

  test("a node named by its code keeps that code as its name", () => {
    const p = parts(
      node("src/job.ts#retry → tries a failed job again (src/queue.ts)")
    );
    expect(words(p.name)).toBe("src/job.ts#retry");
    expect(words(p.desc)).toBe("tries a failed job again");
    expect(p.refs.map((r) => r.text)).toEqual(["src/queue.ts"]);
  });

  test("arrows between outcomes stay; a cross-link stays in the description", () => {
    const p = parts(node("a note → saved → listed ← see [[docs/notes]]"));
    expect(words(p.name)).toBe("a note");
    expect(words(p.desc)).toBe("saved → listed ← see [[docs/notes]]");
    expect(p.refs).toEqual([]);
  });
});
