import { describe, expect, test } from "vitest";

import { routeParts, textOf } from "../src";
import { spans } from "../src/spans";

/** A line's methods and paths, in order, each led by m or r; its words elsewhere left out. */
const read = (line: string): string[] => {
  const walk = (list: ReturnType<typeof spans>): string[] =>
    list.flatMap((s) =>
      "spans" in s
        ? walk(s.spans)
        : s.kind === "method"
          ? [`m ${s.text}`]
          : s.kind === "route"
            ? [`r ${s.text}`]
            : []
    );
  const list = spans(line, true);
  expect(textOf(list), line).toBe(line);
  return walk(list);
};

describe("HTTP routes: a method and a path, each a piece of its own (ADR-163)", () => {
  test("a method before a path, one of several too, wherever the line has them", () => {
    for (const [line, found] of [
      ["PATCH /orders/status (MANAGE)", ["m PATCH", "r /orders/status"]],
      ["1. GET /orders/:id ... one order", ["m GET", "r /orders/:id"]],
      ["GET │ POST /sent", ["m GET", "m POST", "r /sent"]],
      ["GET or POST /sent → done", ["m GET", "m POST", "r /sent"]],
      [
        "GET, PUT and DELETE /a/{id}",
        ["m GET", "m PUT", "m DELETE", "r /a/{id}"],
      ],
      ["paid → POST /hooks/paid.", ["m POST", "r /hooks/paid"]],
      ["GET / answers", ["m GET", "r /"]],
      ["GET /files/report.pdf", ["m GET", "r /files/report.pdf"]],
      [
        "GET /orders?status=open&page={n}, by page",
        ["m GET", "r /orders?status=open&page={n}"],
      ],
      ["(GET /health)", ["m GET", "r /health"]],
      ["GET/POST /sent", ["m GET", "m POST", "r /sent"]],
      ["GET/POST/PUT /sent", ["m GET", "m POST", "m PUT", "r /sent"]],
      ["GET /käse/{größe}", ["m GET", "r /käse/{größe}"]],
      ["GET /[[...slug]] shows it", ["m GET", "r /[[...slug]]"]],
      ["GET /* answers all", ["m GET", "r /*"]],
      ["GET /2024/report", ["m GET", "r /2024/report"]],
    ] as const) {
      expect(read(line), line).toEqual(found);
    }
  });

  test("a path alone is one, its punctuation left out", () => {
    for (const [line, found] of [
      ["/orders, scoped to the shop", ["r /orders"]],
      ["the page at /shops/[slug]/edit; saved", ["r /shops/[slug]/edit"]],
      ["is it /orders?", ["r /orders"]],
      ["/api/* and /api/image's bytes", ["r /api/*", "r /api/image"]],
      ["/media/{sha}.{ext}", ["r /media/{sha}.{ext}"]],
      [
        "/türkçe/yol, then /ürünler/:ürün",
        ["r /türkçe/yol", "r /ürünler/:ürün"],
      ],
      ["/docs/[[...slug]]", ["r /docs/[[...slug]]"]],
    ] as const) {
      expect(read(line), line).toEqual(found);
    }
  });

  test("a method alone is a word, and a slash that starts no path none", () => {
    for (const line of [
      "DELETE the rows, then PUT them back",
      "and/or, 24/7, km/h",
      "a / b",
      "/ opens the search",
      "GET / POST",
      "https://example.com/orders",
      "`GET /orders` in code",
      '"POST /orders" in quotes',
      "written to /dev/null and /tmp/x, or /home/you",
      "// a comment",
      "/* a comment */",
      "/** docs */",
      "12 /24",
      "in /run/user, /srv/www and /boot",
      "src/orders/list",
    ]) {
      expect(read(line), line).toEqual([]);
    }
    expect(read("TARGET /orders")).toEqual(["r /orders"]);
    expect(spans("/src/job.ts")[0]!.kind).toBe("coderef");
  });

  test("a path's parameters are told from its words", () => {
    const of = (path: string) =>
      routeParts(path)
        .filter((p) => p.param)
        .map((p) => p.text);
    expect(of("/orders/:id/items/{item}")).toEqual([":id", "{item}"]);
    expect(of("/shops/[slug]/<page>/*")).toEqual(["[slug]", "<page>", "*"]);
    expect(of("/a/[[...slug]]/:ürün")).toEqual(["[[...slug]]", ":ürün"]);
    expect(of("/orders")).toEqual([]);
    expect(
      routeParts("/a/:id")
        .map((p) => p.text)
        .join("")
    ).toBe("/a/:id");
  });

  test("a long run of slashes takes no time", () => {
    const from = performance.now();
    spans(`GET ${"/ä".repeat(20_000)} ${"/:".repeat(20_000)} {`);
    spans("ä".repeat(40_000));
    spans("GET/".repeat(10_000));
    expect(performance.now() - from).toBeLessThan(500);
  });
});
