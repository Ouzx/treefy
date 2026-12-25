import { chipOf, codeOf, spans, textOf } from "@treefy/core";
import type { ChipPart, Span } from "@treefy/core";

import { escape } from "./highlight";

/**
 * Where a change starts and ends in a line, as characters taken out of the doc's own words, until the Markdown around them is drawn. An
 * end has a space of no width before it, where a web address stops: it would take the mark for its own.
 */
export const INS = "\u{E000}";
export const INS_ = "\u{FEFF}\u{E001}";
export const DEL = "\u{E002}";
export const DEL_ = "\u{FEFF}\u{E003}";

/** A stretch of words, or a chip in them. */
export interface Piece {
  text: string;
  chip?: true;
}
/** A text's chips, as the core reads them in a tree's line (packages/core/src/spans.ts), and the words between. */
export function pieces(text: string): Piece[] {
  const out: Piece[] = [];
  const walk = (list: readonly Span[]) => {
    for (const s of list) {
      if ("spans" in s) {
        walk(s.spans);
      } else if (s.kind === "chip") {
        out.push({ text: s.text, chip: true });
      } else {
        const last = out.at(-1);
        if (last && !last.chip) {
          last.text += textOf([s]);
        } else {
          out.push({ text: textOf([s]) });
        }
      }
    }
  };
  walk(spans(text));
  return out;
}

/** Whether a chip is an HTTP method or path, which its own signs draw, with no frame and no sign of its kind. */
export const isRoute = (parts: readonly ChipPart[]) =>
  parts.some((p) => p.is !== undefined);
/** How a stretch of a chip's value is drawn (packages/look/marks.css); nothing, as its words. What parts two methods is there for a copy alone. */
export const classOf = ({ is, text }: ChipPart) =>
  is === "method"
    ? "s-method"
    : is === "param"
      ? "s-param"
      : is === "gap" && text.trim()
        ? "s-as"
        : undefined;

/** A reference to code. */
export interface CodeRef {
  path: string;
  line?: number;
  symbol?: string;
}
/** A reference as a doc writes it. */
export const written = ({ path, line, symbol }: CodeRef) =>
  `${path}${symbol ? `#${symbol}` : line ? `:${line}` : ""}`;
/** A reference to code as a chip, as HTML (bits.tsx#CodeChip draws the same). */
export function codeChip(ref: CodeRef, text = written(ref)) {
  const c = codeOf(text);
  const as = (words: string) =>
    words && `<span class="s-as">${escape(words)}</span>`;
  const at = (["path", "line", "symbol"] as const)
    .map((k) => (ref[k] ? ` data-${k}="${escape(`${ref[k]}`)}"` : ""))
    .join("");
  return `<span class="s-chip" role="button" tabindex="0" data-is="code" data-v="${escape(text)}" title="${escape(text)}"${at}>${as(c.lead)}${escape(c.value)}${as(c.tail)}</span>`;
}

