import {
  bare,
  bareLines,
  chipOf,
  escapeRegExp,
  markers,
  merge,
  spans,
} from "@treefy/core";
import type { Diff, Node, Span } from "@treefy/core";

import {
  chipped,
  DEL,
  DEL_,
  INS,
  INS_,
  isRoute,
  pieces,
} from "../../shared/chips";
import { escape, seen } from "../../shared/highlight";
import { render } from "../../shared/md";
import type { Had, One, Pair, Part } from "./one";

/** A code place a node names, as its reference writes it. */
export interface Ref {
  path: string;
  line?: number;
  symbol?: string;
}
/** A line of what a node says, in Markdown, and whether the change added it or took it away. */
export interface Line {
  op: " " | "+" | "-";
  text: string;
}

/** A code reference as a word: its symbol, else its file's name. */
export const short = ({ path, symbol }: Ref) =>
  symbol ?? path.split("/").pop()!;
/** A link to a doc as a word: the words it gives, else its node's, else its doc's name. */
const linked = (s: { doc: string; node?: string; display?: string }) =>
  s.display ?? s.node ?? s.doc.split("/").pop()!;

/** A span that is a reference to code, in backticks or not. */
const refOf = (s: Span): Ref | undefined =>
  (s.kind === "coderef" || s.kind === "code") && s.path
    ? { path: s.path, line: s.line, symbol: s.symbol }
    : undefined;
/** Whether a stretch of a line holds nothing but references and what lists them: its place, not its words. */
const onlyRefs = (list: readonly Span[]): boolean =>
  list.every((s) =>
    "spans" in s
      ? onlyRefs(s.spans)
      : !!refOf(s) || (s.kind === "text" && /^[\s(),;]*$/.test(s.text))
  );
const refsIn = (list: readonly Span[]): Ref[] =>
  list.flatMap((s) => ("spans" in s ? refsIn(s.spans) : (refOf(s) ?? [])));

/** What goes on with a sign, as a comma or a closing bracket, not a word, a space or a bracket that opens. */
const SIGN = /^[^\s\p{L}\p{N}\p{Ps}\p{Pi}]/u;
/**
 * A stretch of a line with its markers and the brackets that only hold code taken out, that code put in `refs`; the space before one
 * goes with it where a sign follows.
 */
const cleaned = (list: readonly Span[], refs: Ref[]): Span[] => {
  const out: Span[] = [];
  let took = false;
  for (const s of list) {
    if (
      s.kind === "marker" ||
      s.kind === "part" ||
      (s.kind === "aside" && onlyRefs(s.spans))
    ) {
      refs.push(...refsIn([s]));
      took = true;
      continue;
    }
    const last = out.at(-1);
    if (took && last?.kind === "text" && s.kind === "text") {
      const before = SIGN.test(s.text) ? last.text.trimEnd() : last.text;
      out[out.length - 1] = { ...last, text: before + s.text };
    } else {
      out.push("spans" in s ? { ...s, spans: cleaned(s.spans, refs) } : s);
    }
    took = false;
  }
  return out;
};

/** A line's words as they read on a row or in a title. */
const plain = (list: readonly Span[]): string =>
  list
    .map((s) => {
      const ref = refOf(s);
      return "spans" in s
        ? plain(s.spans)
        : ref
          ? short(ref)
          : s.kind === "wikilink"
            ? linked(s)
            : s.kind === "alt"
              ? " or "
              : s.text;
    })
    .join("");
const tidied = (s: string) => s.replaceAll(/\s+/g, " ").trim();

