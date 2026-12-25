/** Where a code reference points: a file, or a line or a symbol in it. */
export type Place = { path: string; line?: number; symbol?: string };

/**
 * A piece of a line. Leaves hold their exact source text (code without its backticks);
 * groups hold the spans inside them, so textOf always gives the line back.
 */
export type Span =
  | {
      kind:
        | "text"
        | "quote"
        | "marker"
        | "ref"
        | "arrow"
        | "alt"
        | "step"
        | "option"
        | "leader";
      text: string;
    }
  | ({ kind: "code"; text: string } & Partial<Place>)
  | ({ kind: "coderef"; text: string } & Place)
  /** `#` and code in backticks: the part of the code its node, or the one above, names, that starts with these words (`partLines`). */
  | { kind: "part"; text: string; words: string }
  /** `[[doc]]` or `[[doc#node label]]`, and after `|` the words to show: another tree doc, or a node in it. */
  | {
      kind: "wikilink";
      text: string;
      doc: string;
      node?: string;
      display?: string;
    }
  | { kind: "label" | "outcome" | "aside" | "xref"; spans: Span[] };

const EXT = String.raw`\.[A-Za-z]\w*`;
const AT = String.raw`${EXT}(?::\d+(?:-\d+)?|#[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)`;
/** A whole file: a path that holds a / and ends in an extension. */
const FILE = String.raw`[\w.~-]*\/[\w./~-]*${EXT}(?![\w/])`;
// Whitespace runs are matched from their start only, so a long run costs one pass.
// A bare reference can't start inside a path it can't read whole (after `)`, `]`, `@`, `+`), nor inside a
// run of path characters, so a long run costs one pass.
const MARK = new RegExp(
  String.raw`(?<code>\`[^\`]+\`)|(?<part>(?<![\w\`])#\`[^\`\n]+\`)|(?<quote>"[^"]+")|(?<arrow>(?<!\s)\s*[→←]\s*)|(?<leader>(?<!\s)\s+\.{3,}\s+)|(?<alt>\s│\s)` +
    String.raw`|(?<wikilink>\[\[[^[\]\n]+\]\])|(?<marker>[①-⑳])|(?<coderef>(?<![\w./:@+)\]~-])(?:[\w./~-]*${AT}|${FILE}))|(?<ref>\bpr#\d+(?:@\w(?:[\w./-]*\w)?)?\b|\b(?:branch|repo)#[\w./-]*\w|#\d+\b|\b\d{4,}\b)|(?<paren>[()])`,
  "g"
);
/** In backticks the whole span is the reference, so its path may hold any character. */
const WHOLE_REF = new RegExp(
  String.raw`^(?:[^\s:#]*${AT}|[^\s:#]*\/[^\s:#]*${EXT})$`
);
/** Asides nest at most this deep; deeper parentheses are text. */
const DEPTH = 32;

