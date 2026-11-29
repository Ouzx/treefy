/**
 * TypeScript colored on the server in GitHub's colors, as the app's Shiki theme shows it: keywords, functions, strings, numbers,
 * comments and types. Enough for the page's short made-up snippets; Shiki itself writes inline styles, which the hashed CSP refuses.
 */
export interface Token {
  /** tk-k keyword, tk-f function, tk-s string, tk-n number, tk-c comment, tk-t type; none for the rest. */
  cls?: string;
  text: string;
}

const KEYWORDS = new Set([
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
]);

const TOKEN =
  /(?<comment>\/\/.*$)|(?<string>"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|(?<number>\b\d[\d_]*(?:\.\d+)?\b)|(?<word>[A-Za-z_$][\w$]*)|(?<other>\s+|.)/gu;

/** A token's class: what it is, then what follows it (a call, a type position). */
const classOf = (
  groups: Record<string, string | undefined>,
  after: string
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
  if (KEYWORDS.has(word)) {
    return "tk-k";
  }
  if (after.startsWith("(")) {
    return "tk-f";
  }
  return /^[A-Z]/u.test(word) && /^\s*[<>,)\]|;=]/u.test(after)
    ? "tk-t"
    : undefined;
};

/** One line of code as colored tokens. */
export const highlight = (line: string): Token[] => {
  const out: Token[] = [];
  for (const match of line.matchAll(TOKEN)) {
    const [text] = match;
    const cls = classOf(
      match.groups ?? {},
      line.slice((match.index ?? 0) + text.length)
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