const ESCAPES = /[\\`*_[\]<>#|~]/;
const EACH = new RegExp(ESCAPES.source, "g");
/** Plain text as Markdown that reads as it: each mark that Markdown would take, escaped, but a chip's, which is read as written. */
const literal = (s: string) =>
  ESCAPES.test(s)
    ? pieces(s)
        .map((p) => (p.chip ? p.text : p.text.replaceAll(EACH, "\\$&")))
        .join("")
    : s;
/** Markdown's words alone (`bare`), an escaped mark by itself. */
const wordsOnly = (s: string) =>
  bare(spans(s)).replaceAll(new RegExp(`\\\\(${ESCAPES.source})`, "g"), "$1");
/** A line's words as Markdown, a reference as the code span or link the docs' renderer reads. */
const markdown = (list: readonly Span[]): string =>
  list
    .map((s) =>
      "spans" in s
        ? markdown(s.spans)
        : s.kind === "code" || s.kind === "coderef"
          ? `\`${s.text}\``
          : s.kind === "wikilink"
            ? s.text
            : s.kind === "alt"
              ? " or "
              : literal(s.text)
    )
    .join("");

/** Where a line's name ends: its leader dots, its first arrow or its cross-link. */
const cutOf = (list: readonly Span[]) => {
  const i = list.findIndex(
    (s) => s.kind === "leader" || s.kind === "arrow" || s.kind === "xref"
  );
  return i === -1 ? list.length : i;
};
/** A name that is a title and a sentence, as a root's: its title, to its first colon, and the sentence. */
const titled = (name: string): [string, string] => {
  const i = name.indexOf(": ");
  return i > 0 && i <= 60 ? [name.slice(0, i), name.slice(i + 2)] : [name, ""];
};

const nodeOf = ({ v, id }: Part): Node => v.m.byId.get(id)!;

/**
 * What a line says after `first`, an arrow at a time: a step that only points at code is its place, put in `refs`; its cross-link in
 * brackets after it all.
 */
function wordsOf(list: readonly Span[], refs: Ref[], first = "") {
  const steps: Span[][] = [[]];
  let see: Span[] = [];
  for (const s of list) {
    if (s.kind === "arrow" || s.kind === "leader") {
      steps.push([]);
    } else if (s.kind === "xref") {
      see = s.spans.filter((x) => x.kind !== "arrow");
    } else {
      steps.at(-1)!.push(s);
    }
  }
  const words = steps.flatMap((step) => {
    if (onlyRefs(step)) {
      refs.push(...refsIn(step));
      return [];
    }
    return tidied(markdown(cleaned(step, refs))) || [];
  });
  const says = [first, ...words].filter(Boolean).join(" → ");
  const cross = tidied(markdown(cleaned(see, refs)));
  return cross
    ? says
      ? `${says} (${cross})`
      : cross[0]!.toUpperCase() + cross.slice(1)
    : says;
}

/** What a line says up to its first arrow, its name and a sentence of it, the code it points at there put in `refs`. */
const headOf = (list: readonly Span[], refs: Ref[]) =>
  titled(tidied(plain(cleaned(list.slice(0, cutOf(list)), refs))));

/** What a node's line says: its name, what follows it, one line a note under it, and the code it only points at. */
function said(n: Pick<Node, "spans" | "notes">) {
  const refs: Ref[] = [];
  const cut = cutOf(n.spans);
  const [name, sentence] = headOf(n.spans, refs);
  const line = wordsOf(n.spans.slice(cut), refs, literal(sentence));
  const notes = n.notes.flatMap(({ spans }) => wordsOf(spans, refs) || []);
  return { name, words: [line, ...notes].filter(Boolean), refs };
}

/** What a node says on one side of the change, `-` before it and `+` after it, as `said`; and its markers, by the names the legend gives them. */
function onSide({ now, was }: Pair, side: Diff) {
  const [here, there] = side === "+" ? [now, was] : [was, now];
  const p = (here ?? there)!;
  // A note the change leaves alone is under one of a reworded line's two: it's on both sides
  const notes = [was, now]
    .flatMap((x) => (x ? nodeOf(x).notes : []))
    .filter((x) => (x.diff ?? side) === side);
  const n = { ...nodeOf(p), notes };
  const { legend } = p.v.m.tree;
  return {
    ...said(n),
    marks: markers(n).map((m) => literal(`${m} ${legend[m] ?? ""}`.trim())),
  };
}
/** Two lists as one: what the change left, added and took away. */
const between = <T>(
  a: readonly T[],
  b: readonly T[],
  same: (x: T) => unknown
) =>
  merge(a, b, (x, y) => same(x) === same(y)).map((s) => ({
    op: s.op,
    of: s.op === "-" ? s.a : s.b,
  }));
