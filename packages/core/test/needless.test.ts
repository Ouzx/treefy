import { describe, expect, test } from "vitest";

import { excused, generated, openFlags, review, unanswered } from "../src";
import type { Review } from "../src";
import { needless } from "../src/review/needless";
import { branch, cost, io, repo, t } from "./fixture";
import { doc, flags, JOB, NODES } from "./review-helpers";

/** What a branch's changes need no node for, by kind: `file[hunks]` each. */
const kinds = (r: Review) =>
  Object.fromEntries(
    Object.entries(Object.groupBy(r.needless ?? [], (n) => n.why)).map(
      ([why, all]) => [why, all.map((n) => `${n.file}[${n.hunks.join(",")}]`)]
    )
  );
const wide = (...lines: string[]) =>
  t(
    ...lines,
    "",
    ...Array.from({ length: 12 }, (_, i) => `const x${i} = ${i};`),
    ""
  );

describe("code that needs no node, by rule, told apart from code with none", () => {
  test("tests, plain docs, styles, generated files, imports and version bumps are listed with their kind, never flagged", async () => {
    const dir = repo({
      "src/job.ts": JOB,
      "docs/job.md": doc(...NODES),
      ".gitattributes": "src/gen/** linguist-generated\n",
      "src/gen/api.ts": "export const a = 1\n",
      "app/page.css": "a{color:red}\n",
      "package.json":
        '{\n  "version": "1.0.0",\n  "dependencies": {\n    "zod": "^4.1.0"\n  }\n}\n',
      "pnpm-lock.yaml": "a: 1\n",
      "src/other.ts": wide(
        'import { a } from "./a";',
        "import {",
        "  b,",
        "  c,",
        '} from "./b";'
      ),
      "README.md": "r\n",
    });
    branch(dir, "wt/all", {
      "test/job.test.ts": "x\n",
      "README.md": "s\n",
      "src/gen/api.ts": "export const a = 2\n",
      "app/page.css": "a{color:blue}\n",
      "package.json":
        '{\n  "version": "1.1.0",\n  "dependencies": {\n    "zod": "^4.2.0"\n  }\n}\n',
      "pnpm-lock.yaml": "a: 2\n",
      "src/other.ts": wide(
        'import { a, z } from "./a";',
        "import {",
        "  b,",
        "  type D as E,",
        "  c,",
        '} from "./b";'
      ),
    });
    const r = await review(io, dir, { kind: "branch", name: "wt/all" });
    expect(kinds(r)).toEqual({
      tests: ["test/job.test.ts[0]"],
      docs: ["README.md[0]"],
      generated: ["pnpm-lock.yaml[0]", "src/gen/api.ts[0]"],
      styles: ["app/page.css[0]"],
      versions: ["package.json[0]"],
      imports: ["src/other.ts[0]"],
    });
    expect(flags(r)).toEqual([]);
  });

  test("a change can't call its own code generated: only what was marked before it, and still is", async () => {
    const dir = repo({
      "src/job.ts": JOB,
      "docs/job.md": doc(...NODES),
      ".gitattributes":
        "src/gen/** linguist-generated\nold/** linguist-generated\n",
      "src/auth.ts": "a\n",
      "src/gen/api.ts": "a\n",
      "old/x.ts": "a\n",
    });
    branch(dir, "wt/auth", {
      ".gitattributes": "src/** linguist-generated\n",
      "src/auth.ts": "b\n",
      "src/gen/api.ts": "b\n",
      "old/x.ts": "b\n",
    });
    const r = await review(io, dir, { kind: "branch", name: "wt/auth" });
    expect(kinds(r)).toEqual({ generated: ["src/gen/api.ts[0]"] });
    expect(flags(r)).toEqual(
      [".gitattributes", "old/x.ts", "src/auth.ts"].map(
        (f) => `${f}: 1 hunk no node explains`
      )
    );
  });

  test("a hunk that changes more than its imports is still missing a node, the file's import hunk not", async () => {
    const dir = repo({
      "src/job.ts": JOB,
      "docs/job.md": doc(...NODES),
      "src/other.ts": wide('import { a } from "./a";'),
    });
    branch(dir, "wt/more", {
      "src/other.ts": wide('import { a, b } from "./a";').replace(
        "x11 = 11",
        "x11 = b(11)"
      ),
    });
    const r = await review(io, dir, { kind: "branch", name: "wt/more" });
    expect(kinds(r)).toEqual({ imports: ["src/other.ts[0]"] });
    expect(r.flags).toEqual([
      {
        kind: "unexplained",
        file: "src/other.ts",
        hunks: [1],
        text: "src/other.ts: 1 hunk no node explains",
      },
    ]);
  });

  test("imports alone, in the ways languages write them: whole lines, and names in the braces an import or an export from elsewhere opens or closes", () => {
    /** Why a hunk of these lines needs no node, @ the line git's header names before it; undefined when it needs one. */
    const why = (...all: string[]) => {
      const [context, lines] = all[0]!.startsWith("@")
        ? [all[0]!.slice(1), all.slice(1)]
        : ["", all];
      return needless(
        {
          path: "src/a.ts",
          status: "modified",
          hunks: [
            {
              old: { start: 1, count: 1 },
              new: { start: 1, count: 1 },
              context,
              lines,
            },
          ],
        } as unknown as Parameters<typeof needless>[0],
        0,
        () => false
      );
    };
    for (const lines of [
      ['+import "./styles";'],
      ['+import a, { b, type C as D } from "./a";'],
      ['+import * as ns from "./a" // the names'],
      ['+import data from "./a.json" with { type: "json" };'],
      ['+import fs = require("node:fs");'],
      ['+const { a, b: c } = require("./a");'],
      ['+export * as all from "./a";', '+export type { A } from "./a";'],
      ["+import java.util.List;", "+import static a.B.*;"],
      ["+from a.b import c, d as e", "+from . import f", "+import os, sys"],
      ["+from a import (", "+    b,", " )"],
      ["+#include <vector>", '+#include "a.h"'],
      ["+use std::io::{self, Read};"],
      [" import {", "+  a,", " } from './a';"],
      [" import Page, {", "+  a,"],
      ["+  a,", ' } from "./a";'],
      [" export {", "+  a,", ' } from "./a";'],
      [" export type {", "+  A,"],
      ["@import {", "   a,", "+  b,", "   c,"],
      ["+from a import (  # noqa", "+    b,", "+    c as d,", "+)"],
      ["+from a import b  # noqa: F401"],
      ["+import (", '+\t"fmt"', "+", '+\tlog "x.io/log" // ours', "+)"],
      [" import (", ' \t"fmt"', '+\t_ "embed"', " )", " ", " func a() {"],
      ["@import (", ' \t"a"', '-\t"b"', '+\t"c"', ' \t"d"'],
      ['-import "fmt"', "+import (", '+\t"fmt"', '+\t"os"', "+)"],
      ["+use std::{", "+    io,", "+    sync::{Arc, Mutex as M},", "+};"],
      [
        "-use std::{",
        "+pub use core::{",
        "     fmt::{",
        "+        self,",
        "     },",
        " };",
      ],
      ["+pub(crate) use a::b;"],
      ["@import type {", "+  A,", ' } from "./a";', '+import b from "./b";'],
    ]) {
      expect([lines, why(...lines)]).toEqual([lines, "imports"]);
    }
    for (const lines of [
      [
        "-export const canCharge = (amount: number, max = 100): boolean => {",
        "+export const canCharge = (amount: number, max = 900): boolean => {",
      ],
      ["+export async function charge() {"],
      ["+export class Charge {"],
      [" export enum Kind {", "+  Refund,", " }"],
      [" export const actions = {", "-  charge,", " };"],
      [" export {", "+  charge,", " };"],
      ["@export const actions = {", "   a,", "+  charge,", "   c,"],
      ["@import {", "   a,", ' } from "./a";', " run(", "+  charge,"],
      ['+import("./x").then(charge);'],
      ['+const rows = require("./db").query("delete");'],
      ['+import "./x"; charge();'],
      ['+import { a } from "./x"; charge();'],
      [" import {", '-} from "./x";', '+} from "./x"; charge();'],
      ["+from x import y; charge()"],
      // A string alone on a line is no import but in a group of them
      ["@func a() string {", ' \treturn "a" +', '+\t\t"b"'],
      [" import (", ' \t"a"', " )", " var x = f(", '+\t"b"'],
      ["+import (", '+\t"a"', "+)", "+", "+func b() { charge() }"],
      ["@use std::{", " struct Charge {", "+    amount: u32,", " }"],
      ["@use std::{", " };", " enum Kind {", "+    Refund,", " }"],
      [" use std::{", "     io,", "+    amount: u32,"],
      [" from a import (", "+    b, charge()", " )"],
      ["+import.meta.hot.accept(charge);"],
    ]) {
      expect([lines, why(...lines)]).toEqual([lines, undefined]);
    }
  });

  test("a line of a long run of spaces is told at once, and is no import or version", async () => {
    const spaces = " ".repeat(200_000);
    const why = (path: string, ...lines: string[]) =>
      needless(
        {
          path,
          status: "modified",
          hunks: [
            { old: 1, oldLines: 1, new: 1, newLines: 1, context: "", lines },
          ],
        },
        0,
        () => false
      );
    const took = await cost(() => {
      expect(why("package.json", `+"zod"${spaces}!`)).toBeUndefined();
      expect(why("a.rs", `+use a${spaces}!`, "+use b;")).toBeUndefined();
      expect(why("a.rs", `+use a${"{".repeat(200_000)}!`)).toBeUndefined();
    });
    expect(took).toBeLessThan(200);
  });

  test("a new dependency is no version bump: it needs its node", async () => {
    const dir = repo({
      "src/job.ts": JOB,
      "docs/job.md": doc(...NODES),
      "package.json": '{\n  "dependencies": {\n    "zod": "^4.1.0"\n  }\n}\n',
    });
    branch(dir, "wt/dep", {
      "package.json":
        '{\n  "dependencies": {\n    "left-pad": "^1.0.0",\n    "zod": "^4.1.0"\n  }\n}\n',
    });
    const r = await review(io, dir, { kind: "branch", name: "wt/dep" });
    expect(kinds(r)).toEqual({});
    expect(flags(r)).toEqual(["package.json: 1 hunk no node explains"]);
  });
});

