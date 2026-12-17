import type { RichTextDocument } from "@orkide/db/rich-text";
import { describe, expect, it } from "vitest";

import { CODE_LANGUAGES, parseEmbedUrl } from "./extensions.ts";
import { isHighlightable } from "./highlight.ts";
import {
  fromMarkdown,
  hasMergedCells,
  readingTime,
  renderDocument,
  toMarkdown,
} from "./render.ts";
import { slugify } from "./slug.ts";

describe(slugify, () => {
  it.each([
    ["Çalışma Ağacı", "calisma-agaci"],
    ["İstanbul'da Şeftali Üretimi", "istanbul-da-seftali-uretimi"],
    ["  Hello,   World!  ", "hello-world"],
    ["Straße & Ærø", "strasse-aero"],
    ["TypeScript 7.0 — what's new?", "typescript-7-0-what-s-new"],
  ])("slugifies %j as %j", (input, expected) => {
    expect(slugify(input)).toBe(expected);
  });

  it("caps the length without trailing dashes", () => {
    const slug = slugify(`${"word ".repeat(40)}end`);

    expect(slug.length).toBeLessThanOrEqual(96);
    expect(slug.endsWith("-")).toBeFalsy();
  });
});

describe(renderDocument, () => {
  const document = {
    content: [
      {
        attrs: { level: 2 },
        content: [{ text: "Intro", type: "text" }],
        type: "heading",
      },
      {
        content: [
          { text: "Read the ", type: "text" },
          {
            marks: [{ attrs: { href: "https://hono.dev" }, type: "link" }],
            text: "docs",
            type: "text",
          },
          { text: ".", type: "text" },
        ],
        type: "paragraph",
      },
      {
        attrs: { alt: "Diagram", mediaId: "m-1", src: "/media/a.png" },
        type: "image",
      },
    ],
    type: "doc" as const,
  };

  it("renders semantic HTML with safe links and media references", () => {
    const { html } = renderDocument(document);

    expect(html).toContain("<h2>Intro</h2>");
    expect(html).toContain('href="https://hono.dev"');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
    expect(html).toContain('data-media-id="m-1"');
  });

  it("renders Markdown for AI-readable alternates", () => {
    const { markdown } = renderDocument(document);

    expect(markdown).toContain("## Intro");
    expect(markdown).toContain("[docs](https://hono.dev)");
  });

  it("escapes text content", () => {
    const { html } = renderDocument({
      content: [
        {
          content: [{ text: "<script>alert(1)</script>", type: "text" }],
          type: "paragraph",
        },
      ],
      type: "doc",
    });

    expect(html).not.toContain("<script>");
  });
});

const codeBlock = (text: string, language?: string | null) =>
  renderDocument({
    content: [
      {
        attrs: { language },
        content: [{ text, type: "text" }],
        type: "codeBlock",
      },
    ],
    type: "doc",
  });

describe("code blocks", () => {
  it("highlights a known language with classes, never inline styles", () => {
    const { html, markdown } = codeBlock("const answer = 42;", "typescript");

    // Focusable, so a keyboard can scroll a wide block (axe `scrollable-region-focusable`).
    expect(html).toMatch(
      /^<pre tabindex="0"><code class="language-typescript">/u
    );
    expect(html).toContain('<span class="hljs-keyword">const</span>');
    expect(html).toContain('<span class="hljs-number">42</span>');
    expect(html).not.toContain("style=");
    expect(markdown).toBe("```typescript\nconst answer = 42;\n```");
  });

  it("fences with more backticks than any run inside, so nested fences survive the trip", () => {
    const text = "Markdown:\n```ts\nconst a = 1;\n```\n````\nfour\n````";
    const { markdown } = codeBlock(text, "markdown");

    expect(markdown).toBe(`\`\`\`\`\`markdown\n${text}\n\`\`\`\`\``);
    const [block] = fromMarkdown(markdown).content ?? [];
    expect(block?.attrs?.language).toBe("markdown");
    expect(block?.content?.[0]?.text).toBe(text);
    expect(toMarkdown(fromMarkdown(markdown))).toBe(markdown);
  });

  it("resolves aliases", () => {
    expect(codeBlock("echo hi", "shell").html).toContain("hljs-built_in");
    expect(codeBlock("<p>x</p>", "html").html).toContain("hljs-tag");
  });

  it.each([undefined, null, "cobol", '"><script>'])(
    "renders %j as a plain escaped block",
    (language) => {
      expect(codeBlock("a < b && c", language).html).toBe(
        '<pre tabindex="0"><code>a &lt; b &amp;&amp; c</code></pre>'
      );
    }
  );

  it("escapes code inside a highlighted block", () => {
    const { html } = codeBlock('"</code><script>alert(1)</script>"', "js");

    expect(html).not.toContain("<script>");
  });

  it("has a grammar for every language the editor offers", () => {
    expect(
      Object.keys(CODE_LANGUAGES).filter((id) => !isHighlightable(id))
    ).toStrictEqual([]);
  });
});