/** Two versions of some lines of Markdown as one: a line whose words only became chips or code, or stopped being so, is left as it is now. */
const betweenLines = (a: readonly string[], b: readonly string[]): Line[] => {
  const [x, y] = [a, b].map((list) => {
    const words = bareLines(list, wordsOnly);
    return list.map((text, i) => ({ text, words: words[i] }));
  });
  return merge(
    x!,
    y!,
    (p, q) => p.words === q.words && sameWords(p.text, q.text)
  ).map((s) => ({ op: s.op, text: (s.b ?? s.a).text }));
};
/** The lines of one version of a section, as its diff has them. */
const versionOf = (lines: readonly string[], side: Diff) =>
  lines.flatMap((l) => (l[0] === " " || l[0] === side ? [l.slice(1)] : []));

/** A node's name on its row, asked of every node of a change; "" for one whose name is only a link to the doc it opens. */
export function nameOf(p: Part) {
  const n = nodeOf(p);
  const head = n.spans.slice(0, cutOf(n.spans));
  const bare = head.every(
    (s) =>
      s.kind === "wikilink" ||
      s.kind === "marker" ||
      (s.kind === "text" && !s.text.trim())
  );
  return bare && head.some((s) => s.kind === "wikilink")
    ? ""
    : headOf(n.spans, [])[0];
}

/** The code a node names, each place once, and whether the change had it name it or no longer. */
export const refsOf = (
  o: Pick<One, "pairs" | "had">
): (Ref & Pick<Line, "op">)[] => {
  const key = (r: Ref) => `${r.path}#${r.symbol ?? r.line ?? ""}`;
  const [before, after] = (["-", "+"] as const).map((side) => [
    ...new Map(
      o.pairs.flatMap((p) => onSide(p, side).refs).map((r) => [key(r), r])
    ).values(),
  ]) as [Ref[], Ref[]];
  // Read before, it names what it names
  return o.had
    ? after.map((of) => ({ ...of, op: " " as const }))
    : between(before, after, key).map(({ op, of }) => ({ ...of, op }));
};

const blank: Line = { op: " ", text: "" };
/** A line of a section's diff. */
const lineOf = (l: string): Line => ({
  op: l[0] as Line["op"],
  text: l.slice(1),
});
/** Lines each a paragraph: a blank one after it, added or removed with it, so a run of changed ones stays one. */
const each = (lines: readonly Line[]) =>
  lines.flatMap((l) => [l, { op: l.op, text: "" }]);

/** What a node was called and is, where the change gave it another name; its words made chips are the name it had. */
const renamedOf = ({ now, was }: Pair) => {
  const [before, after] = [was, now].map((p) => (p ? nameOf(p) : ""));
  return before && after && !sameWords(before, after)
    ? { before, after }
    : undefined;
};
/** The name a row's node had, where the change gave it another: its last doc's that names it, as the row's own name is. */
export const beforeOf = (pairs: readonly Pair[], had: readonly Had[] = []) => {
  const i = pairs.findLastIndex((p) => nameOf((p.now ?? p.was)!));
  // As you left it, it was that already
  return i === -1 || had[i] === true ? undefined : renamedOf(pairs[i]!)?.before;
};

/** Of a node you read that is no longer as it was then, with nothing in its words marked: whether only its chips are other ones, or what isn't its words, as a marker or the code it names. */
export function sinceOf({
  pairs,
  had,
}: Pick<One, "pairs" | "had">): One["since"] {
  const read = pairs.flatMap((p, k) => {
    const then = had?.[k];
    return Array.isArray(then) ? [[then, wordsNow(p, k)] as const] : [];
  });
  const before = beforeOf(pairs, had);
  return !read.length ||
    linesOf({ kind: "chg", pairs, had, before }).some((l) => l.op !== " ")
    ? undefined
    : read.some(([a, b]) => a.join("\n") !== b.join("\n"))
      ? "chips"
      : "words";
}

