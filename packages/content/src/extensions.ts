import { Node } from "@tiptap/core";
import type {
  Extensions,
  JSONContent,
  MarkdownRendererHelpers,
} from "@tiptap/core";
import { CodeBlock } from "@tiptap/extension-code-block";
import { Image } from "@tiptap/extension-image";
import {
  Table,
  TableCell,
  TableHeader,
  TableRow,
} from "@tiptap/extension-table";
import { StarterKit } from "@tiptap/starter-kit";

/** URL schemes a link may use. Anything else (e.g. `javascript:`) is dropped. */
export const ALLOWED_LINK_PROTOCOLS = ["http", "https", "mailto"] as const;

/**
 * Whether `href` is a relative URL or uses an allowed scheme. The editor (link creation and
 * paste) and the server-side validators apply this same rule.
 */
export const isSafeHref = (href: unknown): boolean => {
  if (typeof href !== "string") {
    return false;
  }
  if (href.startsWith("/") || href.startsWith("#")) {
    return true;
  }
  const protocol = URL.parse(href)?.protocol.slice(0, -1);
  return (
    protocol !== undefined &&
    (ALLOWED_LINK_PROTOCOLS as readonly string[]).includes(protocol)
  );
};

/**
 * Languages a code block can name, by the id stored on the block. The server highlights them
 * (`highlight.ts`); this list stays apart so the editor can offer it without the grammars.
 */
export const CODE_LANGUAGES = {
  bash: "Bash",
  css: "CSS",
  diff: "Diff",
  html: "HTML",
  javascript: "JavaScript",
  json: "JSON",
  jsx: "JSX",
  markdown: "Markdown",
  python: "Python",
  rust: "Rust",
  sql: "SQL",
  toml: "TOML",
  tsx: "TSX",
  typescript: "TypeScript",
  yaml: "YAML",
} as const;

/**
 * Video hosts a document may embed. A document stores only the host and the video's id; the
 * player URL is built here, so no other address can reach an iframe (the CSP's `frame-src` lists
 * the same two hosts).
 */
export const EMBED_PROVIDERS = {
  vimeo: {
    id: /^\d{1,12}$/u,
    name: "Vimeo",
    page: (id: string) => `https://vimeo.com/${id}`,
    player: (id: string) => `https://player.vimeo.com/video/${id}?dnt=1`,
  },
  youtube: {
    id: /^[\w-]{11}$/u,
    name: "YouTube",
    page: (id: string) => `https://www.youtube.com/watch?v=${id}`,
    player: (id: string) => `https://www.youtube-nocookie.com/embed/${id}`,
  },
} as const;

export type EmbedProvider = keyof typeof EMBED_PROVIDERS;

export interface EmbedSource {
  readonly provider: EmbedProvider;
  readonly videoId: string;
}

/** Whether an embed's attributes name an allowed host and a well-formed id for it. */
export const isSafeEmbed = (attrs: unknown): attrs is EmbedSource => {
  const { provider, videoId } = (attrs ?? {}) as Record<string, unknown>;
  return (
    typeof provider === "string" &&
    Object.hasOwn(EMBED_PROVIDERS, provider) &&
    typeof videoId === "string" &&
    EMBED_PROVIDERS[provider as EmbedProvider].id.test(videoId)
  );
};

const YOUTUBE_PATHS = new Set(["embed", "live", "shorts"]);

/** A YouTube or Vimeo page or player URL as an embed source; `undefined` for anything else. */
export const parseEmbedUrl = (href: string): EmbedSource | undefined => {
  const url = URL.parse(href.trim());
  const host = url?.hostname.replace(/^(?:www|m)\./u, "");
  const [first, second] = url?.pathname.split("/").filter(Boolean) ?? [];
  let source: Record<string, unknown> | undefined;
  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    source = {
      provider: "youtube",
      videoId:
        url?.searchParams.get("v") ??
        (first && YOUTUBE_PATHS.has(first) ? second : undefined),
    };
  } else if (host === "youtu.be") {
    source = { provider: "youtube", videoId: first };
  } else if (host === "vimeo.com") {
    source = { provider: "vimeo", videoId: first };
  } else if (host === "player.vimeo.com" && first === "video") {
    source = { provider: "vimeo", videoId: second };
  }
  return isSafeEmbed(source)
    ? { provider: source.provider, videoId: source.videoId }
    : undefined;
};

/**
 * Image node backed by the media library: besides `src`/`alt` it keeps the `mediaId` so renders
 * can resolve responsive variants and localized alt text, plus intrinsic dimensions to avoid CLS.
 */
