import { escapeRegExp } from "./view";

/** Words that may lead a definition before its keyword or name. */
const MOD = String.raw`(?:(?:export|default|async|static|public|private|protected|internal|pub(?:\([^)]*\))?|override|abstract|readonly|declare|final|open|inline|unsafe|extern|virtual|const|partial|sealed)\s+)*`;
/** Keywords that open a definition, across languages. */
const KEYWORD = String.raw`(?:function\*?|def|fn|fun|func|class|interface|type|enum|struct|trait|impl|module|namespace|const|let|var|val|sub|proc|object|record)`;

/** How much of a line is read for the definition it opens: a pattern tries a long run of spaces every way it can be cut. */
const READ = 1000;
/** A pattern held against a line's start alone. */
const early = (re: RegExp) => ({
  test: (l: string) => re.test(l.slice(0, READ)),
  exec: (l: string) => re.exec(l.slice(0, READ)),
});

const indent = (line: string) => line.length - line.trimStart().length;

/**
 * How a line defines a name, the name given as a pattern: after a keyword (the keyword caught first); after its type, in C-like
 * languages, `public int send(`; or as a member, field or assignment at the start of a line (what follows the name caught).
 * A line that starts with a statement word is a call, and so is JavaScript's `void open(n)`: a bare `void` defines its name only
 * with typed parameters or a block on its line.
 */
const defines = (n: string) => ({
  keyword: early(
    new RegExp(
      String.raw`^\s*${MOD}(${KEYWORD})\s+(?:\([^)]*\)\s*)?\*?${n}(?![\w$])`
    )
  ),
  typed: early(
    new RegExp(
      String.raw`^\s*(?!void\s+[\w$]+\s*\((?!\s*[\w$.<>[\]]+\s+[\w$]+)(?!.*\{\s*$))${MOD}(?!(?:return|new|else|throw|await|yield|case|delete|typeof|if|elif|while|for|switch|catch|not|assert|raise|del|print|echo|go|defer)\b)(?:[\w$<](?:[\w$<>[\],.?*&]|::)*\s+)+[*&]*\s*${n}\s*\(`
    )
  ),
  // A line of a condition starts with a name too, compared: `==`, `<=` or `<` with a space after it, which no type's has
  member: early(
    new RegExp(
      String.raw`^\s*${MOD}(?:get\s+|set\s+|\*\s*)?${n}\??\s*(?!==|<[=\s])([(<=:])`
    )
  ),
});
/** A line that only calls something, as a statement or an item of a list. */
const CALL = /^\s*[\w$.]+\s*\(.*\)\s*(?:[;,]\s*)?$/;

/**
 * Whether the member-like line at `i` only calls something: on one line, or over several or handed a callback, its parentheses
 * close with no body (`{`) or type (`:`) after them, on their line or, for a body, the next.
 */