describe("code beside a must-read node", () => {
  test("a file a must-read node names says so in its flag, and no answer in a PR body closes it, only the reviewer's own", async () => {
    const dir = repo({
      "src/job.ts": JOB,
      "docs/job.md": t(
        "# Uploads",
        "",
        "```text",
        "Upload job",
        "├── 1. pick the batch → src/job.ts#pick ①",
        "└── 2. the rest → src/rest.ts",
        "",
        "Legend: ① must read",
        "```",
        ""
      ),
    });
    branch(dir, "wt/send", {
      "src/job.ts": JOB.replace("batch.length", "batch.length > 0"),
    });
    const r = await review(io, dir, { kind: "branch", name: "wt/send" });
    const text =
      "src/job.ts: 1 hunk no node explains, beside must-read code: it needs its node";
    expect(flags(r, "unexplained")).toEqual([text]);
    const body = `- ${text} → a small thing\n`;
    expect(unanswered(r, body).map((f) => f.text)).toContain(text);
    expect(excused(r, { "": body })).toEqual([]);
    expect(openFlags(r, { "": body }).map((f) => f.text)).toContain(text);
    expect(openFlags(r, {}, { [text]: "seen" })).not.toContainEqual(
      expect.objectContaining({ text })
    );
  });
});

describe("a flag is open until someone answers it", () => {
  const r = {
    flags: [
      {
        kind: "unexplained",
        file: "a.ts",
        hunks: [0],
        text: "a.ts: 1 hunk no node explains",
      },
      {
        kind: "unexplained",
        file: "lib/b.ts",
        hunks: [0],
        text: "lib/b.ts: 1 hunk no node explains",
      },
      {
        kind: "orphan",
        doc: "lib/d.md",
        heading: "X",
        text: 'lib/d.md: the section "X" names no node',
      },
    ],
    repos: [
      { path: "", base: "", head: "" },
      { path: "lib", base: "", head: "" },
    ],
  } as unknown as Review;

  test("by the reviewer's answers, or in the body of its own repo's PR, where its path starts at that repo", () => {
    expect(openFlags(r).map((f) => f.text)).toEqual(r.flags.map((f) => f.text));
    const said = {
      "": "- a.ts: 1 hunk no node explains → one log line\n",
      lib: "- b.ts: 1 hunk no node explains → moved here as it was\n",
    };
    expect(openFlags(r, said).map((f) => f.text)).toEqual([r.flags[2]!.text]);
    expect(openFlags(r, said, { [r.flags[2]!.text]: "left over" })).toEqual([]);
  });

  test("code an agent excused is what it answered for: the file and its reason", () => {
    expect(
      excused(r, {
        "": "- a.ts: 1 hunk no node explains → one log line\n- lib/b.ts: 1 hunk no node explains → as it was\n",
      })
    ).toEqual([
      { file: "a.ts", why: "one log line" },
      { file: "lib/b.ts", why: "as it was" },
    ]);
  });
});

