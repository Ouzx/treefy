import { isTree } from "@treefy/core";
import { Marked } from "marked";
import type { Token, Tokens } from "marked";

import { escape } from "./highlight";

/** Hrefs a section may link to: the web, mail, or a place on this page. Anything else (javascript:, data:) is dropped. */
const safeHref = (href: string) =>
  /^(https?:|mailto:|#)/i.test(href.trim()) ? href.trim() : undefined;

/** A code span that names a file, a line or a symbol in it, as tree docs write code references. */
const REF =
  /^([\w./~-]*\/[\w./~-]*\.[A-Za-z]\w*|[\w./~-]+\.[A-Za-z]\w*(?=[:#]))(?::(\d+)(?:-\d+)?|#([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*))?$/;

const md = new Marked({ gfm: true });
md.use({
  extensions: [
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
    // Raw HTML in a doc shows as text: a repo's Markdown never runs script here
    html: (t: Tokens.HTML | Tokens.Tag) => escape(t.text),
    image: (t: Tokens.Image) => escape(t.text || ""),
    link(
      this: { parser: { parseInline(tokens: Tokens.Generic[]): string } },
      t: Tokens.Link
    ) {
      const text = this.parser.parseInline(t.tokens);
      const href = safeHref(t.href);
      return href
        ? `<a href="${escape(href)}" target="_blank" rel="noreferrer noopener">${text}</a>`
        : text;
    },
    // A code span's text comes as written, so it's escaped here
    codespan(t: Tokens.Codespan) {
      const m = REF.exec(t.text);
      if (!m) {
        return `<code>${escape(t.text)}</code>`;
      }
      const attrs = `data-path="${escape(m[1]!)}"${m[2] ? ` data-line="${m[2]}"` : ""}${m[3] ? ` data-symbol="${escape(m[3])}"` : ""}`;
      return `<code class="s-coderef" ${attrs}>${escape(t.text)}</code>`;
    },
  },
  // marked passes text after an inline <kbd>, <code>, <pre> or <script> through as HTML: it's escaped as any other text
  walkTokens: (t) => {
    if (t.type === "text") {
      t.escaped = false;
    }
  },
});

/** A section's Markdown as safe HTML. */
export const render = (src: string) =>
  md.parse(src, { async: false }) as string;

/** A Markdown file in parts: its prose as safe HTML, and each fenced tree apart, to draw as a tree. */
export function parts(src: string): ({ html: string } | { tree: string })[] {
  const all = md.lexer(src);
  const out: ({ html: string } | { tree: string })[] = [];
  let run: Token[] = [];
  const flush = () => {
    if (run.length) {
      out.push({ html: md.parser(Object.assign(run, { links: all.links })) });
    }
    run = [];
  };
  for (const t of all) {
    if (t.type === "code" && isTree(t.text)) {
      flush();
      out.push({ tree: t.text });
    } else {
      run.push(t);
    }
  }
  flush();
  return out;
}
