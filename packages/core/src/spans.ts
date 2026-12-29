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
        | "leader"
        /** A word its writer says the kind of, `state#ON_DELIVERY` (`chipOf`). */
        | "chip";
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
/** What a chip may be: its writer names one of these, and nothing here guesses it. */
const KINDS = "http|state|event|table|role|env|job|tag";
/** A kind, `#` and a value: up to the next space, a bracket or the signs that end a sentence; or anything in double quotes. */
const CHIP = String.raw`(?<chip>(?<![\w./#-])(?:${KINDS})#(?:"[^"\n]+"|[^\s"()\x60]*[^\s"()\x60.,;:!?…'’]))`;
// Whitespace runs are matched from their start only, so a long run costs one pass.
// A bare reference can't start inside a path it can't read whole (after `)`, `]`, `@`, `+`), nor inside a
// run of path characters, so a long run costs one pass.
const MARK = new RegExp(
  String.raw`(?<code>\`[^\`]+\`)|(?<part>(?<![\w\`])#\`[^\`\n]+\`)|${CHIP}|(?<quote>"[^"]+")|(?<arrow>(?<!\s)\s*[→←]\s*)|(?<leader>(?<!\s)\s+\.{3,}\s+)|(?<alt>\s│\s)` +
    String.raw`|(?<wikilink>\[\[[^[\]\n]+\]\])|(?<marker>[①-⑳])|(?<coderef>(?<![\w./:@+)\]~-])(?:[\w./~-]*${AT}|${FILE}))|(?<ref>\bpr#\d+(?:@\w(?:[\w./-]*\w)?)?\b|\b(?:branch|repo)#[\w./-]*\w|\bcommit#[0-9a-f]{7,40}\b|#\d+\b|\b\d{4,}\b)|(?<paren>[()])`,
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

/** The words of some spans, whatever is drawn round them: a chip by its value, code without its backticks, a leader's dots as three however many line it up. */
export const bare = (list: Span[]): string =>
  list
    .map((s) =>
      "spans" in s
        ? bare(s.spans)
        : s.kind === "chip"
          ? chipOf(s.text).value
          : s.kind === "code"
            ? s.text
            : s.kind === "leader"
              ? " ... "
              : textOf([s])
    )
    .join("");

/** The answers of HTTP that a chip says in words. */
const ANSWERS: Record<string, string> = {
  100: "Continue",
  101: "Switching Protocols",
  103: "Early Hints",
  200: "OK",
  201: "Created",
  202: "Accepted",
  204: "No Content",
  206: "Partial Content",
  301: "Moved Permanently",
  302: "Found",
  303: "See Other",
  304: "Not Modified",
  307: "Temporary Redirect",
  308: "Permanent Redirect",
  400: "Bad Request",
  401: "Unauthorized",
  402: "Payment Required",
  403: "Forbidden",
  404: "Not Found",
  405: "Method Not Allowed",
  406: "Not Acceptable",
  408: "Request Timeout",
  409: "Conflict",
  410: "Gone",
  411: "Length Required",
  412: "Precondition Failed",
  413: "Content Too Large",
  414: "URI Too Long",
  415: "Unsupported Media Type",
  416: "Range Not Satisfiable",
  418: "I'm a teapot",
  421: "Misdirected Request",
  422: "Unprocessable Content",
  423: "Locked",
  424: "Failed Dependency",
  425: "Too Early",
  426: "Upgrade Required",
  428: "Precondition Required",
  429: "Too Many Requests",
  431: "Request Header Fields Too Large",
  451: "Unavailable For Legal Reasons",
  500: "Internal Server Error",
  501: "Not Implemented",
  502: "Bad Gateway",
  503: "Service Unavailable",
  504: "Gateway Timeout",
  507: "Insufficient Storage",
};
const SAYS: Record<string, string> = {
  http: "HTTP",
  state: "State",
  event: "Event",
  table: "Table",
  role: "Role",
  env: "Setting",
  job: "Job",
  tag: "Tag",
};

/** A stretch of a chip's value: a method, what parts one from the next, a path's words or a parameter in it; else the value whole. */
export interface ChipPart {
  text: string;
  is?: "method" | "gap" | "path" | "param";
}
const METHOD = "(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)";
/** Methods, a path, or both; a path is all from its first slash on. */
const ROUTE = new RegExp(
  String.raw`^(?:(${METHOD}(?:(?:\s*[|,/]\s*|\s+)${METHOD})*)(?:(\s+)(?=\/)|$))?(\/.*)?$`
);
/** A path's parameter: `:id` after a slash, `{id}`, `[id]`, `[[...rest]]`, `<id>`, or a star for the rest of it. */
const PARAM =
  /((?<=\/):[\p{L}\p{N}_]+|\{[^{}]+\}|\[\[[^[\]]+\]\]|\[[^[\]]+\]|<[^<>]+>|\*+)/u;
/** An HTTP chip's value in pieces, none lost; whole where it's neither a method nor a path, never half of it. */
function routeOf(value: string): ChipPart[] {
  const [, methods = "", gap = "", path = ""] = ROUTE.exec(value) ?? [];
  const parts: ChipPart[] = [
    ...methods
      .split(new RegExp(`(${METHOD})`))
      .map((text, i): ChipPart => ({ text, is: i % 2 ? "method" : "gap" })),
    { text: gap, is: "gap" as const },
    ...path
      .split(PARAM)
      .map((text, i): ChipPart => ({ text, is: i % 2 ? "param" : "path" })),
  ].filter((p) => p.text);
  return parts.length ? parts : [{ text: value }];
}

/**
 * A chip read: its kind, its value and that in pieces, what is written round it and isn't shown, what it is in words, for its tooltip, and
 * the word the code has for it.
 */
export function chipOf(text: string) {
  const i = text.indexOf("#");
  const is = text.slice(0, i);
  const quote = text[i + 1] === '"' ? '"' : "";
  const value = text.slice(i + 1 + quote.length, text.length - quote.length);
  const parts = is === "http" ? routeOf(value) : [{ text: value }];
  const answer = is === "http" && ANSWERS[value];
  const column = is === "table" ? value.lastIndexOf(".") : -1;
  return {
    is,
    lead: `${is}#${quote}`,
    value,
    tail: quote,
    parts,
    says: answer
      ? `${value} ${answer}`
      : column > 0
        ? `Column of ${value.slice(0, column)}`
        : SAYS[is]!,
    word:
      parts
        .filter((p) => p.is === "path" || p.is === "param")
        .map((p) => p.text)
        .join("") || value,
  };
}

/**
 * A reference to code read as a chip, though nothing more is written for it: the symbol's name, else the file's, its path out of sight
 * and in the tooltip; `file`, where there's no tooltip, the file's name with its symbol or line, its folders alone out of sight. The code
 * has a word for a symbol alone.
 */
export function codeOf(text: string, file = false): ReturnType<typeof chipOf> {
  const i = text.indexOf("#");
  const [, lead = "", value = text, tail = ""] = file
    ? (/^((?:[^#]*\/)?)([^/#]+\/?(?:[#:].*)?)$/s.exec(text) ?? [])
    : i > 0
      ? [text, text.slice(0, i + 1), text.slice(i + 1)]
      : (/^(.*\/)?([^/:]+)(.*)$/s.exec(text) ?? []);
  return {
    is: "code",
    lead,
    value,
    tail,
    parts: [{ text: value }],
    says: text,
    word:
      i > 0
        ? text
            .slice(i + 1)
            .split(".")
            .at(-1)!
        : "",
  };
}