/**
 * What a node says, whole: its line after its name, its notes and its section, with what the change added to them and took away; first
 * a marker it put on or took off, as nothing else in it says that, and the name it had, where its title doesn't say it (`before`). A
 * doc's sections that no node holds are read with its first node.
 */
export function linesOf(
  o: Pick<One, "kind" | "pairs" | "had" | "before">
): Line[] {
  const whole = o.kind === "add" || o.kind === "del";
  const lines = o.pairs.flatMap((pair, k): Line[] => {
    const had = o.had?.[k];
    const name = renamedOf(pair);
    const named: Line[] =
      name && name.before !== o.before
        ? each([
            { op: "-", text: literal(name.before) },
            { op: "+", text: literal(name.after) },
          ])
        : [];
    // As you left them; or what moved in them since you read them
    return had === true
      ? wordsNow(pair, k).map((text) => ({ op: " ", text }))
      : had
        ? [...named, ...betweenLines(had, wordsNow(pair))]
        : [...named, ...marksOf(pair, k), ...pairLines(pair, k)];
  });
  return whole ? lines.map((l) => ({ op: " ", text: l.text })) : lines;
}

/** What a node's words are after the change: what your check of them remembers, so a later one shows what moved since. */
export const wordsNow = (pair: Pair, k = 0) =>
  pairLines(pair, k).flatMap((l) => (l.op === "-" ? [] : [l.text]));

/** Whether a node's line, its `k`th doc's, says nothing: one that opens a doc says something of its own only where the change wrote it. */
const isQuiet = ({ now, was }: Pair, k: number) =>
  k > 0 && !(was || nodeOf((now ?? was)!).diff);
/** The markers the change put on a node or took off, by the names the legend gives them. */
const marksOf = (pair: Pair, k: number) =>
  isQuiet(pair, k)
    ? []
    : each(
        between(
          onSide(pair, "-").marks,
          onSide(pair, "+").marks,
          (x) => x
        ).flatMap(({ op, of }) => (op === " " ? [] : [{ op, text: of }]))
      );
/** A node's lines in one doc, its `k`th, with what the change added to them and took away. */
function pairLines(pair: Pair, k: number): Line[] {
  const { now, was } = pair;
  const { v } = (now ?? was)!;
  const [before, after] = [onSide(pair, "-"), onSide(pair, "+")];
  const words = betweenLines(before.words, after.words);
  const sections = [now, was].flatMap((p) => {
    const s = p && p.v.sections.get(p.id);
    return s
      ? [
          s.change === "~"
            ? betweenLines(versionOf(s.lines, "-"), versionOf(s.lines, "+"))
            : s.lines.map(lineOf),
        ]
      : [];
  });
  const first = [now, was].some((p) => p && p.id === v.m.order[0]);
  const orphans = v.loose.flatMap((s) =>
    first && s.change
      ? [
          [
            `${s.change === "~" ? " " : s.change}**${s.heading}**`,
            " ",
            ...s.lines,
          ].map(lineOf),
        ]
      : []
  );
  return [
    ...(isQuiet(pair, k) ? [] : each(words)),
    ...[...sections, ...orphans].flatMap((list) => [...list, blank]),
  ];
}

