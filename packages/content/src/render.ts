import type { RichTextDocument, RichTextNode } from "@orkide/db/rich-text";
import { getSchema } from "@tiptap/core";
import { MarkdownManager } from "@tiptap/markdown";
import { Node } from "@tiptap/pm/model";
import type { Schema } from "@tiptap/pm/model";
import {
  renderToHTMLString,
  serializeAttrsToHTMLString,
  serializeChildrenToHTMLString,
} from "@tiptap/static-renderer/pm/html-string";

import {
  contentExtensions,
  EMBED_PROVIDERS,
  escapeHtml,
  isSafeEmbed,
} from "./extensions.ts";
import { renderCodeBlock } from "./highlight.ts";

/** Average adult silent reading speed for technical prose. */
const WORDS_PER_MINUTE = 220;

export interface RenderedDocument {
  readonly html: string;
  readonly markdown: string;
  readonly readingTimeMinutes: number;
}

const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;

/** Rounded-up reading time, never below one minute. */
export const readingTime = (text: string): number =>
  Math.max(1, Math.ceil((text.match(WORD)?.length ?? 0) / WORDS_PER_MINUTE));

/** Reads and writes Markdown with each extension's own rules, so a document survives the trip. */
const markdown = new MarkdownManager({ extensions: contentExtensions });

/** A document as Markdown: the `.md` alternates, `llms-full.txt` and content export. */
export const toMarkdown = (document: RichTextDocument): string =>
  markdown.serialize(document).trim();

/**
 * Whether a table in the document merges cells. GFM tables cannot, so its Markdown splits them:
 * fine for reading, but such a document must not be exported to be imported back.
 */
export const hasMergedCells = (node: RichTextNode): boolean =>
  Number(node.attrs?.colspan ?? 1) > 1 ||
  Number(node.attrs?.rowspan ?? 1) > 1 ||
  (node.content ?? []).some(hasMergedCells);

/** Markdown (content import) as a document; validate it like any other input before saving. */
export const fromMarkdown = (source: string): RichTextDocument => {
  const { content = [] } = markdown.parse(source);
  return {
    content: content.length > 0 ? content : [{ type: "paragraph" }],
    type: "doc",
  } as RichTextDocument;
};

/** A table cell without the editor's widths and alignment (inline styles the CSP refuses). */
const cell =
  (tag: "td" | "th") =>
  ({ node, children }: { node: Node; children?: string | string[] }) =>
    `<${tag}${serializeAttrsToHTMLString({
      colspan:
        Number(node.attrs.colspan) > 1 ? Number(node.attrs.colspan) : null,
      rowspan:
        Number(node.attrs.rowspan) > 1 ? Number(node.attrs.rowspan) : null,
    })}>${serializeChildrenToHTMLString(children)}</${tag}>`;

/**
 * A video on a page: a link to it on its site, which the page's script turns into the player when
 * pressed. Nothing loads from YouTube or Vimeo before that (docs/flows/visitor-privacy.md).
 */
const videoFacade = ({ node }: { node: Node }) => {
  const title = String(node.attrs.title ?? "");
  if (!isSafeEmbed(node.attrs)) {
    throw new Error("An embed must be a YouTube or Vimeo video.");
  }
  const { provider, videoId } = node.attrs;
  const { name, page, player } = EMBED_PROVIDERS[provider];
  return `<figure${serializeAttrsToHTMLString({ class: "embed", "data-embed": provider, "data-video": videoId })}><a${serializeAttrsToHTMLString({ class: "embed-facade", "data-player": player(videoId), "data-provider": name, "data-title": title, href: page(videoId) })}><span class="embed-play" aria-hidden="true"></span><span class="embed-title">${escapeHtml(title)}</span><span class="embed-provider">${name}</span></a></figure>`;
};

/**
 * The ProseMirror schema of the extension set, built on the first render and kept: the static
 * renderer would otherwise build it again for every document (see docs/operations.md, CPU).
 */
let schema: Schema | undefined;

/**
 * Derives every stored representation of a document from its Tiptap JSON source of truth.
 * Pure and DOM-free: runs in Workers, Node and browsers alike.
 */
export const renderDocument = (
  document: RichTextDocument
): RenderedDocument => {
  // Footnotes are numbered in reading order and listed after the body.
  const notes: string[] = [];
  schema ??= getSchema(contentExtensions);
  const body = renderToHTMLString({
    content: Node.fromJSON(schema, document),
    extensions: contentExtensions,
    options: {
      nodeMapping: {
        codeBlock: ({ node }) =>
          renderCodeBlock(node.textContent, node.attrs.language),
        details: ({ children }) =>
          `<details class="details">${serializeChildrenToHTMLString(children)}</details>`,
        detailsSummary: ({ children }) =>
          `<summary>${serializeChildrenToHTMLString(children)}</summary>`,
        embed: videoFacade,
        footnote: ({ node }) => {
          notes.push(String(node.attrs.text));
          const n = notes.length;
          return `<sup class="footnote-ref"><a href="#fn-${n}" id="fnref-${n}" role="doc-noteref">${n}</a></sup>`;
        },
        // Scrolls sideways on its own, so a wide table never widens the page.
        table: ({ children }) =>
          `<div class="table-scroll" tabindex="0"><table><tbody>${serializeChildrenToHTMLString(children)}</tbody></table></div>`,
        tableCell: cell("td"),
        tableHeader: cell("th"),
      },
    },
  });
  const html =
    notes.length === 0
      ? body
      : `${body}<section class="footnotes" role="doc-endnotes"><ol>${notes
          .map(
            (text, index) =>
              `<li id="fn-${index + 1}">${escapeHtml(text)} <a href="#fnref-${index + 1}" role="doc-backlink">↩</a></li>`
          )
          .join("")}</ol></section>`;
  const text = toMarkdown(document);
  return { html, markdown: text, readingTimeMinutes: readingTime(text) };
};
