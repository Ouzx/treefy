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

/** A stretch of words, or a chip or a reference to code in them. */
export interface Piece {
  text: string;
  chip?: true;
  ref?: CodeRef;
}
/** A text's chips and bare references to code, as the core reads them in a tree's line (packages/core/src/spans.ts), and the words between. */
export function pieces(text: string): Piece[] {
  const out: Piece[] = [];
  const walk = (list: readonly Span[]) => {
    for (const s of list) {
      if ("spans" in s) {
        walk(s.spans);
      } else if (s.kind === "chip") {
        out.push({ text: s.text, chip: true });
      } else if (s.kind === "coderef") {
        const { text, path, line, symbol } = s;
        out.push({ text, ref: { path, line, symbol } });
      } else {
        const last = out.at(-1);
        if (last && !last.chip && !last.ref) {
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
/** What a chip of a reference to code opens with. */
const codeTag = (ref: CodeRef, text: string) =>
  `<span class="s-chip" role="button" tabindex="0" data-is="code" data-v="${escape(text)}" title="${escape(text)}"${(
    ["path", "line", "symbol"] as const
  )
    .map((k) => (ref[k] ? ` data-${k}="${escape(`${ref[k]}`)}"` : ""))
    .join("")}>`;
/** A reference to code as a chip, as HTML (bits.tsx#CodeChip draws the same). */
export function codeChip(ref: CodeRef, text = written(ref)) {
  const c = codeOf(text);
  const as = (words: string) =>
    words && `<span class="s-as">${escape(words)}</span>`;
  return `${codeTag(ref, text)}${as(c.lead)}${escape(c.value)}${as(c.tail)}</span>`;
}

/** Whether HTML may hold a chip at all: a word, `#` and more, a mark's end too; and whether it may hold a reference to code, by a file's extension. */
const MAY = /[a-z]#(?:\u{FEFF}|[^\s<])/u;
const MAY_NAME = /[\w-]\.[A-Za-z]/;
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
 * quotes stays one, a method or a word of its path changed in it. A word made a chip is one come whole, as no word of it went; a chip
 * made a word again is that one gone, and the word.
 */
const apart = (html: string) =>
  html.replaceAll(SPLIT, (all: string, kind: string, value: string) => {
    const marks = value.match(MARKS) ?? [];
    if (!marks.length || !pieces(`${kind}x`)[0]?.chip) {
      return all;
    }
    // The mark its kind is in, opened before it, where one ends in the value
    const from = marks[0] === INS_ ? INS : marks[0] === DEL_ ? DEL : undefined;
    const was = `${from ?? ""}${value}`
      .replaceAll(COME, "")
      .replaceAll(MARKS, "");
    const now = `${from ?? ""}${value}`
      .replaceAll(GONE, "")
      .replaceAll(MARKS, "");
    if (from) {
      const [old, come] = [was, now].map((x) => x.replaceAll("&quot;", ""));
      const past = marks.at(-1) === from;
      return !old || !come
        ? all
        : from === INS
          ? `${old === come ? "" : `${INS_}${DEL}${old}${DEL_}${INS}`}${kind}${now}${past ? "" : INS_}`
          : `${kind}${was}${DEL_}${INS}${come}${INS_}${past ? DEL : ""}`;
    }
    const bare = (s: string) => s.replace(/[.,;:!?…'’]+$/, "");
    const route = (s: string) => isRoute(chipOf(kind + plain(s)).parts);
    if (
      bare(was) === bare(now) ||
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

/** HTML with the chips of its words drawn, and with `refs` its bare references to code, the marks of a change in them kept, no tag across another. */
export function chipped(html: string, refs = false): string {
  if (!MAY.test(html) && !(refs && MAY_NAME.test(html))) {
    return html;
  }
  let kept = 0;
  // How deep in a chip drawn already, a reference in backticks
  let within = 0;
  // The mark open where a text starts, opened before a tag it goes on past
  let outer = "";
  return html
    .split(/(<[^>]*>)/)
    .map((part, i) => {
      if (i % 2) {
        const tag = KEEP.exec(part);
        kept += tag ? (tag[1] ? -1 : 1) : 0;
        if (within || part.startsWith('<span class="s-chip"')) {
          within += part.startsWith("</") ? -1 : 1;
        }
        return part;
      }
      const asIs = kept > 0 || within > 0;
      const letters = (asIs ? part : apart(part)).match(LETTER) ?? [];
      const drawn = asIs ? part : words(letters, outer, refs);
      for (const l of letters) {
        outer =
          l === INS || l === DEL ? l : l === INS_ || l === DEL_ ? "" : outer;
      }
      return drawn;
    })
    .join("");
}

/** A text between two tags, `outer` the mark it is in from before it. */
function words(letters: readonly string[], outer: string, refs: boolean) {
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
  if (!all.some((p) => p.chip || (refs && p.ref))) {
    return letters.join("");
  }
  // A reference whose words changed in part is its words, as half a name opens nothing
  const cut = (at: number, end: number) =>
    from.some(
      (l) => l.at > at && l.at < end && /[\u{E000}-\u{E003}]$/u.test(l.letter)
    );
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
    const ref = refs && !cut(end, end + p.text.length) && p.ref;
    if (!p.chip && !ref) {
      go(p.text);
      continue;
    }
    const c = ref ? codeOf(p.text) : chipOf(p.text);
    close();
    out += ref
      ? codeTag(ref, p.text)
      : `<span class="s-chip${isRoute(c.parts) ? " s-http" : ""}" data-is="${c.is}" data-v="${escape(c.value)}" title="${escape(c.says)}">`;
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