describe(readingTime, () => {
  it("never reports less than a minute and rounds up", () => {
    expect(readingTime("")).toBe(1);
    expect(readingTime("word ".repeat(221))).toBe(2);
  });
});

const paragraph = (text: string) => ({
  content: [{ text, type: "text" }],
  type: "paragraph",
});

describe("blocks", () => {
  const document = {
    content: [
      {
        content: [
          { text: "Claim", type: "text" },
          { attrs: { text: "A <source>" }, type: "footnote" },
          { attrs: { text: "Another] one" }, type: "footnote" },
        ],
        type: "paragraph",
      },
      {
        attrs: { kind: "warning" },
        content: [paragraph("Careful")],
        type: "callout",
      },
      {
        content: [
          { content: [{ text: "More", type: "text" }], type: "detailsSummary" },
          paragraph("Hidden"),
        ],
        type: "details",
      },
      {
        attrs: { provider: "youtube", title: "Talk", videoId: "dQw4w9WgXcQ" },
        type: "embed",
      },
      {
        content: [
          {
            content: [
              {
                attrs: { colwidth: [120] },
                content: [paragraph("Name")],
                type: "tableHeader",
              },
            ],
            type: "tableRow",
          },
          {
            content: [
              {
                attrs: { align: "center" },
                content: [paragraph("Orkide")],
                type: "tableCell",
              },
            ],
            type: "tableRow",
          },
        ],
        type: "table",
      },
    ],
    type: "doc" as const,
  };

  it("numbers footnotes in reading order and lists them at the end", () => {
    const { html } = renderDocument(document);

    expect(html).toContain(
      '<sup class="footnote-ref"><a href="#fn-1" id="fnref-1" role="doc-noteref">1</a></sup>'
    );
    expect(html).toContain('href="#fn-2"');
    expect(html).toMatch(
      /<section class="footnotes" role="doc-endnotes"><ol><li id="fn-1">A &lt;source&gt; <a href="#fnref-1" role="doc-backlink">↩<\/a><\/li>/u
    );
  });

  it("renders callouts and details as semantic blocks", () => {
    const { html } = renderDocument(document);

    expect(html).toContain(
      '<div class="callout callout-warning" data-callout="warning" role="note"><p>Careful</p></div>'
    );
    expect(html).toContain(
      '<details class="details"><summary>More</summary><p>Hidden</p></details>'
    );
  });

  it("renders embeds and tables without inline styles", () => {
    const { html } = renderDocument(document);

    // A video is a link to its page until pressed: no request reaches the player before that.
    expect(html).not.toContain("<iframe");
    expect(html).toContain(
      '<figure class="embed" data-embed="youtube" data-video="dQw4w9WgXcQ"><a class="embed-facade" data-player="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ" data-provider="YouTube" data-title="Talk" href="https://www.youtube.com/watch?v=dQw4w9WgXcQ"><span class="embed-play" aria-hidden="true"></span><span class="embed-title">Talk</span><span class="embed-provider">YouTube</span></a></figure>'
    );
    expect(html).toContain(
      '<div class="table-scroll" tabindex="0"><table><tbody><tr><th><p>Name</p></th></tr><tr><td><p>Orkide</p></td></tr></tbody></table></div>'
    );
    expect(html).not.toContain("style=");
  });

  it("writes each block as Markdown", () => {
    const { markdown } = renderDocument(document);

    expect(markdown).toContain("Claim^[A <source>]^[Another\\] one]");
    expect(markdown).toContain("> [!WARNING]\n> Careful");
    expect(markdown).toContain(
      "<details>\n<summary>More</summary>\n\nHidden\n\n</details>"
    );
    expect(markdown).toContain(
      "![Talk](https://www.youtube.com/watch?v=dQw4w9WgXcQ)"
    );
    expect(markdown).toMatch(/\| Name +\|\n\| :?-+:? \|\n\| Orkide \|/u);
  });

  it("reads its Markdown back to the same document", () => {
    const { markdown } = renderDocument(document);

    expect(toMarkdown(fromMarkdown(markdown))).toBe(markdown);
  });

  it("refuses an embed from another host", () => {
    expect(() =>
      renderDocument({
        content: [{ attrs: { provider: "evil", videoId: "x" }, type: "embed" }],
        type: "doc",
      })
    ).toThrow(/YouTube or Vimeo/u);
  });
});

