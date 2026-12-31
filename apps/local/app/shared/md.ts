import { isTree } from "@treefy/core";
import { Marked } from "marked";
import type { Token, Tokens, TokensList } from "marked";

import { chipped, codeChip, pieces } from "./chips";
import { escape, seen } from "./highlight";

/** Hrefs a section may link to: the web, mail, or a place on this page. Anything else (javascript:, data:) is dropped. */
const safeHref = (href: string) =>
  /^(https?:|mailto:|#)/i.test(href.trim()) ? href.trim() : undefined;

/** A code span that names a file, a line or a symbol in it, as tree docs write code references. */
const REF =
  /^([\w./~-]*\/[\w./~-]*\.[A-Za-z]\w*|[\w./~-]+\.[A-Za-z]\w*(?=[:#]))(?::(\d+)(?:-\d+)?|#([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*))?$/;

/** A link that opens outside the app, in the browser: its opening tag, and with its words. */
const opens = (href: string) =>
  `<a href="${escape(href)}" target="_blank" rel="noreferrer noopener">`;
const outside = (href: string, text: string) => `${opens(href)}${text}</a>`;

/** A web address, http or https, else none. */
const web = (href = "") =>
  /^https?:/i.test(href.trim()) ? href.trim() : undefined;

/** An image as its alt text, a link to it when it's on the web: none loads. */
const picture = (src: string | undefined, alt: string) => {
  const href = web(src);
  return href ? outside(href, escape(alt || "image")) : escape(alt || "image");
};

/** The tags a PR's description may use that the app draws, as GitHub does: written again, with no attribute but a link's and details' open. */
const TAGS = new Set([
  "pre",
  "code",
  "a",
  "details",
  "summary",
  "br",
  "b",
  "strong",
  "i",
  "em",
  "sub",
  "sup",
]);
const ATTR = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const NAMED: Record<string, string> = {
  amp: "&",
  quot: '"',
  "#39": "'",
  lt: "<",
  gt: ">",
};

/**
 * HTML a PR's description holds, as the app draws it: a tag of TAGS written again, an image as `picture`, a comment left out, as
 * GitHub hides it; any other tag shows as text, and the text keeps its entities, its `<`, `>` and bare `&` escaped.
 */
const subset = (html: string) =>
  html.replaceAll(
    /<!--[\s\S]*?(?:-->|$)|<(\/?)([a-z][a-z\d]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>|[^<]+|</gi,
    (m: string, close?: string, tag?: string, attrs?: string) => {
      if (m.startsWith("<!--")) {
        return "";
      }
      if (!tag) {
        return m.replaceAll(
          /&(?!#?\w+;)|[<>]/g,
          (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!
        );
      }
      const name = tag.toLowerCase();
      const at = Object.fromEntries(
        [...(attrs ?? "").matchAll(ATTR)].map(([, k, ...v]) => [
          k!.toLowerCase(),
          (v.find((x) => x !== undefined) ?? "").replaceAll(
            /&(amp|quot|#39|lt|gt);/g,
            (_, c: string) => NAMED[c]!
          ),
        ])
      );
      if (name === "img" && !close) {
        return picture(at.src, at.alt ?? "");
      }
      if (!TAGS.has(name)) {
        return escape(m);
      }
      if (close) {
        return `</${name}>`;
      }
      const href = name === "a" ? web(at.href) : undefined;
      return href
        ? opens(href)
        : `<${name}${name === "details" && "open" in at ? " open" : ""}>`;
    }
  );

/** The app's Markdown: a tree doc's, its raw HTML and images as text; or, with `pr`, a PR description's, GitHub's small set drawn (`subset`). */
function marked(pr: boolean) {
  const md = new Marked({ gfm: true });
  md.use({
    extensions: [
      // A chip's value is as written: no star, bracket or line in it is Markdown's
      {
        name: "chip",
        level: "inline",
        start: (src: string) => /[a-z]+#[^\s"]|[a-z]+#"/.exec(src)?.index,
        tokenizer(src: string) {
          const [first] = /^[a-z]+#/.test(src)
            ? pieces(src.split("\n", 1)[0]!)
            : [];
          return first?.chip ? { type: "chip", raw: first.text } : undefined;
        },
        renderer: (t: Tokens.Generic) => escape(t.raw),
      },
      {
        name: "wikilink",
        level: "inline",
        start: (src: string) => src.indexOf("[["),
        tokenizer(src: string) {
          const m =
            /^\[\[([^[\]|#\n]+)(?:#([^[\]|\n]+))?(?:\|([^[\]\n]+))?\]\]/.exec(
              src
            );
          return m
            ? {
                type: "wikilink",
                raw: m[0],
                doc: m[1]!.trim(),
                node: m[2]?.trim(),
                display: m[3]?.trim(),
              }
            : undefined;
        },
        renderer(t: Tokens.Generic) {
          const words = t.display ?? (t.node ? `${t.doc} › ${t.node}` : t.doc);
          return `<button type="button" class="s-wiki" data-doc="${escape(t.doc)}"${t.node ? ` data-node="${escape(t.node)}"` : ""}>${escape(words)}</button>`;
        },
      },
    ],
    renderer: {
      // Raw HTML in a doc shows as text, in a PR's description its small set: a repo's Markdown never runs script here
      html: (t: Tokens.HTML | Tokens.Tag) =>
        pr ? subset(t.text) : escape(t.text),
      image: (t: Tokens.Image) =>
        pr ? picture(t.href, t.text) : escape(t.text || ""),
      // marked passes text after an inline <kbd>, <code>, <pre> or <script> through as HTML: it's escaped as any other text, here as
      // it's written out, so whatever reads the Markdown (parse, or lexer and parser) escapes it; marked's own renderer does the rest
      text(t: Tokens.Text | Tokens.Escape) {
        if ("escaped" in t) {
          t.escaped = false;
        }
        return false;
      },
      link(
        this: { parser: { parseInline(tokens: Tokens.Generic[]): string } },
        t: Tokens.Link
      ) {
        const text = this.parser.parseInline(t.tokens);
        const href = safeHref(t.href);
        return href ? outside(href, text) : text;
      },
      // A code span's text comes as written, so it's escaped here
      codespan(t: Tokens.Codespan) {
        // No path is so long, and a long text of slashes takes the pattern seconds
        const m = t.text.length < 1000 && REF.exec(t.text);
        if (!m) {
          return `<code>${escape(t.text)}</code>`;
        }
        return codeChip(
          { path: m[1]!, line: Number(m[2]) || undefined, symbol: m[3] },
          t.text
        );
      },
    },
  });

  return md;
}
const md = marked(false);
const gh = marked(true);

/** What `draw` makes of a text; the text itself, as written, where it can't, as one nested thousands of levels deep. */
function orPlain<T>(draw: () => T, src: string, plain: (html: string) => T) {
  try {
    return draw();
  } catch {
    return plain(`<pre>${escape(src)}</pre>`);
  }
}

/** A section's Markdown as safe HTML. */
export const render = (src: string) =>
  orPlain(
    () => seen(chipped(md.parse(src, { async: false }) as string, true)),
    src,
    (html) => html
  );

/**
 * Tokens in parts, `kept` of them: prose as safe HTML, and each fenced tree apart, to draw as a tree, its fence kept: a `diff` tag is
 * what tells its + and − from a line's own text.
 */
function split(m: Marked, all: TokensList, kept: Token[] = all) {
  const out: ({ html: string } | { tree: string })[] = [];
  let run: Token[] = [];
  const flush = () => {
    if (run.length) {
      out.push({
        // A bare path in a PR's description is its author's words; in a doc it's a reference, as on a tree's line (FORMAT.md)
        html: seen(
          chipped(m.parser(Object.assign(run, { links: all.links })), m === md)
        ),
      });
    }
    run = [];
  };
  for (const t of kept) {
    // An indented block has no fence, and its raw text its indent
    const code =
      t.type === "code" &&
      (t.codeBlockStyle === "indented" ? t.text : t.raw).trimEnd();
    if (code && isTree(code)) {
      flush();
      out.push({ tree: code });
    } else {
      run.push(t);
    }
  }
  flush();
  return out;
}

/** A Markdown file in parts: its prose as safe HTML, and each fenced tree apart, to draw as a tree. */
export const parts = (src: string) =>
  orPlain(
    () => split(md, md.lexer(src)),
    src,
    (html) => [{ html }]
  );

/** The sections `treefy review --body` and `treefy files --body` write into a PR body: left out of its text here, as Review reads them itself. */
const TREEFY = new Set(["Flow", "Flags", "Changed files"]);

/** Whether a `## Flow` section is treefy's: under it, a heading for each tree doc, or the repos whose own PR has their flows (core's body.ts). An agent that draws its trees there itself names no doc. */
const drawn = (section: Token[]) =>
  section.some(
    (t) =>
      (t.type === "heading" && t.depth === 3 && /\.md: /.test(t.text)) ||
      (t.type === "list" && t.raw.includes(": its flows are in its own PR, "))
  );

/**
 * A PR's description in parts, as `parts`, its author's words alone: each of treefy's sections left out, from its heading to the next
 * of its level or above, and under Changed files the tree of links `treefy files` puts there; GitHub's small set of HTML drawn.
 */
export const prParts = (src: string) =>
  orPlain(
    () => ownWords(src),
    src,
    (html) => [{ html }]
  );
function ownWords(src: string) {
  const all = gh.lexer(src);
  let drop: false | "section" | "files" = false;
  return split(
    gh,
    all,
    all.filter((t, i) => {
      if (t.type === "heading" && t.depth <= 2) {
        const next = all.findIndex(
          (x, k) => k > i && x.type === "heading" && x.depth <= 2
        );
        drop =
          t.depth === 2 &&
          TREEFY.has(t.text) &&
          (t.text !== "Flow" ||
            drawn(all.slice(i + 1, next === -1 ? undefined : next))) &&
          (t.text === "Changed files" ? "files" : "section");
        return !drop;
      }
      if (drop === "files" && t.type !== "space") {
        drop = false;
        return !(t.type === "html" && /^<(pre|details)[\s>]/i.test(t.text));
      }
      return !drop;
    })
  );
}
