import { expect, test } from "vitest";

import { parts, render } from "./md";

test("a code span's HTML shows as text, as written", () => {
  expect(render("`<img src=x onerror=alert(1)>` and `&amp;`")).toBe(
    "<p><code>&lt;img src=x onerror=alert(1)&gt;</code> and <code>&amp;amp;</code></p>\n"
  );
});

test("a code reference keeps its place, its words as text", () => {
  expect(render("`web/app/lib/md.ts#render` and `<a>/b.ts:3`")).toBe(
    '<p><code class="s-coderef" data-path="web/app/lib/md.ts" data-symbol="render">web/app/lib/md.ts#render</code> and <code>&lt;a&gt;/b.ts:3</code></p>\n'
  );
});

test("text after an inline <kbd>, <code>, <pre> or <script> shows its HTML as text too, entities as ever", () => {
  for (const tag of ["kbd", "code", "pre", "script"]) {
    const html = render(
      `Press <${tag}> then <img/src=x/onerror=alert(1)>\n\nLater <svg/onload=alert(1)> &amp; &copy;`
    );
    expect(html).toBe(
      `<p>Press &lt;${tag}&gt; then &lt;img/src=x/onerror=alert(1)&gt;</p>\n<p>Later &lt;svg/onload=alert(1)&gt; &amp; &copy;</p>\n`
    );
  }
});

test("a tree fenced as tree draws as a tree, as one fenced as text does", () => {
  expect(parts("```tree\nshop\n├── cart\n└── pay\n```\n")).toEqual([
    { tree: "shop\n├── cart\n└── pay" },
  ]);
});

test("a Markdown file in parts: its prose as HTML, each fenced tree apart to draw as a tree, reference links kept", () => {
  const src =
    "# Title\n\nSee [the site][s].\n\n```text\nshop\n├── cart\n└── pay\n```\n\n```ts\nconst a = 1\n```\n\n<b>x</b>\n\n[s]: https://example.com\n";
  expect(parts(src)).toEqual([
    {
      html: '<h1>Title</h1>\n<p>See <a href="https://example.com" target="_blank" rel="noreferrer noopener">the site</a>.</p>\n',
    },
    { tree: "shop\n├── cart\n└── pay" },
    {
      html: '<pre><code class="language-ts">const a = 1\n</code></pre>\n<p>&lt;b&gt;x&lt;/b&gt;</p>\n',
    },
  ]);
});