export const MediaImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      height: { default: null },
      mediaId: {
        default: null,
        // `dataset` is absent from the Workers DOM typings this module is also compiled against.
        // oxlint-disable-next-line unicorn/prefer-dom-node-dataset
        parseHTML: (element) => element.getAttribute("data-media-id"),
        renderHTML: (attributes: { mediaId?: string | null }) =>
          attributes.mediaId ? { "data-media-id": attributes.mediaId } : {},
      },
      width: { default: null },
    };
  },
  // A Markdown image of a video page (`![title](https://youtu.be/…)`) is an embed, as it is written.
  parseMarkdown: (token, helpers) => {
    const embed = parseEmbedUrl(String(token.href ?? ""));
    return embed
      ? helpers.createNode("embed", { ...embed, title: token.text ?? "" })
      : helpers.createNode("image", {
          alt: token.text,
          src: token.href,
          ...(token.title ? { title: token.title } : {}),
        });
  },
}).configure({ allowBase64: false, inline: false });

const escapeBrackets = (text: string) => text.replaceAll(/[\\[\]]/gu, "\\$&");

/** A video from an allowed host, played in a sandboxed iframe. */
export const Embed = Node.create({
  addAttributes() {
    return {
      provider: {
        default: null,
        parseHTML: (element) => element.dataset.embed,
        rendered: false,
      },
      title: {
        default: "",
        parseHTML: (element) => element.querySelector("iframe")?.title ?? "",
        rendered: false,
      },
      videoId: {
        default: null,
        parseHTML: (element) => element.dataset.video,
        rendered: false,
      },
    };
  },
  atom: true,
  draggable: true,
  group: "block",
  name: "embed",
  parseHTML: () => [{ tag: "figure[data-embed]" }],
  renderHTML: ({ node }) => {
    const title = String(node.attrs.title ?? "");
    if (!isSafeEmbed(node.attrs)) {
      throw new Error("An embed must be a YouTube or Vimeo video.");
    }
    const { provider, videoId } = node.attrs;
    return [
      "figure",
      { class: "embed", "data-embed": provider, "data-video": videoId },
      [
        "iframe",
        {
          allow: "encrypted-media; fullscreen; picture-in-picture",
          loading: "lazy",
          referrerpolicy: "strict-origin-when-cross-origin",
          sandbox:
            "allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox",
          src: EMBED_PROVIDERS[provider].player(videoId),
          title,
        },
      ],
    ];
  },
  renderMarkdown: ({ attrs }: JSONContent) =>
    isSafeEmbed(attrs)
      ? `![${escapeBrackets(String((attrs as { title?: unknown }).title ?? ""))}](${EMBED_PROVIDERS[attrs.provider].page(attrs.videoId)})`
      : "",
});

/** Text as HTML text content. */
export const escapeHtml = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** Kinds of callout; a skin styles each. */
export const CALLOUT_KINDS = ["note", "warning"] as const;
export type CalloutKind = (typeof CALLOUT_KINDS)[number];

const calloutKind = (value: unknown): CalloutKind =>
  CALLOUT_KINDS.find((kind) => kind === value) ?? "note";

/** Children of a block node rendered to Markdown, one block apart. */
const renderBlocks = (node: JSONContent, helpers: MarkdownRendererHelpers) =>
  (node.content ?? [])
    .map(
      (child, index) =>
        helpers.renderChild?.(child, index) ?? helpers.renderChildren([child])
    )
    .join("\n\n");

/** A note or warning set apart from the text: GitHub's alert syntax in Markdown. */
export const Callout = Node.create({
  addAttributes() {
    return {
      kind: {
        default: "note",
        parseHTML: (element) => calloutKind(element.dataset.callout),
        rendered: false,
      },
    };
  },
  content: "block+",
  defining: true,
  group: "block",
  markdownTokenizer: {
    level: "block",
    name: "callout",
    start: "> [!",
    tokenize: (source, _tokens, lexer) => {
      const match =
        /^> ?\[!(?<kind>NOTE|WARNING)\][ \t]*\n(?<body>(?:>.*(?:\n|$))*)/u.exec(
          source
        );
      return match
        ? {
            kind: match.groups?.kind?.toLowerCase(),
            raw: match[0],
            tokens: lexer.blockTokens(
              (match.groups?.body ?? "").replaceAll(/^> ?/gmu, "")
            ),
            type: "callout",
          }
        : undefined;
    },
  },
  name: "callout",
  parseHTML: () => [{ tag: "div[data-callout]" }],
  parseMarkdown: (token, helpers) =>
    helpers.createNode(
      "callout",
      { kind: calloutKind(token.kind) },
      (helpers.parseBlockChildren ?? helpers.parseChildren)(token.tokens ?? [])
    ),
  renderHTML: ({ node }) => {
    const kind = calloutKind(node.attrs.kind);
    return [
      "div",
      { class: `callout callout-${kind}`, "data-callout": kind, role: "note" },
      0,
    ];
  },
  renderMarkdown: (node: JSONContent, helpers) =>
    [
      `> [!${calloutKind(node.attrs?.kind).toUpperCase()}]`,
      ...renderBlocks(node, helpers)
        .split("\n")
        .map((line) => (line.trim() === "" ? ">" : `> ${line}`)),
    ].join("\n"),
});

