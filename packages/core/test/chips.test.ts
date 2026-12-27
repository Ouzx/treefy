import { describe, expect, test } from "vitest";

import { chipOf, codeOf, label, parse, spans, textOf } from "../src";
import { cost } from "./fixture";

/** A line's chips, in order, as written; its text always comes back whole. */
const read = (line: string): string[] => {
  const walk = (list: ReturnType<typeof spans>): string[] =>
    list.flatMap((s) =>
      "spans" in s ? walk(s.spans) : s.kind === "chip" ? [s.text] : []
    );
  const list = spans(line, true);
  expect(textOf(list), line).toBe(line);
  return walk(list);
};

describe("chips: a word its writer says the kind of, `<kind>#<value>` (ADR-165)", () => {
  test("up to the next space, without the signs that end a sentence; in quotes, whatever is written", () => {
    for (const [line, found] of [
      ["paid → state#ON_DELIVERY.", ["state#ON_DELIVERY"]],
      ["1. state#NEW ... or http#404: not here", ["state#NEW", "http#404"]],
      ["event#order.shipped, once!", ["event#order.shipped"]],
      [
        "(table#orders.status, table#orders)",
        ["table#orders.status", "table#orders"],
      ],
      [
        "role#orders:write or role#orders:*",
        ["role#orders:write", "role#orders:*"],
      ],
      [
        "env#DATABASE_URL │ job#nightly-cleanup",
        ["env#DATABASE_URL", "job#nightly-cleanup"],
      ],
      ["is it state#İPTAL? or state#zurück…", ["state#İPTAL", "state#zurück"]],
      [
        "http#/orders/{id}, http#/shops/[slug].",
        ["http#/orders/{id}", "http#/shops/[slug]"],
      ],
      [
        'http#"GET /[[...slug]]" (tag#"two (2) words")',
        ['http#"GET /[[...slug]]"', 'tag#"two (2) words"'],
      ],
    ] as const) {
      expect(read(line), line).toEqual(found);
    }
  });

  test("nothing is found by itself: a route, an answer, a state in plain words are words", () => {
    for (const line of [
      "PATCH /orders/{id} answers 404 once ON_DELIVERY",
      "color#red, status#404 and State#NEW",
      "estate#NEW, my-state#NEW, a.state#NEW, docs/state#NEW",
      'state# NEW, state#, tag#""',
      "`state#NEW` in code, C#`x`",
      "[[job#nightly]]",
      "src/job.ts#state",
    ]) {
      expect(read(line), line).toEqual([]);
    }
  });

  test("a chip in a node's name is there as written, so a link and a command still name it", () => {
    const [root] = parse(
      'job\n└── http#"GET /sent" to state#SENT ... last'
    ).roots;
    expect(label(root!.children[0]!)).toBe('http#"GET /sent" to state#SENT');
  });

  test("its value without its kind and quotes, what it is in words, and the code's word for it", () => {
    expect(chipOf("state#NEW")).toEqual({
      is: "state",
      lead: "state#",
      value: "NEW",
      tail: "",
      parts: [{ text: "NEW" }],
      says: "State",
      word: "NEW",
    });
    expect(chipOf('tag#"two words"')).toMatchObject({
      lead: 'tag#"',
      value: "two words",
      tail: '"',
      says: "Tag",
    });
    const says = (text: string) => chipOf(text).says;
    expect(says("http#404")).toBe("404 Not Found");
    expect(says("http#/orders")).toBe("HTTP");
    expect(says("table#orders")).toBe("Table");
    expect(says("table#orders.status")).toBe("Column of orders");
    expect(chipOf('http#"PATCH /orders/{id}"').word).toBe("/orders/{id}");
  });

  test("an HTTP chip's methods, its path and the path's parameters, none of it lost; what is neither is whole", () => {
    const parts = (value: string) => {
      const all = chipOf(`http#"${value}"`).parts;
      expect(all.map((p) => p.text).join("")).toBe(value);
      return all.map((p) => `${p.is ?? "whole"} ${p.text}`);
    };
    expect(parts("PATCH /orders/{id}/state")).toEqual([
      "method PATCH",
      "gap  ",
      "path /orders/",
      "param {id}",
      "path /state",
    ]);
    expect(parts("GET|POST /sent")).toEqual([
      "method GET",
      "gap |",
      "method POST",
      "gap  ",
      "path /sent",
    ]);
    expect(parts("/türkçe/:yol/[[...rest]]/*")).toEqual([
      "path /türkçe/",
      "param :yol",
      "path /",
      "param [[...rest]]",
      "path /",
      "param *",
    ]);
    expect(parts("/v1/files:batch")).toEqual(["path /v1/files:batch"]);
    expect(parts("DELETE")).toEqual(["method DELETE"]);
    for (const value of [
      "404",
      "4xx",
      "GET orders",
      "GETS /a",
      "a /b",
      "GET/",
    ]) {
      expect(parts(value)).toEqual([`whole ${value}`]);
    }
  });

  test("a reference to code is one by its symbol's or its file's name, its path said, and the code's word a symbol's own", () => {
    for (const [text, lead, value, tail, word] of [
      ["src/job.ts#retry", "src/job.ts#", "retry", "", "retry"],
      ["src/job.ts#Job.send", "src/job.ts#", "Job.send", "", "send"],
      ["src/job.ts", "src/", "job.ts", "", ""],
      ["job.ts:12-14", "", "job.ts", ":12-14", ""],
      ["packages/core/", "packages/", "core", "/", ""],
    ]) {
      expect(codeOf(text!)).toEqual({
        is: "code",
        lead,
        value,
        tail,
        parts: [{ text: value }],
        says: text,
        word,
      });
    }
  });

  test("where nothing shows its path, a reference has its file's name with it, its folders alone out of sight", () => {
    for (const [text, lead, value] of [
      ["apps/web/src/upload.ts#send", "apps/web/src/", "upload.ts#send"],
      ["src/job.ts:120", "src/", "job.ts:120"],
      ["job.ts", "", "job.ts"],
      ["packages/core/", "packages/", "core/"],
      ["docs/job.md#a/b", "docs/", "job.md#a/b"],
    ]) {
      expect(codeOf(text!, true)).toMatchObject({
        lead,
        value,
        tail: "",
        parts: [{ text: value }],
        says: text,
      });
    }
  });

  test("a long run of them takes no time", async () => {
    const took = await cost(() => {
      spans("state#a.".repeat(20_000));
      spans(`state#${".".repeat(50_000)}`);
      chipOf(`http#"${"GET ".repeat(20_000)}x"`);
      chipOf(`http#"/${"{".repeat(50_000)}"`);
    });
    expect(took).toBeLessThan(500);
  });
});