/** Whether HTML may hold a chip at all: a word, `#` and more. */
const MAY = /[a-z]#[^\s<]/;
/** The elements whose words are drawn as they are: code, and what's pressed. */
const KEEP = /^<(\/?)(?:code|pre|kbd|a|button)\b/i;
const CHARS: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
};
const ENTITY = /&(?:amp|lt|gt|quot|#39);/g;
const plain = (html: string) => html.replaceAll(ENTITY, (x) => CHARS[x]!);
/** One letter of HTML's text, an entity or a mark whole. */
const LETTER = /&(?:amp|lt|gt|quot|#39);|\u{FEFF}[\u{E001}\u{E003}]|[^]/gu;

/** The marks of a change, and what one side of it alone has, to its end or the text's. */
const MARKS = /\u{FEFF}?[\u{E000}-\u{E003}]/gu;
const COME = new RegExp(`${INS}[^]*?(?:${INS_}|$)`, "gu");
const GONE = new RegExp(`${DEL}[^]*?(?:${DEL_}|$)`, "gu");
/** A chip's kind, and its value with marks of a change in it, as the core reads one without. */
const SPLIT = new RegExp(
  String.raw`([a-z]+#)(&quot;(?:(?!&quot;)[^<])*&quot;|(?:${MARKS.source}|(?!&quot;)[^\s<()])*(?:${MARKS.source}|(?!&quot;)[^\s<().,;:!?…'’]))`,
  "gu"
);
/**
 * Text whose chips changed in part, each as two whole ones, the one before and the one now: half a value says nothing. An HTTP route in
 * quotes stays one, a method or a word of its path changed in it.
 */
const apart = (html: string) =>
  html.replaceAll(SPLIT, (all: string, kind: string, value: string) => {
    const marks = value.match(MARKS) ?? [];
    if (marks[0] !== INS && marks[0] !== DEL) {
      return all;
    }
    const was = value.replaceAll(COME, "").replaceAll(MARKS, "");
    const now = value.replaceAll(GONE, "").replaceAll(MARKS, "");
    const bare = (s: string) => s.replace(/[.,;:!?…'’]+$/, "");
    const route = (s: string) => isRoute(chipOf(kind + plain(s)).parts);
    if (
      bare(was) === bare(now) ||
      !pieces(`${kind}x`)[0]?.chip ||
      (value.startsWith("&quot;") && route(was) && route(now))
    ) {
      return all;
    }
    // One whose mark goes on past it comes last, still open
    const on = marks.at(-1);
    const old = was && `${DEL}${kind}${was}${on === DEL ? "" : DEL_}`;
    const come = now && `${INS}${kind}${now}${on === INS ? "" : INS_}`;
    return on === DEL ? come + old : old + come;
  });

/** HTML with the chips of its words drawn, the marks of a change in them kept, no tag across another. */
export function chipped(html: string): string {
  if (!MAY.test(html)) {
    return html;
  }
  let kept = 0;
  // The mark open where a text starts, opened before a tag it goes on past
  let outer = "";
  return html
    .split(/(<[^>]*>)/)
    .map((part, i) => {
      if (i % 2) {
        const tag = KEEP.exec(part);
        kept += tag ? (tag[1] ? -1 : 1) : 0;
        return part;
      }
      const letters = (kept > 0 ? part : apart(part)).match(LETTER) ?? [];
      const drawn = kept > 0 ? part : words(letters, outer);
      for (const l of letters) {
        outer =
          l === INS || l === DEL ? l : l === INS_ || l === DEL_ ? "" : outer;
      }
      return drawn;
    })
    .join("");
}

/** A text between two tags, `outer` the mark it is in from before it. */
function words(letters: readonly string[], outer: string) {
  // The words without their marks; between what went and what came in its place, a space, so neither runs into the other
  let text = "";
  const from: { letter: string; at: number }[] = [];
  letters.forEach((letter, i) => {
    const mark = /[\u{E000}-\u{E003}]$/u.test(letter);
    if (letter === INS && letters[i - 1] === DEL_) {
      from.push({ letter: "", at: text.length });
      text += " ";
    }
    from.push({ letter, at: text.length });
    text += mark ? "" : (CHARS[letter] ?? letter);
  });
  const all = pieces(text);
  if (!all.some((p) => p.chip)) {
    return letters.join("");
  }
  let out = "";
  // The mark the words are in, and the one written: apart at each edge of a piece, so that both nest
  let [want, open] = ["", ""];
  let within = outer;
  const close = () => {
    out += open === INS ? INS_ : open === DEL ? DEL_ : "";
    open = "";
  };
  let next = 0;
  const upTo = (end: number) => {
    for (; next < from.length && from[next]!.at < end; next++) {
      const { letter } = from[next]!;
      if (letter === INS || letter === DEL) {
        want = letter;
      } else if (letter === INS_ || letter === DEL_) {
        if (within) {
          out += letter;
          within = "";
        }
        want = "";
      } else if (letter) {
        if (open !== want) {
          close();
          out += want;
          open = want;
        }
        out += letter;
      }
    }
  };
  let end = 0;
  const go = (words: string, cls?: string, more = "") => {
    if (cls && words) {
      close();
      out += `<span class="${cls}"${more}>`;
    }
    upTo((end += words.length));
    if (cls && words) {
      close();
      out += "</span>";
    }
  };
  for (const p of all) {
    if (!p.chip) {
      go(p.text);
      continue;
    }
    const c = chipOf(p.text);
    close();
    out += `<span class="s-chip${isRoute(c.parts) ? " s-http" : ""}" data-is="${c.is}" data-v="${escape(c.value)}" title="${escape(c.says)}">`;
    go(c.lead, "s-as");
    for (const x of c.parts) {
      go(x.text, classOf(x), x.is === "method" ? ` data-is="${x.text}"` : "");
    }
    go(c.tail, "s-as");
    close();
    out += "</span>";
  }
  upTo(Infinity);
  if (open !== want) {
    close();
    out += want;
  }
  return out;
}
