import { textOf } from "@treefy/core";
import { cost } from "@treefy/core/test/fixture";
import { describe, expect, test } from "vitest";

import { parts, prParts, render } from "./md";
import { model } from "./tree";

test("a code span's HTML shows as text, as written", () => {
  expect(render("`<img src=x onerror=alert(1)>` and `&amp;`")).toBe(
    "<p><code>&lt;img src=x onerror=alert(1)&gt;</code> and <code>&amp;amp;</code></p>\n"
  );
});

test("a code reference keeps its place, its words as text", () => {
  expect(render("`web/app/lib/md.ts#render` and `<a>/b.ts:3`")).toBe(
    '<p><span class="s-chip" role="button" tabindex="0" data-is="code" data-v="web/app/lib/md.ts#render" title="web/app/lib/md.ts#render" data-path="web/app/lib/md.ts" data-symbol="render"><span class="s-as">web/app/lib/md.ts#</span>render</span> and <code>&lt;a&gt;/b.ts:3</code></p>\n'
  );
});

test("text after an inline <kbd>, <code>, <pre> or <script> shows its HTML as text too, entities as ever", () => {
  const src = (tag: string) =>
    `Press <${tag}> then <img/src=x/onerror=alert(1)>\n\nLater <svg/onload=alert(1)> &amp; &copy;`;
  const html = (open: string) => [
    {
      html: `<p>Press ${open} then &lt;img/src=x/onerror=alert(1)&gt;</p>\n<p>Later &lt;svg/onload=alert(1)&gt; &amp; &copy;</p>\n`,
    },
  ];
  for (const tag of ["kbd", "code", "pre", "script"]) {
    expect([{ html: render(src(tag)) }]).toEqual(html(`&lt;${tag}&gt;`));
    expect(parts(src(tag))).toEqual(html(`&lt;${tag}&gt;`));
    // A PR's description draws <code> and <pre>, as GitHub does, their text as text
    expect(prParts(src(tag))).toEqual(
      html(/code|pre/.test(tag) ? `<${tag}>` : `&lt;${tag}&gt;`)
    );
  }
});

test("a tree fenced as tree draws as a tree, as one fenced as text does", () => {
  expect(parts("```tree\nshop\n├── cart\n└── pay\n```\n")).toEqual([
    { tree: "```tree\nshop\n├── cart\n└── pay\n```" },
  ]);
  expect(parts("    shop\n    ├── cart\n    └── pay\n")).toEqual([
    { tree: "shop\n├── cart\n└── pay" },
  ]);
});

test("a tree fenced as diff keeps what it adds and removes, in a PR's description too; git's own diff of a tree stays code (round 19)", () => {
  const src =
    "Now a reminder.\n\n```diff\n Brewing a cup\n-├── the bell\n+├── a minute before, a reminder\n └── the cup is ready\n```\n";
  for (const all of [parts(src), prParts(src)]) {
    const tree = all.flatMap((p) => ("tree" in p ? [p.tree] : []))[0]!;
    const { byId, order } = model(tree);
    expect(
      order.map((id) => [byId.get(id)!.diff, textOf(byId.get(id)!.spans)])
    ).toEqual([
      [undefined, "Brewing a cup"],
      ["-", "the bell"],
      ["+", "a minute before, a reminder"],
      [undefined, "the cup is ready"],
    ]);
  }
  expect(
    parts(
      "```diff\n@@ -1,2 +1,2 @@\n Brewing\n-├── the bell\n+├── a chime\n```\n"
    )
  ).toEqual([{ html: expect.stringContaining("language-diff") }]);
});

test("a Markdown file in parts: its prose as HTML, each fenced tree apart to draw as a tree, reference links kept", () => {
  const src =
    "# Title\n\nSee [the site][s].\n\n```text\nshop\n├── cart\n└── pay\n```\n\n```ts\nconst a = 1\n```\n\n<b>x</b>\n\n[s]: https://example.com\n";
  expect(parts(src)).toEqual([
    {
      html: '<h1>Title</h1>\n<p>See <a href="https://example.com" target="_blank" rel="noreferrer noopener">the site</a>.</p>\n',
    },
    { tree: "```text\nshop\n├── cart\n└── pay\n```" },
    {
      html: '<pre><code class="language-ts">const a = 1\n</code></pre>\n<p>&lt;b&gt;x&lt;/b&gt;</p>\n',
    },
  ]);
});