describe(parseEmbedUrl, () => {
  it.each([
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1", "youtube"],
    ["https://youtu.be/dQw4w9WgXcQ", "youtube"],
    ["https://www.youtube.com/shorts/dQw4w9WgXcQ", "youtube"],
    ["https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ", "youtube"],
    ["https://vimeo.com/76979871", "vimeo"],
    ["https://player.vimeo.com/video/76979871", "vimeo"],
  ])("reads %s", (url, provider) => {
    expect(parseEmbedUrl(url)?.provider).toBe(provider);
  });

  it.each([
    "https://example.com/watch?v=dQw4w9WgXcQ",
    "https://www.youtube.com/watch?v=short",
    "https://vimeo.com/channels/staff",
    // oxlint-disable-next-line no-script-url -- the payload under test.
    "javascript:alert(1)",
    "not a url",
  ])("refuses %s", (url) => {
    expect(parseEmbedUrl(url)).toBeUndefined();
  });
});

const table = (attrs: Record<string, unknown>) =>
  ({
    content: [
      {
        content: [
          {
            content: [
              { attrs, content: [{ type: "paragraph" }], type: "tableHeader" },
            ],
            type: "tableRow",
          },
        ],
        type: "table",
      },
    ],
    type: "doc",
  }) as RichTextDocument;

describe(hasMergedCells, () => {
  it.each([
    [{ colspan: 2 }, true],
    [{ rowspan: 3 }, true],
    [{ colspan: 1, rowspan: 1 }, false],
    [{}, false],
  ])("reads %j as merged: %s", (attrs, merged) => {
    expect(hasMergedCells(table(attrs))).toBe(merged);
  });

  it("finds that Markdown would split a merged header", () => {
    const merged = table({ colspan: 2 });
    const { content } = fromMarkdown(toMarkdown(merged));

    expect(hasMergedCells({ content, type: "doc" })).toBeFalsy();
  });
});

describe(fromMarkdown, () => {
  it("reads a video image as an embed and plain Markdown as blocks", () => {
    const document = fromMarkdown(
      "## Title\n\n![Demo](https://vimeo.com/76979871)\n\n![Shot](/api/media/a.png)"
    );

    expect(document.content.map((node) => node.type)).toStrictEqual([
      "heading",
      "embed",
      "image",
    ]);
    expect(document.content[1]?.attrs).toStrictEqual({
      provider: "vimeo",
      title: "Demo",
      videoId: "76979871",
    });
  });

  it("gives an empty source one empty paragraph", () => {
    expect(fromMarkdown("")).toStrictEqual({
      content: [{ type: "paragraph" }],
      type: "doc",
    });
  });
});
