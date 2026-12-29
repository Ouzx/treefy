import { bare, spans } from "@treefy/core";
import { cost } from "@treefy/core/test/fixture";
import { describe, expect, test } from "vitest";

import type { DocView } from "../../shared/derive";
import { render } from "../../shared/md";
import { model } from "../../shared/tree";
import { linesOf, nameOf, prose, refsOf, renamed } from "./prose";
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

  test("a star or a tilde that stands for itself is a word as any, marked where it came; one of Markdown's is still none", () => {
    expect(html("-Pour 3 cups in 4 pots.", "+Pour 3 * 4 cups in 4 pots.")).toBe(
      "<p>Pour 3 <ins>* 4 </ins>cups in 4 pots.</p>"
    );
    expect(html("+A price * of tea and *more* ~ or less")).toBe(
      "<p><ins>A price * of tea and </ins><em><ins>more</ins></em><ins> ~ or less</ins></p>"
    );
    expect(html(" Pour 3 * 4 cups.")).toBe("<p>Pour 3 * 4 cups.</p>");
  });

  test("a paragraph too unlike what it was reads as the old one gone and the new one come", () => {
    expect(html("-It rains.", "+The shop opens at nine on weekdays.")).toBe(
      "<p><del>It rains.</del></p>\n<p><ins>The shop opens at nine on weekdays.</ins></p>"
    );
  });

  test("a new paragraph is one, however many lines its writer broke it in", () => {
    expect(html("+One press,", "+and a day.", "+", "+A new number.")).toBe(
      "<p><ins>One press,</ins>\n<ins>and a day.</ins></p>\n<p><ins>A new number.</ins></p>"
    );
    // After a line that took another's place, too
    expect(
      html("-By hand.", "+Asked for again", "+", "+One press,", "+and a day.")
    ).toBe(
      "<p><del>By hand.</del></p>\n<p><ins>Asked for again</ins></p>\n<p><ins>One press,</ins>\n<ins>and a day.</ins></p>"
    );
    expect(
      html(" It's asked", "+for the day,", "+no more.", " ", " Then.")
    ).toBe(
      "<p>It&#39;s asked\n<ins>for the day,</ins>\n<ins>no more.</ins></p><p>Then.</p>"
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

describe("a word that only became a chip or code, or stopped being so, isn't changed", () => {
  /** What's marked, by its words, a chip's kind out of sight. */
  const lit = (was: string, now: string) =>
    [...renamed(was, now).matchAll(/<(ins|del)>(.*?)<\/\1>/g)]
      .map(([, tag, words]) => `${tag === "ins" ? "+" : "-"}${words}`)
      .filter((w) => !/([#" ]|&quot;)$/.test(w));

  test.each([
    ["From DELIVERED", "From state#DELIVERED", []],
    ["From state#DELIVERED", "From DELIVERED", []],
    ["PATCH /orders/{id} now", 'http#"PATCH /orders/{id}" now', []],
    ["orders.state, kept", "table#orders.state, kept", []],
    ["state#A or `b c`", "`A` or b c", []],
    // Beside other words that changed
    ["From PAID, once", "From state#PAID, twice", ["-once", "+twice"]],
    [
      "PATCH /orders/{id} now",
      'http#"PATCH /orders/{id}" later',
      ["-now", "+later"],
    ],
    // Another word, one more of it, or a part of one
    ["From PAID", "From state#LOST", ["-PAID", "+LOST"]],
    ["From PAID", "From PAID state#PAID", ["+PAID"]],
    ["on hold", "on state#on-hold", ["-hold", "+on-hold"]],
    ["UNPAID", "state#PAID", ["-UNPAID", "+PAID"]],
    // A chip of another kind says another thing
    ["From state#PAID", "From role#PAID", ["-PAID", "+PAID"]],
    ["to state#on-hold", "to state#on-way", ["-on-hold", "+on-way"]],
  ])("%s, %s", (was, now, marked) => {
    expect(lit(was, now)).toEqual(marked);
  });

  test("it's drawn as it is now, and a line of nothing else is as the change left it", () => {
    const chip = render("state#ON_HOLD").trim().slice(3, -4);
    expect(renamed("ON_HOLD", "state#ON_HOLD")).toBe(chip);
    expect(renamed("state#ON_HOLD", "ON_HOLD")).toBe("ON_HOLD");
  });
});

describe("where a chip changed, every word that came and went is marked, however many there are", () => {
  /** What's marked, in order, a chip as it's written. */
  const lit = (h: string) =>
    [
      ...h
        .replaceAll(/<(?!\/?(?:ins|del)\b)[^>]*>/g, "")
        .replaceAll(/<\/(ins|del)><\1>/g, "")
        .matchAll(/<(ins|del)>(.*?)<\/\1>/g),
    ].map(([, tag, words]) => `${tag === "ins" ? "+" : "-"}${words}`);

  test.each([
    [
      "only role#ADMIN may pay",
      "only the owner may pay",
      ["-role#ADMIN", "+the owner"],
    ],
    [
      "refused with http#409 for now",
      "refused with no reason at all for now",
      ["-http#409", "+no reason at all"],
    ],
    [
      "only the owner may pay it",
      "only role#ADMIN may pay it",
      ["-the owner", "+role#ADMIN"],
    ],
    [
      "it goes to role#ADMIN, then on",
      "it goes to role#OWNER or a friend, then on",
      ["-role#ADMIN", "+role#OWNER or a friend"],
    ],
    [
      "sends job#a b c each night",
      "sends job#d each night",
      ["-job#a b c", "+job#d"],
    ],
    [
      "then state#PAID at noon",
      'then state#"paid late" at noon',
      ["-state#PAID", "+state#&quot;paid late&quot;"],
    ],
    ["http#409", "http#410", ["-http#409", "+http#410"]],
    [
      'by http#"POST /a/{id}" alone',
      'by http#"PUT /a/{id}" alone',
      ["-POST", "+PUT"],
    ],
  ])("%s, %s", (was, now, marks) => {
    expect(lit(renamed(was, now))).toEqual(marks);
    const line = html(`-${was}`, `+${now}`);
    expect(lit(line)).toEqual(marks);
    expect(line.match(/<p>/g)).toHaveLength(1);
  });

  test("whatever an edit did, a line without what came is the old one, and without what went the new one", () => {
    let seed = 1;
    const upTo = (n: number) => (seed = (seed * 48_271) % 2_147_483_647) % n;
    const all =
      'from the order paid late van 409 of it GET state role on-hold state#PAID state#on-hold role#ADMIN http#409 http#"GET /a/{id}" http#"PUT /a/{id}" tag#"two words" `late` `two words`'.match(
        /(?:"[^"]*"|`[^`]*`|\S)+/g
      )!;
    const some = (n: number) =>
      Array.from({ length: n }, () => all[upTo(all.length)]!);
    const says = (h: string, without: string) =>
      bare(
        spans(
          h
            .replaceAll(new RegExp(`<${without}>.*?</${without}>`, "gs"), "")
            .replaceAll(/<[^>]*>/g, "")
            .replaceAll("&quot;", '"')
        )
      ).replaceAll(/[\s`]/g, "");
    for (let i = 0; i < 3000; i++) {
      const was = some(1 + upTo(9));
      const now = [...was];
      for (let k = upTo(3); k >= 0; k--) {
        now.splice(upTo(now.length + 1), upTo(3), ...some(1 + upTo(2)));
      }
      const [a, b] = [was.join(" "), now.join(" ")];
      for (const h of [renamed(a, b), html(`-${a}`, `+${b}`)]) {
        expect([says(h, "ins"), says(h, "del")], `${a} → ${b}`).toEqual([
          bare(spans(a)).replaceAll(/\s/g, ""),
          bare(spans(b)).replaceAll(/\s/g, ""),
        ]);
      }
    }
  });
});

describe("what the change did to a table, a link or a block is drawn as one", () => {
  const cells = (h: string) =>
    [...h.matchAll(/<tr>(.*?)<\/tr>/gs)].map((r) =>
      [...r[1]!.matchAll(/<t[hd]>(.*?)<\/t[hd]>/g)].map((c) => c[1]!.trim())
    );
  const [ins, del] = ["ins", "del"].map(
    (t) => (s: string) => `<${t}> ${s} </${t}>`
  ) as [(s: string) => string, (s: string) => string];

  test("a row that changed is two rows of its table, and the rows after it stay in it", () => {
    const out = html(
      " | a | b |",
      " |---|---|",
      "-| 1 | 2 |",
      "+| 1 | 5 |",
      " | 3 | 4 |"
    );
    expect(cells(out)).toEqual([
      ["a", "b"],
      [del("1"), del("2")],
      [ins("1"), ins("5")],
      ["3", "4"],
    ]);
    expect(out).not.toMatch(/<p>/);
  });

  test("a table that came is one, after the words that came with it", () => {
    const out = html("+New:", "+", "+| a | b |", "+|---|---|", "+| 1 | 2 |");
    expect(out).toContain("<p><ins>New:</ins></p>");
    expect(cells(out)).toEqual([
      [ins("a"), ins("b")],
      [ins("1"), ins("2")],
    ]);
  });

  test("a table with a column more is the old one, then the new", () => {
    expect(
      cells(
        html(
          "-| a |",
          "-|---|",
          "-| 1 |",
          "+| a | b |",
          "+|---|---|",
          "+| 1 | 2 |"
        )
      )
    ).toEqual([
      [del("a")],
      [del("1")],
      [ins("a"), ins("b")],
      [ins("1"), ins("2")],
    ]);
  });

  test("a bar written as itself in a cell loses no cell after it", () => {
    expect(
      cells(html(" | flag | what |", " |---|---|", "+| `a\\|b` | either |"))
    ).toEqual([
      ["flag", "what"],
      ["<ins> <code>a|b</code> </ins>", ins("either")],
    ]);
  });

  test("a web address goes where it says, and one changed in part goes nowhere", () => {
    expect(html("+See https://a.example/new")).toBe(
      '<p><ins>See <a href="https://a.example/new" target="_blank" rel="noreferrer noopener">https://a.example/new</a></ins></p>'
    );
    expect(
      html("-See https://a.example/old now", "+See https://a.example/new now")
    ).toBe("<p>See https://a.example/<del>old</del><ins>new</ins> now</p>");
  });

  test("where a link goes is words when it changed, as Markdown draws it nowhere", () => {
    expect(
      html("-[r]: https://a.example/old", "+[r]: https://a.example/new")
    ).toMatch(/<del>\[r\]: .*old.*<\/del>.*<ins>\[r\]: .*new.*<\/ins>/s);
  });

  test("a block whose language changed is one block still, and what follows it isn't in it", () => {
    expect(html("-```ts", "+```js", " a", " ```", " after")).toBe(
      '<pre class="sd"><span class="l ">a</span></pre><p>after</p>'
    );
  });

  test("a doc can't draw its own words as gone", () => {
    expect(html(" \u{E002}still here\u{E003}")).toBe("<p>still here</p>");
  });

  test("a line no person writes is drawn at once, as text", async () => {
    const long = "*_".repeat(50_000);
    const took = await cost(() => {
      expect(html(`+${long}`)).toBe(`<p><ins>${long}</ins></p>`);
      expect(html(`+${"[".repeat(100_000)}`)).toContain("<ins>[[");
      expect(html(`-${"a[".repeat(4000)}`, `+${"a[".repeat(4000)}b`)).toContain(
        "b"
      );
    });
    expect(took).toBeLessThan(2000);
  });
});

describe("a reference reads by its name, and says what it opens", () => {
  test("code by its symbol, or its file's name; a doc by its node's or its title", () => {
    const out = html(
      " See `src/pay.ts#pay`, `src/box.ts`, [[docs/pay#Late]] and [[docs/pay]]."
    );
    // Its path is there for a copy alone
    expect(
      out
        .replaceAll(/<span class="s-as">[^<]*<\/span>/g, "")
        .replaceAll(/<[^>]+>/g, "")
    ).toBe("See pay, box.ts, Late and Paying.");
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

  test("brackets taken out leave no space before the sign that followed them", () => {
    const text = (line: string) => says(`Paid → ${line}`).text[0];
    expect(text("asked for again (src/a.ts), once")).toBe(
      "asked for again, once"
    );
    for (const sign of [".", ";", ":", "!", "?", "…", "%"]) {
      expect(text(`asked (src/a.ts)${sign}`)).toBe(`asked${sign}`);
    }
    expect(text("asked (src/a.ts) (src/b.ts), once")).toBe("asked, once");
    // A word, a dash or a bracket after one keeps its space
    expect(text("asked (src/a.ts) once")).toBe("asked once");
    expect(text("asked (src/a.ts) – once (at night)")).toBe(
      "asked – once (at night)"
    );
    expect(says("Asked again (src/a.ts), once").name).toBe("Asked again, once");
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