/** A collapsible section: a one-line summary, then its blocks. HTML's `<details>` in Markdown. */
export const Details = Node.create({
  content: "detailsSummary block+",
  defining: true,
  group: "block",
  markdownTokenizer: {
    level: "block",
    name: "details",
    start: "<details>",
    tokenize: (source, _tokens, lexer) => {
      const match =
        /^<details>\s*<summary>(?<summary>.*?)<\/summary>[ \t]*\n(?<body>[\s\S]*?)\n<\/details>[ \t]*(?:\n|$)/u.exec(
          source
        );
      return match
        ? {
            raw: match[0],
            summary: (match.groups?.summary ?? "")
              .replaceAll("&lt;", "<")
              .replaceAll("&gt;", ">")
              .replaceAll("&amp;", "&"),
            tokens: lexer.blockTokens(match.groups?.body ?? ""),
            type: "details",
          }
        : undefined;
    },
  },
  name: "details",
  // The editor shows it open, as plain blocks: a native `<details>` would fold while being typed in.
  parseHTML: () => [{ tag: "details" }, { tag: "div[data-details]" }],
  parseMarkdown: (token, helpers) =>
    helpers.createNode("details", undefined, [
      helpers.createNode(
        "detailsSummary",
        undefined,
        token.summary ? [helpers.createTextNode(String(token.summary))] : []
      ),
      ...(helpers.parseBlockChildren ?? helpers.parseChildren)(
        token.tokens ?? []
      ),
    ]),
  renderHTML: () => ["div", { class: "details", "data-details": "" }, 0],
  renderMarkdown: (node: JSONContent, helpers) => {
    const [summary, ...blocks] = node.content ?? [];
    const text = (summary?.content ?? []).map((child) => child.text).join("");
    return `<details>\n<summary>${escapeHtml(text)}</summary>\n\n${renderBlocks({ content: blocks }, helpers)}\n\n</details>`;
  },
});

/** The always-visible line of a collapsible section: plain text. */
export const DetailsSummary = Node.create({
  content: "text*",
  defining: true,
  isolating: true,
  marks: "",
  name: "detailsSummary",
  parseHTML: () => [{ tag: "summary" }, { tag: "div[data-details-summary]" }],
  renderHTML: () => [
    "div",
    { class: "details-summary", "data-details-summary": "" },
    0,
  ],
});

/**
 * A footnote: plain text kept where it is referenced. The renderer numbers them in reading order
 * and lists them at the end; Markdown writes it inline (`^[text]`, as Pandoc does).
 */
export const Footnote = Node.create({
  addAttributes() {
    return {
      text: {
        default: "",
        parseHTML: (element) => element.dataset.footnote ?? "",
        rendered: false,
      },
    };
  },
  atom: true,
  group: "inline",
  inline: true,
  markdownTokenizer: {
    level: "inline",
    name: "footnote",
    start: "^[",
    tokenize: (source) => {
      const match = /^\^\[(?<text>(?:\\.|[^\\\]])*)\]/u.exec(source);
      return match
        ? {
            raw: match[0],
            text: (match.groups?.text ?? "").replaceAll(
              /\\(?<escaped>.)/gu,
              "$<escaped>"
            ),
            type: "footnote",
          }
        : undefined;
    },
  },
  name: "footnote",
  parseHTML: () => [{ tag: "sup[data-footnote]" }],
  parseMarkdown: (token, helpers) =>
    helpers.createNode("footnote", { text: String(token.text ?? "") }),
  renderHTML: ({ node }) => [
    "sup",
    {
      class: "footnote-ref",
      "data-footnote": String(node.attrs.text),
      title: String(node.attrs.text),
    },
  ],
  renderMarkdown: (node: JSONContent) =>
    `^[${String(node.attrs?.text ?? "").replaceAll(/[\\\]]/gu, "\\$&")}]`,
});

/**
 * A code block fenced with one backtick more than the longest run in its text (CommonMark allows
 * any fence of three or more), so a fence inside the code survives the Markdown trip.
 */
const FencedCodeBlock = CodeBlock.extend({
  renderMarkdown: (node: JSONContent) => {
    const text = (node.content ?? []).map((child) => child.text ?? "").join("");
    const longest = Math.max(
      0,
      ...(text.match(/`+/gu) ?? []).map((run) => run.length)
    );
    const fence = "`".repeat(Math.max(3, longest + 1));
    return `${fence}${String(node.attrs?.language ?? "")}\n${text}\n${fence}`;
  },
});

/**
 * The single extension set shared by the admin editor and every server-side renderer.
 * Editing and rendering with different sets would silently drop content, so both import this.
 */
export const contentExtensions: Extensions = [
  StarterKit.configure({
    codeBlock: false,
    heading: { levels: [2, 3, 4] },
    link: {
      HTMLAttributes: { rel: "noopener noreferrer nofollow" },
      autolink: true,
      defaultProtocol: "https",
      // http/https/mailto are linkify built-ins; registering them again warns per editor.
      isAllowedUri: (url) => isSafeHref(url),
      openOnClick: false,
    },
  }),
  FencedCodeBlock,
  MediaImage,
  Table.configure({ resizable: false }),
  TableRow,
  TableHeader,
  TableCell,
  Callout,
  Details,
  DetailsSummary,
  Footnote,
  Embed,
];