const MARK = /[\u{E000}-\u{E003}]/u;
const MARKS = new RegExp(`\u{FEFF}?${MARK.source}`, "gu");
/** What Markdown reads as one piece, whose words nothing is cut out of: code, a link to a doc, any other. */
const WHOLE =
  /(`[^`]*`|\[\[[^\]]{0,1000}\]\]|!?\[[^\]]{0,1000}\]\([^)]{0,2000}\))/;
/** The words between, an escaped mark whole. */
const WORDS = /\\.|[\p{L}\p{N}_]+|\s+|[*~]+|./gu;
/** A line longer than any a person writes, as a file's data in one: read as plain text, as Markdown takes seconds over some. */
const LONG = 10_000;

/** A piece of a line, and what it's told apart by: its words, of a chip or code those in it. */
interface Word {
  text: string;
  is: string;
  chip?: true;
  /** A star or a tilde that stands for itself, with a space on each side, as in 3 * 4: none of Markdown's. */
  own?: true;
}
/** Whether two pieces say the same: a word may have become a chip or code, or stopped being one, but a chip of another kind says another thing. */
const alike = (p: Word, q: Word) =>
  p.text === q.text || (p.is === q.is && !(p.chip && q.chip));
const eachWord = (s: string): Word[] =>
  (s.match(WORDS) ?? []).map((text) => ({ text, is: text }));
/** A line in pieces: each chip one, as half of one says nothing, and each stretch of words `cut` finds. */
function wordsIn(s: string, cut?: RegExp): Word[] {
  const plain = (text: string) =>
    (cut ? text.split(cut) : [text]).flatMap((x, i): Word[] =>
      i % 2 ? [{ text: x, is: wordsOnly(x) }] : eachWord(x)
    );
  const words = s
    .split(WHOLE)
    .flatMap((x, i) =>
      i % 2
        ? [{ text: x, is: x[0] === "`" ? x.slice(1, -1) : x }]
        : pieces(x).flatMap((p): Word[] =>
            p.chip
              ? [{ text: p.text, is: chipOf(p.text).value, chip: true }]
              : plain(p.text)
          )
    );
  const open = (w?: Word) => !w || !w.text.trim();
  return words.map((w, i) =>
    isMark(w.text) && open(words[i - 1]) && open(words[i + 1])
      ? { ...w, own: true }
      : w
  );
}
/** Two versions of a line in pieces, what's a chip or code in one a piece of the other too, where it has its words. */
function piecesOf(a: string, b: string): [Word[], Word[]] {
  const drawn = new Set(
    [a, b].flatMap((s) =>
      wordsIn(s).flatMap((w) => (w.text !== w.is && w.is.trim() ? [w.is] : []))
    )
  );
  /** Some words in Markdown, escaped or not, and none in the middle of another. */
  const at = (words: string) =>
    `(?<![\\p{L}\\p{N}_])${[...words]
      .map((c) => `${ESCAPES.test(c) ? "\\\\?" : ""}${escapeRegExp(c)}`)
      .join("")}(?![\\p{L}\\p{N}_])`;
  const cut = drawn.size
    ? new RegExp(
        `(${[...drawn]
          .sort((p, q) => q.length - p.length)
          .map(at)
          .join("|")})`,
        "u"
      )
    : undefined;
  return [wordsIn(a, cut), wordsIn(b, cut)];
}
/** Whether two versions of some words say the same, whatever became a chip or code in them, or stopped being one. */
const sameWords = (a: string, b: string) =>
  a === b ||
  (wordsOnly(a) === wordsOnly(b) &&
    merge(...piecesOf(a, b), alike).every((s) => s.op === " "));
/** Marks that open or close bold, italics or a strike: never inside a changed stretch, whose tags would cross theirs. */
const isMark = (w: string) => /^[*~]+$/.test(w);
const joined = (words: readonly Word[]) => words.map((w) => w.text).join("");
type Marks = (words: readonly Word[], on: string, off: string) => string;
/** A changed stretch of plain text, marked. */
const plainly: Marks = (words, on, off) =>
  words.length ? `${on}${joined(words)}${off}` : "";
/** One of Markdown, marked between its own marks. */
const marked: Marks = (words, on, off) => {
  let out = "";
  let run = "";
  const end = () => {
    out += run.trim() ? `${on}${run}${off}` : run;
    run = "";
  };
  for (const { text, own } of words) {
    if (own) {
      // Escaped, as a mark beside it would make it one of Markdown's
      run += text.replaceAll(/./g, String.raw`\$&`);
    } else if (isMark(text)) {
      end();
      out += on === INS ? text : "";
    } else {
      run += text;
    }
  }
  end();
  return out;
};

