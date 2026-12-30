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

/** A stretch of words, or a chip, a reference to code, or a PR, a branch, a repo or a commit named in them. */
export interface Piece {
  text: string;
  chip?: true;
  ref?: CodeRef;
  git?: true;
}

/** Whether a plain `#543` is a PR whose repo is certain: the PRs read say so (prs.ts), as nothing in the words does. */
export const certain = { is: (_number: number) => false };
/**
 * A PR, a branch, a repo or a commit as its writer names it (`pr#42@wt/upload`, `branch#`, `repo#`, `commit#`), or a plain `#543` that's
 * certain, as a chip: its kind, what is shown, and what's round that, out of sight but in a copy (ADR-171).
 */
export function gitOf(text: string) {
  const plain = /^#(\d+)$/.exec(text);
  if (plain) {
    return certain.is(Number(plain[1]))
      ? { is: "pr", lead: "", value: text, tail: "" }
      : undefined;
  }
  const [, is, hash, value = "", tail = ""] =
    /^(pr)(#)(\d+)(@.+)?$/.exec(text) ??
    /^(commit)(#)([\da-f]{7})(.*)$/.exec(text) ??
    /^(branch|repo)(#)(.+)$/.exec(text) ??
    [];
  return is === undefined
    ? undefined
    : is === "pr"
      ? { is, lead: is, value: `${hash}${value}`, tail }
      : { is, lead: `${is}${hash}`, value, tail };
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
      } else if (s.kind === "ref" && gitOf(s.text)) {
        out.push({ text: s.text, git: true });
      } else if (s.kind === "coderef") {
        const { text, path, line, symbol } = s;
        out.push({ text, ref: { path, line, symbol } });
      } else {
        const last = out.at(-1);
        if (last && !last.chip && !last.ref && !last.git) {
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
/** What a chip of a PR, a branch, a repo or a commit opens with: pressed, it opens a card in place (modules/peek/InGit.tsx). */
const gitTag = (is: string, text: string) =>
  `<span class="s-chip" role="button" tabindex="0" data-is="${is}" data-v="${escape(text)}" title="${escape(text)}" data-git="${escape(text)}">`;
/** A reference to code as a chip, as HTML (bits.tsx#CodeChip draws the same). */
export function codeChip(ref: CodeRef, text = written(ref)) {
  const c = codeOf(text);
  const as = (words: string) =>
    words && `<span class="s-as">${escape(words)}</span>`;
  return `${codeTag(ref, text)}${as(c.lead)}${escape(c.value)}${as(c.tail)}</span>`;
}

/** Whether HTML may hold a chip at all: a word, `#` and more; and whether it may hold a reference to code, by a file's extension. */
const MAY = /[a-z]#[^\s<]/;
const MAY_NAME = /[\w-]\.[A-Za-z]|#\d/;
/** The elements whose words are drawn as they are: code, and what's pressed. */
const KEEP = /^<(\/?)(?:code|pre|kbd|a|button)\b/i;
const CHARS: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
};
/** One letter of HTML's text, an entity or a mark whole. */
const LETTER = /&(?:amp|lt|gt|quot|#39);|\u{FEFF}[\u{E001}\u{E003}]|[^]/gu;

/** Whether a letter is a mark of a change. */
const IS_MARK = /[\u{E000}-\u{E003}]$/u;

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
        // One closed that was never opened closes nothing, as a browser reads it
        kept = Math.max(0, kept + (tag ? (tag[1] ? -1 : 1) : 0));
        if (within || part.startsWith('<span class="s-chip"')) {
          within += part.startsWith("</") ? -1 : 1;
        }
        return part;
      }
      const asIs = kept > 0 || within > 0;
      const letters = part.match(LETTER) ?? [];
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
    const mark = IS_MARK.test(letter);
    if (letter === INS && letters[i - 1] === DEL_) {
      from.push({ letter: "", at: text.length });
      text += " ";
    }
    from.push({ letter, at: text.length });
    text += mark ? "" : (CHARS[letter] ?? letter);
  });
  const all = pieces(text);
  if (!all.some((p) => p.chip || (refs && (p.ref || p.git)))) {
    return letters.join("");
  }
  // A reference whose words changed in part is its words, as half a name opens nothing
  const cut = (at: number, end: number) =>
    from.some((l) => l.at > at && l.at < end && IS_MARK.test(l.letter));
  let out = "";
  // The mark the words are in, and the one written: apart at each edge of a piece, so that both nest
  let [want, open] = ["", ""];
  let within = outer;
  const close = () => {
    out += open === INS ? INS_ : open === DEL ? DEL_ : "";
    open = "";
  };
  let next = 0;
  /** Writes the words up to a place; `marks`, those of a change right there too. */
  const upTo = (end: number, marks = false) => {
    for (; next < from.length; next++) {
      const { letter, at } = from[next]!;
      if (at >= end && !(marks && at === end && IS_MARK.test(letter))) {
        return;
      }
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
    const whole = refs && !cut(end, end + p.text.length);
    const ref = whole && p.ref;
    const git = whole && p.git && gitOf(p.text);
    if (!p.chip && !ref && !git) {
      go(p.text);
      continue;
    }
    const c = git
      ? { ...git, parts: [{ text: git.value }] as ChipPart[], says: p.text }
      : ref
        ? codeOf(p.text)
        : chipOf(p.text);
    // A mark that ends where the chip starts ends before its tag
    upTo(end, true);
    close();
    out += git
      ? gitTag(git.is, p.text)
      : ref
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
