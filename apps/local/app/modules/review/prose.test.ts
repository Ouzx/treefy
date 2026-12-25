import { describe, expect, test } from "vitest";

import type { DocView } from "../../shared/derive";
import { model } from "../../shared/tree";
import { linesOf, nameOf, prose, refsOf } from "./prose";
import type { Line } from "./prose";

const lines = (...all: string[]): Line[] =>
  all.map((l) => ({ op: l[0] as Line["op"], text: l.slice(1) }));
const html = (...all: string[]) =>
  prose(lines(...all), (link) =>
    link === "docs/pay"
      ? { path: "shop/docs/pay.md", title: "Paying" }
      : undefined
  )
    .map((x) => x.html.trim())
    .join("");

describe("a section's changed words, marked where they are", () => {
  test("a list keeps its items, each with its own words marked", () => {
    expect(
      html(" - one", "-- two then three", "+- two and then four", " - five")
    ).toBe(
      "<ul>\n<li>one</li>\n<li>two <ins>and </ins>then <del>three</del><ins>four</ins></li>\n<li>five</li>\n</ul>"
    );
  });

  test("a paragraph too unlike what it was reads as the old one gone and the new one come", () => {
    expect(html("-It rains.", "+The shop opens at nine on weekdays.")).toBe(
      "<p><del>It rains.</del></p>\n<p><ins>The shop opens at nine on weekdays.</ins></p>"
    );
  });

  test("marks never cross what Markdown reads as one piece: code, links and bold keep their tags", () => {
    expect(html("-Run `a b` now", "+Run `a c` now")).toBe(
      "<p>Run <del><code>a b</code></del><ins><code>a c</code></ins> now</p>"
    );
    expect(html("-A plain word here", "+A **plain** word here")).toBe(
      "<p>A <strong>plain</strong> word here</p>"
    );
  });

  test("a doc's own HTML stays text", () => {
    expect(html(" <img src=x onerror=alert(1)>")).not.toContain("<img");
    expect(html("-a <b>x</b> y z", "+a <i>x</i> y z")).not.toMatch(/<[bi]>/);
  });

  test("a fenced block that changed reads line by line", () => {
    expect(html(" ```", " a", "-b", "+c", " ```")).toBe(
      '<pre class="sd"><span class="l ">a</span><span class="l del">b</span><span class="l add">c</span></pre>'
    );
  });
});

describe("a reference reads as a word, and says what it opens", () => {
  test("code by its symbol, or its file's name; a doc by its node's or its title", () => {
    const out = html(
      " See `src/pay.ts#pay`, `src/box.ts`, [[docs/pay#Late]] and [[docs/pay]]."
    );
    expect(out.replaceAll(/<[^>]+>/g, "")).toBe(
      "See pay, box.ts, Late and Paying."
    );
    expect(out).toContain('data-path="src/pay.ts" data-symbol="pay"');
    expect(out).toContain('data-doc="shop/docs/pay.md" data-node="Late"');
  });
});

describe("what the change leaves alone folds between what it touched", () => {
  const p = (n: number) =>
    Array.from({ length: n }, (_, i) => [` ${i}`, " "]).flat();
  const folds = (...all: string[]) =>
    prose(lines(...all), () => undefined).map((x) => x.more ?? 0);

  test("the first paragraph always there, three or more in a row folded", () => {
    expect(folds(...p(5), "+new", ...p(2))).toEqual([0, 4, 0, 0]);
  });

  test("with no word changed, the first few", () => {
    expect(folds(...p(8))).toEqual([0]);
    expect(folds(...p(12))).toEqual([0, 6]);
  });
});

describe("a node's name and words, with no code, doc or marker in them", () => {
  const says = (line: string) => {
    const m = model(`root\n└── ${line}`);
    const v = { m, doc: { path: "docs/a.md" }, sections: new Map(), loose: [] };
    const now = { v: v as unknown as DocView, id: "0.0" };
    const o = { key: "docs/a.md#0.0", kind: "" as const, pairs: [{ now }] };
    return {
      name: nameOf(now),
      text: linesOf(o)
        .map((l) => l.text)
        .filter(Boolean),
      refs: refsOf(o).map((r) => r.symbol ?? r.path),
    };
  };

  test("the code it points at is its place, not its words", () => {
    expect(
      says("① Paid (src/pay.ts#pay) → by card → src/a.ts, src/b.ts")
    ).toEqual({
      name: "Paid",
      text: ["by card"],
      refs: ["pay", "src/a.ts", "src/b.ts"],
    });
  });

  test("a note's too, after its arrow or by itself", () => {
    expect(
      says(
        "Paid → by card\n          its receipt kept → src/receipt.ts\n          src/log.ts\n          asked → told ← see [[docs/post]]"
      )
    ).toEqual({
      name: "Paid",
      text: ["by card", "its receipt kept", "asked → told (see [[docs/post]])"],
      refs: ["src/receipt.ts", "src/log.ts"],
    });
  });

  test("code inside a sentence stays a word of it", () => {
    expect(says("Paid → read by `src/pay.ts#pay` at night").text).toEqual([
      "read by `src/pay.ts#pay` at night",
    ]);
  });

  test("a cross-link and an either-or read as words", () => {
    expect(says("Sent → by post ← see [[docs/post]]").text).toEqual([
      "by post (see [[docs/post]])",
    ]);
    expect(says("Sent ← see [[docs/post]]").text).toEqual([
      "See [[docs/post]]",
    ]);
    expect(says("Sent → GET │ POST /sent").text).toEqual(["GET or POST /sent"]);
  });

  test("a title and a sentence are a name and its words; a lone link leaves the name to its doc", () => {
    expect(says("Paid: by card, or not at all")).toMatchObject({
      name: "Paid",
      text: ["by card, or not at all"],
    });
    expect(says("[[docs/post]]").name).toBe("");
    expect(says("src/pay.ts#pay → takes the money").name).toBe("pay");
  });
});