/** A line's start that Markdown reads as its kind (a list's item, a heading, a quote), and its words. */
const started = (s: string): [string, string] => {
  const m = /^\s*(?:(?:[-*+]|\d+[.)]|#{1,6}|>)\s+)*/.exec(s)![0];
  return [m, s.slice(m.length)];
};
/** A table's row, and the rule under its first. */
const isRow = (s: string) => /^\s*\|/.test(s);
const isRule = (s: string) => isRow(s) && /^[\s|:-]+$/.test(s);
/** A line all added or all removed: each cell of a table's row by itself, its rule left alone; where a link goes, as words, which Markdown shows nowhere. */
const allOf = (text: string, on: string, off: string) => {
  const [start, words] = started(text);
  return words.length > LONG
    ? `${on}${literal(words)}${off}`
    : isRow(words)
      ? isRule(words)
        ? text
        : words.replaceAll(/(?:\\\||[^|])+/g, (c) =>
            c.trim() ? `${on}${c}${off}` : c
          )
      : start +
        marked(
          wordsIn(words.replace(/^\[(?=[^\]]+\]:)/, String.raw`\[`)),
          on,
          off
        );
};

/** Two versions in pieces as one, `mark` for each stretch that went and what came in its place; undefined when too little is the same. */
function woven(
  [a, b]: readonly [Word[], Word[]],
  mark: (gone: readonly Word[], come: readonly Word[]) => string
): string | undefined {
  const size = (list: readonly Word[]) =>
    list.reduce((n, w) => n + w.is.length, 0);
  const steps = merge(a, b, alike);
  const same = size(steps.flatMap((s) => (s.op === " " ? [s.b] : [])));
  // A chip alone, and the one in its place, are read side by side
  const chips = [a, b].every((list) => list.length === 1 && list[0]!.chip);
  if (!chips && same < 0.4 * Math.min(size(a), size(b))) {
    return undefined;
  }
  let out = "";
  let gone: Word[] = [];
  let come: Word[] = [];
  let kept: Word[] = [];
  const end = () => {
    out += mark(gone, come);
    [gone, come] = [[], []];
  };
  for (const s of steps) {
    if (s.op === " ") {
      kept.push(s.b);
      continue;
    }
    // A space or a short word alone between two changes is a part of them: fewer, longer stretches read faster
    if (
      (gone.length || come.length) &&
      joined(kept).trim().length <= 3 &&
      kept.every((w) => w.text === w.is)
    ) {
      gone.push(...kept);
      come.push(...kept);
    } else {
      end();
      out += joined(kept);
    }
    kept = [];
    (s.op === "-" ? gone : come).push(s.b ?? s.a);
  }
  end();
  return out + joined(kept);
}
/** What went and what came in its place; of two routes of HTTP, what differs in them alone, as the rest is said once. */
const changed =
  (as: Marks) => (gone: readonly Word[], come: readonly Word[]) => {
    const [was, now] = [gone, come].map(([w, ...more]) =>
      w?.chip && !more.length ? chipOf(w.text) : undefined
    );
    if (was?.tail && now?.tail && isRoute(was.parts) && isRoute(now.parts)) {
      // In quotes a value is as written
      const words = woven(
        [eachWord(was.value), eachWord(now.value)],
        (a, b) => plainly(a, DEL, DEL_) + plainly(b, INS, INS_)
      );
      if (words !== undefined) {
        return `${was.lead}${words}${was.tail}`;
      }
    }
    return as(gone, DEL, DEL_) + as(come, INS, INS_);
  };

/** Two versions of a line as one, the words the change took away beside the ones it put there; undefined when too little is the same. */
function both(before: string, after: string, as = marked): string | undefined {
  const [a, x] = started(before);
  const [b, y] = started(after);
  if (
    a !== b ||
    /^\s*(?:\||\[[^\]]+\]:)/.test(y) ||
    Math.max(x.length, y.length) > LONG
  ) {
    return undefined;
  }
  const words = woven(piecesOf(x, y), changed(as));
  return words === undefined ? undefined : a + words;
}