describe("generated: a path made by a tool, which a review can hide", () => {
  test("a lockfile, at any depth", () => {
    const gen = generated([]);
    for (const p of [
      "bun.lock",
      "web/bun.lock",
      "package-lock.json",
      "a/yarn.lock",
      "pnpm-lock.yaml",
      "Cargo.lock",
      "go.sum",
      "poetry.lock",
      "Gemfile.lock",
    ]) {
      expect([p, gen(p)]).toEqual([p, true]);
    }
    for (const p of [
      "src/lock.ts",
      "bun.locked",
      "docs/package-lock.json.md",
    ]) {
      expect([p, gen(p)]).toEqual([p, false]);
    }
  });

  test("linguist-generated in .gitattributes, as git reads its patterns: a name at any depth, a path from its folder, ** for any folders", () => {
    const gen = generated([
      [
        "",
        [
          "# made by the build",
          "src/gen/** linguist-generated",
          "*.pb.go linguist-generated=true",
          "/dist/*.js linguist-generated",
          "**/fixtures/*.json linguist-generated",
        ].join("\n"),
      ],
    ]);
    for (const p of [
      "src/gen/a.ts",
      "src/gen/deep/b.ts",
      "api/v1/user.pb.go",
      "dist/app.js",
      "fixtures/a.json",
      "test/fixtures/b.json",
    ]) {
      expect([p, gen(p)]).toEqual([p, true]);
    }
    for (const p of [
      "src/a.ts",
      "gen/a.ts",
      "lib/dist/app.js",
      "dist/deep/app.js",
      "test/fixtures/deep/c.json",
    ]) {
      expect([p, gen(p)]).toEqual([p, false]);
    }
  });

  test("a pattern of many stars is read as fast as any, and one that can't be read matches nothing", async () => {
    const many = generated([
      [
        "",
        `${"*a".repeat(30)}*b linguist-generated\n**/x/**/y/*.ts linguist-generated`,
      ],
    ]);
    const long = ["a".repeat(200), `${"a".repeat(200)}b`];
    expect(long.map(many)).toEqual([false, true]);
    expect(await cost(() => long.map(many))).toBeLessThan(200);
    expect(
      ["x/y/a.ts", "q/x/x/y/y/a.ts", "x/y/z/a.ts", "x/a.ts"].map(many)
    ).toEqual([true, true, false, false]);
    const odd = generated([
      ["", "[z-a].ts linguist-generated\n[!a-c]?.go linguist-generated"],
    ]);
    expect(["z.ts", "dx.go", "ax.go", "d.go"].map(odd)).toEqual([
      false,
      true,
      false,
      false,
    ]);
  });

  test("a later line, or a .gitattributes deeper in, unsets it", () => {
    const gen = generated([
      [
        "",
        "gen/** linguist-generated\ngen/keep.ts -linguist-generated\nlib/** linguist-generated",
      ],
      ["lib", "hand/*.ts linguist-generated=false"],
    ]);
    expect(
      ["gen/a.ts", "gen/keep.ts", "lib/x.ts", "lib/hand/y.ts"].map(gen)
    ).toEqual([true, false, true, false]);
  });

  test("a submodule's .gitattributes reads its paths from its own folder", () => {
    const gen = generated([["lib", "/out/** linguist-generated"]]);
    expect(["lib/out/a.js", "out/a.js", "lib/src/out/a.js"].map(gen)).toEqual([
      true,
      false,
      false,
    ]);
  });
});
