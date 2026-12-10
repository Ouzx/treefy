import type { Route } from "../store";

export { outlineOf } from "./outline";

/** What the box searches, by the prefix its query starts with. */
export type Scope =
  | "all"
  | "commands"
  | "file"
  | "symbols"
  | "line"
  | "history"
  | "pr"
  | "prs"
  | "branches"
  | "commits"
  | "help";

/** The scopes Tab cycles, in its order, each with its prefix. */
export const SCOPES: { scope: Scope; prefix: string; label: string }[] = [
  { scope: "all", prefix: "", label: "Everything" },
  { scope: "commands", prefix: ">", label: "Commands" },
  { scope: "file", prefix: "@", label: "In this file" },
  { scope: "symbols", prefix: "#", label: "Symbols" },
  { scope: "line", prefix: ":", label: "Line" },
  { scope: "history", prefix: "contents:", label: "History" },
  { scope: "prs", prefix: "prs:", label: "PRs" },
  { scope: "branches", prefix: "branches:", label: "Branches" },
  { scope: "commits", prefix: "commits:", label: "Commits" },
];

/** The kinds of change a word names first, alone or with a colon or a space: pr, prs; branch, branches; commit, commits. */
const KINDS = /^(prs?|branch(?:es)?|commits?)(?::\s*|\s+|$)/i;
/** The scope a kind's word asks for. */
export const kindOf = (word: string) =>
  ({ p: "prs", b: "branches", c: "commits" })[
    word[0]!.toLowerCase() as "p" | "b" | "c"
  ] as "prs" | "branches" | "commits";

/**
 * A query read by its prefix: `>` commands, `@` symbols in the open file, `#` symbols anywhere, `:` a line, `?` the prefixes, a
 * number a PR; `prs:`, `branches:` or `commits:` (or `pr:`, `pr ` and the like) that kind of change by name; `contents:` or
 * `message:` anywhere in it, a history search.
 */
export function read(q: string): { scope: Scope; text: string } {
  const s = q.trim();
  const at = SCOPES.find((x) => x.prefix && s.startsWith(x.prefix));
  if (at) {
    return { scope: at.scope, text: s.slice(at.prefix.length).trim() };
  }
  // pr:, pr and a space, branch:, commit:: that kind's changes by name; the word alone stays everything's, which lists them first
  const kind = KINDS.exec(s);
  if (kind && s.length > kind[1]!.length) {
    return { scope: kindOf(kind[1]!), text: s.slice(kind[0].length).trim() };
  }
  if (/(^|\s)(contents|message):/.test(s)) {
    return { scope: "history", text: s };
  }
  if (s.startsWith("?")) {
    return { scope: "help", text: "" };
  }
  return { scope: /^\d+$/.test(s) ? "pr" : "all", text: s };
}

/** A history search, as Sublime Merge writes it: `contents:` what lines added or removed held, `message:`, `path:`; each runs to the next. */
export function historyOf(q: string): {
  contents?: string;
  message?: string;
  paths: string[];
} {
  const out: { contents?: string; message?: string; paths: string[] } = {
    paths: [],
  };
  const parts = q.split(/(?:^|\s+)(contents|message|path):/);
  for (let i = 1; i < parts.length; i += 2) {
    const value = parts[i + 1]!.trim();
    if (!value) {
      continue;
    }
    if (parts[i] === "path") {
      out.paths.push(...value.split(/\s+/));
    } else {
      out[parts[i] as "contents" | "message"] = value;
    }
  }
  return out;
}

/** The query with the next scope's prefix in place of its own, or the one before: what was typed stays. */
export function cycle(q: string, back = false) {
  const { scope, text } = read(q);
  const i = Math.max(
    0,
    SCOPES.findIndex((x) => x.scope === scope)
  );
  return (
    SCOPES[(i + (back ? SCOPES.length - 1 : 1)) % SCOPES.length]!.prefix + text
  );
}

/** A place or a command the box opened, kept for next time: a place by its route, a command by its label. */
export interface Recent {
  group: string;
  label: string;
  hint?: string;
  route?: Route;
  /** The file a place opens, for its icon. */
  path?: string;
}

/** The recents with one more: the newest first, each once, at most `max`. */
export const remember = (list: Recent[], r: Recent, max = 8) =>
  [
    r,
    ...list.filter(
      (x) => x.group !== r.group || x.label !== r.label || x.hint !== r.hint
    ),
  ].slice(0, max);

/** A code search, as GitHub's syntax writes it: the words to find as written, or a /regex/; path: for where; symbol: for a definition. */
export interface Search {
  pattern?: string;
  regex: boolean;
  /** Upper and lower case told apart: when the pattern holds a capital, as VS Code's smart case. */
  case: boolean;
  paths: string[];
  symbol?: string;
}

export function search(q: string): Search {
  const paths: string[] = [];
  let symbol: string | undefined;
  const rest = q
    .replaceAll(
      /(?:^|\s)(path|symbol):(\S+)/g,
      (_, key: string, v: string) => (
        key === "path" ? paths.push(v) : (symbol = v),
        " "
      )
    )
    .trim();
  const re = /^\/(.+)\/$/.exec(rest);
  const pattern = re ? re[1]! : rest;
  return {
    ...(pattern && !symbol && { pattern }),
    ...(symbol && { symbol }),
    regex: !!re,
    case: /\p{Lu}/u.test(pattern),
    paths,
  };
}

/** What a search finds, to mark in a line: its words, or its regex as JavaScript reads it; undefined when it can't read it. */
export function finder(s: Search): RegExp | undefined {
  if (!s.pattern) {
    return undefined;
  }
  try {
    return new RegExp(
      s.regex ? s.pattern : s.pattern.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&"),
      s.case ? "gu" : "giu"
    );
  } catch {
    return undefined;
  }
}
