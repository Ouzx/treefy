import { routeParts, spans, textOf } from "@treefy/core";
import type { Span } from "@treefy/core";

/**
 * Where a change starts and ends in a line, as characters taken out of the doc's own words, until the Markdown around them is drawn. An
 * end has a space of no width before it, where a web address stops: it would take the mark for its own.
 */
export const INS = "\u{E000}";
export const INS_ = "\u{FEFF}\u{E001}";
export const DEL = "\u{E002}";
export const DEL_ = "\u{FEFF}\u{E003}";

/** A stretch of words, or a method or a path in them. */
export interface Piece {
  text: string;
  is?: "method" | "route";
}
/** A text's methods and paths, as the core reads them in a tree's line (packages/core/src/spans.ts), and the words between. */
export function pieces(text: string): Piece[] {
  const out: Piece[] = [];
  const walk = (list: readonly Span[]) => {
    for (const s of list) {
      if ("spans" in s) {
        walk(s.spans);
      } else if (s.kind === "method" || s.kind === "route") {
        out.push({ text: s.text, is: s.kind });
      } else {
        const last = out.at(-1);
        if (last && !last.is) {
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

/** Whether HTML may hold a path at all: a slash after a space, a bracket, a sign or a tag. */
const MAY = /(?:^|[\s(,;>\u{E000}-\u{E003}])\/(?:[\p{L}\p{N}_:{[&*]|\s|$)/u;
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

/** HTML with the methods and the paths of its words drawn for what they are, the marks of a change in them kept, no tag across another. */
export function routed(html: string): string {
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
      const letters = part.match(LETTER) ?? [];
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
  if (!all.some((p) => p.is)) {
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
  const edge = (tag: string) => {
    close();
    out += tag;
  };
  let end = 0;
  for (const p of all) {
    if (p.is === "method") {
      edge(`<span class="s-method" data-is="${p.text}">`);
      upTo((end += p.text.length));
      edge("</span>");
    } else if (p.is) {
      edge('<span class="s-route">');
      for (const { text: t, param } of routeParts(p.text)) {
        if (param) {
          edge('<span class="s-param">');
        }
        upTo((end += t.length));
        if (param) {
          edge("</span>");
        }
      }
      edge("</span>");
    } else {
      upTo((end += p.text.length));
    }
  }
  upTo(Infinity);
  if (open !== want) {
    close();
    out += want;
  }
  return out;
}
