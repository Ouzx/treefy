/**
 * Code colored on the server in GitHub's colors, as the app's Shiki theme shows it: keywords, functions, strings, numbers, comments
 * and types, by the language its file's extension names (TypeScript, Go, Python, Rust; a tree doc's Markdown has no keywords). Enough for the page's short made-up
 * snippets; Shiki itself writes inline styles, which the hashed CSP refuses.
 */
export interface Token {
  /** tk-k keyword, tk-f function, tk-s string, tk-n number, tk-c comment, tk-t type; none for the rest. */
  cls?: string;
  text: string;
}

const TS = [
  "as",
  "async",
  "await",
  "boolean",
  "const",
  "else",
  "export",
  "false",
  "for",
  "from",
  "function",
  "if",
  "import",
  "interface",
  "let",
  "new",
  "null",
  "number",
  "of",
  "return",
  "string",
  "throw",
  "true",
  "type",
  "undefined",
  "void",
];
const GO = [
  "bool",
  "case",
  "const",
  "defer",
  "else",
  "error",
  "for",
  "func",
  "go",
  "if",
  "import",
  "int",
  "int64",
  "nil",
  "package",
  "range",
  "return",
  "string",
  "struct",
  "switch",
  "type",
  "var",
];
const PYTHON = [
  "and",
  "as",
  "assert",
  "class",
  "def",
  "elif",
  "else",
  "except",
  "False",
  "for",
  "from",
  "if",
  "import",
  "in",
  "is",
  "None",
  "not",
  "or",
  "raise",
  "return",
  "True",
  "try",
  "with",
];
const RUST = [
  "as",
  "else",
  "enum",
  "fn",
  "for",
  "if",
  "impl",
  "let",
  "match",
  "mut",
  "pub",
  "return",
  "Self",
  "self",
  "struct",
  "use",
];
/** A language's keywords, and whether a # starts its comments (else //), by its file's extension. */
interface Lang {
  words: Set<string>;
  hash?: true;
}
const LANGS: Record<string, Lang> = {
  go: { words: new Set(GO) },
  md: { words: new Set() },
  py: { hash: true, words: new Set(PYTHON) },
  rs: { words: new Set(RUST) },
};
const TYPESCRIPT: Lang = { words: new Set(TS) };

const REST =
  /(?<string>"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|(?<number>\b\d[\d_]*(?:\.\d+)?\b)|(?<word>[A-Za-z_$][\w$]*)|(?<other>\s+|.)/u;
/** A line's tokens, a comment led by // or, in Python, by #. */
const SLASHES = new RegExp(
  String.raw`(?<comment>\/\/.*$)|${REST.source}`,
  "gu"
);
const HASH = new RegExp(String.raw`(?<comment>#.*$)|${REST.source}`, "gu");

/** A token's class: what it is, then what follows it (a call, a type position). */
const classOf = (
  groups: Record<string, string | undefined>,
  after: string,
  words: Set<string>
): string | undefined => {
  const { comment, string, number, word } = groups;
  if (comment) {
    return "tk-c";
  }
  if (string) {
    return "tk-s";
  }
  if (number) {
    return "tk-n";
  }
  if (!word) {
    return undefined;
  }
  if (words.has(word)) {
    return "tk-k";
  }
  if (after.startsWith("(")) {
    return "tk-f";
  }
  return /^[A-Z]/u.test(word) && /^\s*[<>,)\]|;=]/u.test(after)
    ? "tk-t"
    : undefined;
};

/** One line of code as colored tokens, in the language of the file at `path` (TypeScript when it names none of the others). */
export const highlight = (line: string, path = ""): Token[] => {
  const { words, hash } = LANGS[path.split(".").at(-1) ?? ""] ?? TYPESCRIPT;
  const out: Token[] = [];
  for (const match of line.matchAll(hash ? HASH : SLASHES)) {
    const [text] = match;
    const cls = classOf(
      match.groups ?? {},
      line.slice((match.index ?? 0) + text.length),
      words
    );
    const last = out.at(-1);
    if (!cls && last && !last.cls) {
      last.text += text;
    } else {
      out.push(cls ? { cls, text } : { text });
    }
  }
  return out;
};