function calls(lines: string[], i: number): boolean {
  if (CALL.test(lines[i]!)) {
    return true;
  }
  // A field or an assignment, `=` or `:` before any parenthesis, calls nothing
  const open = lines[i]!.search(/[(=:]/);
  if (open < 0 || lines[i]![open] !== "(") {
    return false;
  }
  let depth = 0;
  for (let j = i, k = open; j < lines.length; j++, k = 0) {
    const l = lines[j]!;
    for (; k < l.length; k++) {
      depth += l[k] === "(" ? 1 : l[k] === ")" ? -1 : 0;
      if (depth === 0) {
        const rest = l.slice(k + 1).trim() || (lines[j + 1] ?? "").trim();
        return !/^[{:]/.test(rest);
      }
    }
  }
  return false;
}

/** Comments, decorators and attributes: what sits right above a definition and belongs to it. */
const LEAD = /^(?:\/\/|\/\*|\*|#|@|--|\[.*\]$)/;

/** The first line of a definition at `at`, the comments, decorators and attributes right above it at its indent included. */
function lead(lines: string[], at: number): number {
  if (/^#{1,6}\s/.test(lines[at]!)) {
    return at;
  }
  let first = at;
  for (let j = at - 1; j >= 0; j--) {
    const l = lines[j]!.trim();
    const mine =
      indent(lines[j]!) === indent(lines[at]!) ||
      (l.startsWith("*") && indent(lines[j]!) > indent(lines[at]!));
    if (!(l && mine && LEAD.test(l))) {
      break;
    }
    first = j;
  }
  return first;
}

/** The line from `from` to `to` that defines `name`, outermost first: after a keyword, else after its type, else as a member, field or assignment at the start of a line, else as a heading. */
function find(
  lines: string[],
  name: string,
  from: number,
  to: number
): number | undefined {
  const n = escapeRegExp(name);
  const { keyword, typed, member } = defines(n);
  const heading = new RegExp(String.raw`^#{1,6}\s+${n}\s*(?:#+\s*)?$`);
  // A signature with no body, an overload or a prototype: no `{` in its lines, and a `;` ends them
  const bare = (i: number) => {
    const last = end(lines, i);
    return (
      /;\s*$/.test(lines[last]!) &&
      !lines.slice(i, last + 1).some((l) => l.includes("{"))
    );
  };
  // The outermost match: a local of the same name inside an earlier block doesn't hide a definition; at one indent, a signature
  // with no body gives way to a later definition that has one
  const at = (test: (l: string, i: number) => boolean) => {
    let best: number | undefined;
    for (let i = from; i < to; i++) {
      if (
        test(lines[i]!, i) &&
        (best === undefined ||
          indent(lines[i]!) < indent(lines[best]!) ||
          (indent(lines[i]!) === indent(lines[best]!) &&
            bare(best) &&
            !bare(i)))
      ) {
        best = i;
      }
    }
    return best;
  };
  return (
    at((l) => keyword.test(l)) ??
    at((l) => typed.test(l)) ??
    at((l, i) => member.test(l) && !calls(lines, i)) ??
    at((l) => heading.test(l))
  );
}

/** A line written at the left of the block it's in, whatever the block's indent: C's preprocessor's, or a C++ class's label. */
const OUTDENT =
  /^\s*(?:#\s*(?:if|ifdef|ifndef|elif|else|endif|define|undef|include|pragma|region|endregion)\b|(?:public|protected|private)(?:\s+slots)?\s*:\s*(?:\/\/.*)?$)/;

/** Whether more braces open than close from one line to before another. */
const unclosed = (lines: string[], from: number, to: number) => {
  const text = lines.slice(from, to).join("\n");
  return text.split("{").length > text.split("}").length;
};

/**
 * The last line of the block a definition opens: lines indented deeper, and at its own indent closers, a type's `>` among them, or a
 * lone `{`. A line written at the left of its block (`OUTDENT`) is passed over while the block's braces are open.
 */
function end(lines: string[], at: number): number {
  let last = at;
  for (let j = at + 1; j < lines.length; j++) {
    const l = lines[j]!;
    if (!l.trim()) {
      continue;
    }
    if (
      indent(l) > indent(lines[at]!) ||
      (indent(l) === indent(lines[at]!) && /^\s*([)\]}>]|\{\s*$)/.test(l))
    ) {
      last = j;
    } else if (!(OUTDENT.test(l) && unclosed(lines, at, j))) {
      break;
    }
  }
  return last;
}

/**
 * Outside its type's block, the line that defines `name` as the type's member: one whose receiver or qualifier names the type, Go's
 * `func (j *Job) run(`, JavaScript's `Job.prototype.run =` or C++'s `void Job::run(`; or one inside Rust's `impl Job` or
 * `impl Trait for Job`.
 */
function member(
  lines: string[],
  type: string,
  name: string
): number | undefined {
  const [t, n] = [escapeRegExp(type), escapeRegExp(name)];
  const named = new RegExp(
    String.raw`^\s*(?:func\s*\(\s*(?:[\w$]+\s+)?\*?${t}(?:\[[^\]]*\])?\s*\)\s*${n}\s*\(|${t}\.prototype\.${n}\s*=|(?!.*;\s*$)(?:[\w$<>,*&:]+\s+)*[*&]*${t}(?:<[^>]*>)?::${n}\s*\()`
  );
  const impl = new RegExp(
    String.raw`^\s*${MOD}impl(?:<[^>]*>)?\s+(?:[\w$:<>, ']+?\s+for\s+)?${t}(?:<[^>]*>)?\s*(?:\{|where\b|$)`
  );
  for (let i = 0; i < lines.length; i++) {
    if (named.test(lines[i]!)) {
      return i;
    }
    // Each run of spaces as one: `impl` tries them every way they split, so a long run would hold up everything after it
    const at = impl.test(lines[i]!.replaceAll(/\s+/g, " "))
      ? find(lines, name, i + 1, end(lines, i) + 1)
      : undefined;
    if (at !== undefined) {
      return at;
    }
  }
  return undefined;
}

/** The texts last split, so a file whose symbols are found one by one is split once. */
const split = new Map<string, string[]>();
const linesOf = (text: string) => {
  let lines = split.get(text);
  if (!lines) {
    lines = text.split("\n");
    split.set(text, lines);
    if (split.size > 8) {
      split.delete(split.keys().next().value!);
    }
  }
  return lines;
};

/**
 * Where a symbol is defined in a file, as [first, last] line numbers from 1: `send`, or `Job.run` for `run` inside `Job`, else,
 * outside it, a `run` whose receiver or qualifier names `Job` (`member`), never another type's `run`.
 * A heuristic across languages: a definition opens on its keyword or its name, and its block runs while lines are indented deeper.
 */
export function symbolLines(
  text: string,
  symbol: string
): [number, number] | undefined {
  const lines = linesOf(text);
  let [from, to] = [0, lines.length];
  let at: number | undefined;
  let up: string | undefined;
  for (const part of symbol.split(".")) {
    at =
      find(lines, part, from, to) ??
      (up === undefined ? undefined : member(lines, up, part));
    if (at === undefined) {
      return undefined;
    }
    [from, to] = [at + 1, end(lines, at) + 1];
    up = part;
  }
  return [lead(lines, at!) + 1, end(lines, at!) + 1];
}

/** Whether a name is defined on that very line, counted from 1, whatever holds it: a function, a class's method, a local. */
export function definesAt(text: string, name: string, line: number): boolean {
  const lines = linesOf(text);
  const l = lines[line - 1];
  if (l === undefined || COMMENT.test(l)) {
    return false;
  }
  const { keyword, typed, member } = defines(escapeRegExp(name));
  return (
    keyword.test(l) ||
    typed.test(l) ||
    (member.test(l) && !calls(lines, line - 1))
  );
}

/** A line that closes a block and opens its next branch, as `} else {` or `} catch (e) {` does; a do's `} while` or an object's `} as const` only closes it. */
const BRANCH = /^\s*\}\s*(?:else|elseif|elsif|catch|finally)\b/;
/** What may stand before a statement on its line: the closers of the one before. */
const CLOSERS = /^[\s})\];,]*/;
/** A line of a comment, which may say the words of the code it's about. */
const COMMENT = /^\s*(?:\/\/|\/\*|\*\s|#\s|--\s)/;

/**
 * Where code's own words are, from one line to another, both in it and from 1: the lines of each statement, or block, that starts with
 * them, a block to where its next branch begins; with none that starts so, of each line of code that holds them. More than one is no
 * answer, and none is found inside a longer name. Spaces and line breaks don't count, as a formatter moves them.
 */
export function partLines(
  text: string,
  words: string,
  [from, to]: readonly [number, number]
): [number, number][] {
  const lines = linesOf(text);
  const want = words.replaceAll(/\s+/g, "");
  // The lines without their spaces, as one, and where each letter of it is from
  let flat = "";
  const line: number[] = [];
  const starts = new Set<number>();
  // Whether a letter touches the one before it, so that what's around a match is told from the line's own next word
  const joined = new Set<number>();
  for (let i = from - 1; i < Math.min(to, lines.length); i++) {
    const l = lines[i]!;
    starts.add(flat.length + CLOSERS.exec(l)![0].replaceAll(/\s+/g, "").length);
    for (let k = 0; k < l.length; k++) {
      if (!/\s/.test(l[k]!)) {
        if (k > 0 && !/\s/.test(l[k - 1]!)) {
          joined.add(flat.length);
        }
        flat += l[k]!;
        line.push(i);
      }
    }
  }
  const inName = (at: number) =>
    joined.has(at) && /[\w$]{2}/.test(flat.slice(at - 1, at + 1));
  const at: { i: number; start: boolean }[] = [];
  for (
    let k = want ? flat.indexOf(want) : -1;
    k !== -1;
    k = flat.indexOf(want, k + 1)
  ) {
    const start = starts.has(k);
    if (
      !inName(k) &&
      !inName(k + want.length) &&
      (start || !COMMENT.test(lines[line[k]!]!))
    ) {
      at.push({ i: line[k]!, start });
    }
  }
  const first = at.some((x) => x.start) ? at.filter((x) => x.start) : at;
  return [...new Set(first.map((x) => x.i))].map((i) => {
    const last = end(lines, i);
    const branch = lines.findIndex(
      (l, j) =>
        j > i && j <= last && indent(l) === indent(lines[i]!) && BRANCH.test(l)
    );
    return [i + 1, branch === -1 ? last + 1 : branch];
  });
}

/** A definition a file holds, as an outline lists it. */
export interface Definition {
  name: string;
  /** Its names from the outermost, as a code reference writes it: `run`, `Job.run`. */
  path: string;
  /** Its keyword (`function`, `class`, `def`…), else `method` or `field`. */
  kind: string;
  /** Its first and last line, from 1. */
  line: number;
  end: number;
  /** How many definitions it is inside. */
  depth: number;
}

const ANY = defines("([A-Za-z_$][\\w$]*)");
/** Keywords whose block holds members: a class and its kin. */
const CONTAINER =
  /^(?:class|interface|struct|enum|trait|impl|module|namespace|object|record)$/;

/**
 * Every definition a file holds, in order, as the rules `symbolLines` finds them by: at the top, what opens on a keyword or after
 * its type, and an assignment at a line's start; inside a class and its kin, its members too. A function's body is not read: its
 * locals aren't the file's. Each one's path finds it again with `symbolLines`.
 */
export function symbols(text: string): Definition[] {
  const lines = text.split("\n");
  const out: Definition[] = [];
  const walk = (from: number, to: number, up: string[]) => {
    for (let i = from; i < to; i++) {
      const l = lines[i]!;
      if (OUTDENT.test(l)) {
        continue;
      }
      const k = ANY.keyword.exec(l);
      const t = k ? undefined : ANY.typed.exec(l);
      const m =
        k || t
          ? undefined
          : up.length
            ? calls(lines, i)
              ? undefined
              : ANY.member.exec(l)
            : /^([A-Za-z_$][\w$]*)\s*(=)(?!=)/.exec(l);
      const name = k?.[2] ?? t?.[1] ?? m?.[1];
      if (!name) {
        continue;
      }
      const last = end(lines, i);
      out.push({
        name,
        path: [...up, name].join("."),
        kind: k
          ? k[1]!.replace("*", "")
          : t || m![2] === "(" || m![2] === "<"
            ? "method"
            : "field",
        line: lead(lines, i) + 1,
        end: last + 1,
        depth: up.length,
      });
      if (k && CONTAINER.test(k[1]!)) {
        walk(i + 1, last + 1, [...up, name]);
      }
      i = last;
    }
  };
  walk(0, lines.length, []);
  return out;
}