/** A paragraph of what a node says, in Markdown, and whether the change touched it. */
interface Block {
  text: string;
  changed: boolean;
  /** A fenced block, drawn already. */
  html?: string;
}

/** A changed line, and whether a blank one follows it. */
interface Said {
  text: string;
  last: boolean;
}

/** The marks a fenced block opens with, and closes with. */
const fenceOf = (line: string) => /^\s*(```+|~~~+)/.exec(line)?.[1];

/** Lines as paragraphs, each changed line beside what it was, each fenced block a paragraph of its own. */
function blocksOf(lines: readonly Line[]): Block[] {
  const out: Block[] = [];
  let open = false;
  const put = (text: string, changed: boolean) => {
    if (!text.trim()) {
      open = false;
      return;
    }
    const last = out.at(-1);
    if (open && last) {
      last.text += `\n${text}`;
      last.changed ||= changed;
    } else {
      out.push({ text, changed });
    }
    open = true;
  };
  for (let i = 0; i < lines.length; i++) {
    const { op, text } = lines[i]!;
    const fence = fenceOf(text);
    if (fence) {
      // One whose language alone changed opens once, by its line before and its line now
      let j =
        i +
        (op === "-" && lines[i + 1]?.op === "+" && fenceOf(lines[i + 1]!.text)
          ? 2
          : 1);
      const from = j;
      while (j < lines.length && !lines[j]!.text.trim().startsWith(fence)) {
        j++;
      }
      const inside = lines.slice(from, j);
      const changed = lines.slice(i, j).some((l) => l.op !== " ");
      out.push({
        text: "",
        changed,
        html: seen(
          `<pre class="sd">${inside
            .map(
              (l) =>
                `<span class="l ${l.op === "+" ? "add" : l.op === "-" ? "del" : ""}">${escape(l.text) || " "}</span>`
            )
            .join("")}</pre>`
        ),
      });
      open = false;
      i = j;
      continue;
    }
    if (op === " ") {
      put(text, false);
      continue;
    }
    // A run of removed lines beside the run of added ones after it, line by line; blank ones say nothing
    let j = i;
    const run = { "-": [] as string[], "+": [] as string[] };
    const breaks = lines[i]!.text.trim() === "";
    while (
      j < lines.length &&
      lines[j]!.op !== " " &&
      !fenceOf(lines[j]!.text)
    ) {
      const l = lines[j++]!;
      run[l.op as "-" | "+"].push(l.text);
    }
    // Each with whether a blank line parts it from the next
    const [olds, news] = [run["-"], run["+"]].map((r) =>
      r.flatMap((text, k) =>
        text.trim() ? [{ text, last: r[k + 1]?.trim() === "" }] : []
      )
    ) as [Said[], Said[]];
    // Paragraphs come with a blank line between them, a list's items without
    const apart = [...run["-"], ...run["+"]].some((x) => !x.trim());
    if (breaks) {
      open = false;
    }
    /** `alone`, with no line of the other side's beside it, it's in the paragraph it's written in, however many lines that is. */
    const whole = (l: Said, on: string, off: string, alone: boolean) => {
      put(allOf(l.text, on, off), true);
      // A table's rows are one, whatever is beside it
      if (
        alone || isRow(l.text) ? l.last : apart || !started(l.text)[0].trim()
      ) {
        open = false;
      }
    };
    if ([...olds, ...news].some((l) => isRule(l.text))) {
      // A table that came, went or got other columns: one after the other, as its rows between another's are none of it
      for (const [side, on, off] of [
        [olds, DEL, DEL_],
        [news, INS, INS_],
      ] as const) {
        for (const l of side) {
          whole(l, on, off, true);
        }
        open &&= !(side.length && side === olds && news.length);
      }
      i = j - 1;
      continue;
    }
    for (let k = 0; k < Math.max(olds.length, news.length); k++) {
      const [a, b] = [olds[k], news[k]];
      const one = a && b && both(a.text, b.text);
      if (one !== undefined) {
        put(one, true);
        open &&= !apart;
        continue;
      }
      if (a) {
        whole(a, DEL, DEL_, !b);
      }
      if (b) {
        whole(b, INS, INS_, !a);
      }
    }
    i = j - 1;
  }
  return out;
}

/** The doc a link names, by its path from the workspace's top. */
type DocOf = (link: string) => { path: string; title: string } | undefined;

const ATTR = /data-(path|line|symbol|doc|node)="([^"]*)"/g;
const attrsOf = (s: string) =>
  Object.fromEntries([...s.matchAll(ATTR)].map((m) => [m[1]!, m[2]!]));
/**
 * Markdown as HTML, the words the change added and took away marked, and each reference opening in place: code as a chip (shared/chips.ts),
 * a doc a word, its node's or its own title, its path the one its repo's link means.
 */
const drawn = (text: string, docOf: DocOf) =>
  tagged(
    render(text)
      .replaceAll(
        /<button type="button" class="s-wiki" ([^>]*)>([^<]*)<\/button>/g,
        (_, at: string, words: string) => {
          const { doc, node } = attrsOf(at);
          const own = words !== doc && words !== `${doc} › ${node}`;
          const to = docOf(doc!);
          const names = to
            ? at.replace(
                /data-doc="[^"]*"/,
                () => `data-doc="${escape(to.path)}"`
              )
            : at;
          return `<button type="button" class="hereref" ${names}>${own ? words : (node ?? escape(to?.title ?? linked({ doc: doc! })))}</button>`;
        }
      )
      // A web address changed in part is words: a link of both halves goes nowhere. And no mark stays in a tag
      .replaceAll(
        /<a href="([^"]*)"[^>]*>(.*?)<\/a>/gs,
        (link, to: string, words: string) => (MARK.test(to) ? words : link)
      )
  );
/** HTML with the marks of a change in it as tags, none in another tag. */
const tagged = (html: string) =>
  html
    .replaceAll(/<[^>]*>/g, (tag) => tag.replaceAll(MARKS, ""))
    .replaceAll(INS_, "</ins>")
    .replaceAll(DEL_, "</del>")
    .replaceAll(INS, "<ins>")
    .replaceAll(DEL, "<del>");
/** A name the change gave a node, as HTML, its words marked as any changed ones are beside the ones it had. */
export const renamed = (before: string, name: string) =>
  tagged(
    seen(
      chipped(
        escape(
          both(before, name, plainly) ??
            `${DEL}${before}${DEL_}${INS}${name}${INS_}`
        )
      )
    )
  );

/** A stretch of what a node says, as HTML; folded, `more` paragraphs the change leaves alone. */
export interface Stretch {
  html: string;
  more?: number;
}

/** How many paragraphs a node with nothing changed in its words shows before the rest folds. */
const FIRST = 6;

/**
 * What a node says, to read: what the change left alone folded between what it touched, as a diff folds its lines, the first
 * paragraph always there; with no word changed, the first few.
 */
export function prose(lines: readonly Line[], docOf: DocOf): Stretch[] {
  const blocks = blocksOf(
    lines.map((l) => ({ ...l, text: l.text.replaceAll(MARKS, "") }))
  );
  const any = blocks.some((b) => b.changed);
  const shows = (b: Block, i: number) =>
    any ? b.changed || i === 0 : i < FIRST || blocks.length <= FIRST + 2;
  const out: Stretch[] = [];
  for (let i = 0; i < blocks.length;) {
    let j = i;
    const on = shows(blocks[i]!, i);
    while (j < blocks.length && shows(blocks[j]!, j) === on) {
      j++;
    }
    const run = blocks.slice(i, j);
    let html = "";
    let md: string[] = [];
    const flush = () => {
      html += md.length ? drawn(md.join("\n\n"), docOf) : "";
      md = [];
    };
    for (const b of run) {
      if (b.html) {
        flush();
        html += b.html;
      } else {
        md.push(b.text);
      }
    }
    flush();
    // One or two paragraphs between changes are quicker read than unfolded
    out.push({ html, ...(!on && run.length > 2 && { more: run.length }) });
    i = j;
  }
  return out;
}