const target = (ref: string): Place => {
  const [, path, line, symbol] = /^([^:#]+)(?::(\d+)|#(.+))?/.exec(ref)!;
  return line
    ? { path: path!, line: +line }
    : symbol
      ? { path: path!, symbol }
      : { path: path! };
};

/** Merges neighbouring text spans. */
const join = (list: Span[]) =>
  list.reduce<Span[]>((acc, s) => {
    const prev = acc.at(-1);
    if (s.kind === "text" && prev?.kind === "text") {
      acc[acc.length - 1] = { kind: "text", text: prev.text + s.text };
    } else {
      acc.push(s);
    }
    return acc;
  }, []);

/** Dots that are not the line's leader are just text. */
const merge = (list: Span[]) =>
  join(
    list.map((s) => (s.kind === "leader" ? { kind: "text", text: s.text } : s))
  );

/** The marks of a stretch of text, with asides grouped. */
function tokens(text: string): Span[] {
  const out: Span[] = [];
  const opens: { aside: boolean; at: number }[] = []; // every open parenthesis, aside or not
  let asides = 0;
  let at = 0;
  for (const m of text.matchAll(MARK)) {
    if (m.index > at) {
      out.push({ kind: "text", text: text.slice(at, m.index) });
    }
    at = m.index + m[0].length;
    const [kind, value] = Object.entries(m.groups!).find(
      ([, v]) => v !== undefined
    ) as [string, string];
    if (value === "(") {
      const aside =
        asides < DEPTH && !/[\p{L}\p{N}_\]]/u.test(text[m.index - 1] ?? "");
      if (aside) {
        asides++;
      }
      opens.push({ aside, at: out.length });
      out.push({ kind: "text", text: "(" });
    } else if (value === ")") {
      out.push({ kind: "text", text: ")" });
      const open = opens.pop();
      if (open?.aside) {
        asides--;
        out.push({ kind: "aside", spans: merge(out.splice(open.at)) });
      }
    } else if (kind === "code") {
      const code = value.slice(1, -1);
      out.push({
        kind: "code",
        text: code,
        ...(WHOLE_REF.test(code) ? target(code) : {}),
      });
    } else if (kind === "part") {
      out.push({ kind, text: value, words: value.slice(2, -1) });
    } else if (kind === "coderef") {
      out.push({ kind: "coderef", text: value, ...target(value) });
    } else if (kind === "wikilink") {
      // In a Markdown table the | is written \|
      const [to, display] = value
        .slice(2, -2)
        .split(/\\?\|(.*)/s, 2)
        .map((x) => x.trim());
      const [doc, node] = to!.split(/#(.*)/s, 2).map((x) => x.trim());
      out.push({
        kind: "wikilink",
        text: value,
        doc: doc!,
        ...(node && { node }),
        ...(display && { display }),
      });
    } else {
      out.push({ kind, text: value } as Span);
    }
  }
  if (at < text.length) {
    out.push({ kind: "text", text: text.slice(at) });
  }
  return out;
}

/**
 * A line's text as typed spans: [step or option] [label leader] condition (→ outcome)* [xref].
 * Steps, options and leaders count on node lines only.
 */
export function spans(text: string, node = false): Span[] {
  const head: Span[] = [];
  // A step's number, or an option's letter: one capital A to H, as `A. keep it`
  const step = node ? /^(?:(\d+\.)|([A-H]\.))(\s+)/.exec(text) : null;
  if (step) {
    head.push(
      step[1]
        ? { kind: "step", text: step[1] }
        : { kind: "option", text: step[2]! },
      { kind: "text", text: step[3]! }
    );
    text = text.slice(step[0].length);
  }
  const list = tokens(text);
  const x = list.findIndex((s) => s.kind === "arrow" && s.text.includes("←"));
  const tail: Span[] =
    x === -1 ? [] : [{ kind: "xref", spans: merge(list.splice(x)) }];
  const l = node ? list.findIndex((s) => s.kind === "leader") : -1;
  if (l > 0) {
    head.push(
      { kind: "label", spans: merge(list.splice(0, l)) },
      list.shift()!
    );
  }

  const body: Span[] = [];
  let seg: Span[] = [];
  let outcome = false;
  const flush = () => {
    if (outcome && seg.length) {
      body.push({ kind: "outcome", spans: merge(seg) });
    } else {
      for (const s of merge(seg)) {
        body.push(s);
      }
    }
    seg = [];
  };
  for (const s of list) {
    if (s.kind === "arrow") {
      flush();
      body.push(s);
      outcome = true;
    } else {
      seg.push(s);
    }
  }
  flush();
  return join([...head, ...body, ...tail]);
}

/** The exact text the spans came from. */
export const textOf = (list: Span[]): string =>
  list
    .map((s) =>
      "spans" in s
        ? textOf(s.spans)
        : s.kind === "code"
          ? `\`${s.text}\``
          : s.text
    )
    .join("");