describe("a PR's description (round 13)", () => {
  const html = (src: string) =>
    prParts(src)
      .map((p) => ("html" in p ? p.html : `[tree]`))
      .join("");

  test("trees an agent drew under a Flow heading of its own are its words: kept, as they name no tree doc", () => {
    const own =
      "## Flow\n\n```tree Send it\nSend\n└── wait\n```\n\n## Flags\n\nNone.\n";
    expect(html(own)).toBe("<h2>Flow</h2>\n[tree]");
    expect(
      html("## Flow\n\n- app: its flows are in its own PR, https://x.dev/1\n")
    ).toBe("");
  });

  test("its author's words alone: treefy's Flow, Flags and Changed files left out, the tree of links under it too; Doubts and the lines after kept", () => {
    const body = [
      "Steeping rings a minute early now.",
      "",
      "## Flow",
      "",
      "### docs/brew.md: Brewing a cup (modified)",
      "",
      "```diff",
      " Brewing a cup",
      "+└── a minute before, a reminder",
      "```",
      "",
      "## Flags",
      "",
      "- src/log.ts: 1 hunk no node explains → a debug log",
      "",
      "## Doubts",
      "",
      "- `src/timer.ts:3`: the minute's length",
      "",
      "## Changed files",
      "",
      "<pre>",
      'src/\n└── <a href="https://example.com/pull/7/files#diff-1">timer.ts</a> ... +4 −1',
      "</pre>",
      "",
      "Made with a tea timer.",
      "",
    ].join("\r\n");
    const out = html(body);
    expect(out).toContain("<p>Steeping rings a minute early now.</p>");
    expect(out).toContain("<h2>Doubts</h2>");
    expect(out).toContain("<p>Made with a tea timer.</p>");
    for (const gone of [
      "Flow",
      "Flags",
      "Changed files",
      "Brewing a cup",
      "a debug log",
      "<pre>",
      "timer.ts</a>",
    ]) {
      expect(out).not.toContain(gone);
    }
  });

  test("GitHub's small set of HTML drawn: pre, code, a, details and summary, br, b, strong, i, em, sub and sup", () => {
    expect(
      html(
        '<details open>\n<summary>The <b>long</b> part</summary>\n\nH<sub>2</sub>O at 10<sup>2</sup> °C, <i>never</i> <em>boiled</em>,<br/><strong>see</strong> <a href="https://example.com/a?b=1&amp;c=2" title="x">the kettle</a> &amp; <code>heat()</code>\n\n</details>\n\n<pre>\n├── a &lt; b\n</pre>\n'
      )
    ).toBe(
      '<details open>\n<summary>The <b>long</b> part</summary><p>H<sub>2</sub>O at 10<sup>2</sup> °C, <i>never</i> <em>boiled</em>,<br><strong>see</strong> <a href="https://example.com/a?b=1&amp;c=2" target="_blank" rel="noreferrer noopener">the kettle</a> &amp; <code>heat()</code></p>\n</details><pre>\n├── a &lt; b\n</pre>\n'
    );
  });

  test("anything else as text, and never run: a script, any other tag, an on-handler, a javascript: link; comments hidden", () => {
    const out = html(
      '<script>alert(1)</script>\n\n<div onclick="alert(1)">a <b onmouseover="alert(1)">b</b> <a href="javascript:alert(1)">c</a> <a href=" JavaScript:alert(1)">d</a> <svg/onload=alert(1)></div>\n\n<!-- the template\'s note -->\n\nText <iframe src="https://example.com"></iframe> <!-- inline -->end'
    );
    expect(out).toBe(
      "&lt;script&gt;alert(1)&lt;/script&gt;&lt;div onclick=&quot;alert(1)&quot;&gt;a <b>b</b> <a>c</a> <a>d</a> &lt;svg/onload=alert(1)&gt;&lt;/div&gt;<p>Text &lt;iframe src=&quot;https://example.com&quot;&gt;&lt;/iframe&gt; end</p>\n"
    );
  });

  test("an image is its alt text, a link to it, and none loads", () => {
    expect(
      html(
        '![a full cup](https://example.com/cup.png) <img src="https://example.com/pot.png" alt="the pot"> <img src="data:x" alt="inline"> ![](javascript:alert(1))'
      )
    ).toBe(
      '<p><a href="https://example.com/cup.png" target="_blank" rel="noreferrer noopener">a full cup</a> <a href="https://example.com/pot.png" target="_blank" rel="noreferrer noopener">the pot</a> inline image</p>\n'
    );
  });

  test("a tree doc's section still shows its HTML as text", () => {
    expect(render("<details><summary>x</summary></details>")).toBe(
      "&lt;details&gt;&lt;summary&gt;x&lt;/summary&gt;&lt;/details&gt;"
    );
  });
});

test("a sign that turns the order of words is said, in a doc's words and a PR's, never inside a tag", () => {
  const src = "Not \u202Eever [x](https://a.example/\u202Eb)";
  for (const html of [
    render(src),
    ...prParts(src).map((p) => ("html" in p ? p.html : "")),
  ]) {
    expect(html).toBe(
      '<p>Not <span class="unseen" data-is="U+202E">\u202E</span>ever <a href="https://a.example/\u202Eb" target="_blank" rel="noreferrer noopener">x</a></p>\n'
    );
  }
});

test("a text nested thousands deep, or a long one of slashes, is shown as written, at once", async () => {
  const deep = `${"> ".repeat(20_000)}x`;
  for (const html of [
    render(deep),
    ...[...parts(deep), ...prParts(deep)].map((p) =>
      "html" in p ? p.html : ""
    ),
  ]) {
    expect(html).toMatch(/^<pre>&gt; &gt; .*x<\/pre>$/);
  }
  expect(
    await cost(() => render(`\`${"a/a.".repeat(25_000)}!\``))
  ).toBeLessThan(1000);
});
