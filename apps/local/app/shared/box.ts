import { escapeRegExp } from "@treefy/core";

import type { Route } from "../store";
import { fuzzy } from "./util";

export { outlineOf } from "./outlineOf";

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
  | "projects"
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
  { scope: "projects", prefix: "projects:", label: "Projects" },
];

/** What a word names, alone or before a colon or a space: pr or prs, branch or branches, commit or commits, project, repo and theirs. */
export const kindIn = (word: string) =>
  /^prs?$/i.test(word)
    ? "pr"
    : /^branch(es)?$/i.test(word)
      ? "branch"
      : /^commits?$/i.test(word)
        ? "commit"
        : /^(projects?|repos?)$/i.test(word)
          ? "project"
          : undefined;
/** The scope that lists a kind, and back. */
const KIND_SCOPE = {
  pr: "prs",
  branch: "branches",
  commit: "commits",
  project: "projects",
} as const;
export const SCOPE_KIND: Partial<Record<Scope, keyof typeof KIND_SCOPE>> = {
  prs: "pr",
  branches: "branch",
  commits: "commit",
  projects: "project",
};

/**
 * A query read by its prefix: `>` commands, `@` symbols in the open file, `#` symbols anywhere, `:` a line, `?` the prefixes, a
 * number a PR; `prs:`, `branches:`, `commits:` or `projects:` (or `pr:`, `pr `, `repos:` and the like) that kind by name; `contents:` or
 * `message:` anywhere in it, a history search.
 */
export function read(q: string): { scope: Scope; text: string } {
  const s = q.trim();
  const at = SCOPES.find((x) => x.prefix && s.startsWith(x.prefix));
  if (at) {
    return { scope: at.scope, text: s.slice(at.prefix.length).trim() };
  }
  // pr:, pr and a space, branch:, commit:, repo:: that kind by name; the word alone stays everything's, which lists that kind first
  const word = /^(\w+)(?::\s*|\s+)(.*)$/s.exec(s);
  const kind = word && kindIn(word[1]!);
  if (kind) {
    return { scope: KIND_SCOPE[kind], text: word[2]!.trim() };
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

/**
 * An item as its words find it: its label, the hint its row shows beside it, and what else it's found by, by what that is; of many of
 * one kind, as a PR's files, one a line.
 */
export interface Found {
  label: string;
  hint?: string;
  also?: readonly (readonly [what: string, text: string])[];
}

const wordsOf = (q: string) => q.toLowerCase().split(/\s+/).filter(Boolean);
const holds = (text: string | undefined, word: string) =>
  !!text?.toLowerCase().includes(word);

/**
 * How well `front#173` names a PR said as `book-gurus-front #173`: its repo by some of its letters in order, its number by how it
 * starts, whole before in part; none where either is another's.
 */
function refIn(word: string, ref: string) {
  const [, repo, n] = /^(.+)#(\d*)$/.exec(word) ?? [];
  const [, name, number] = /^(.+) #(\d+)$/.exec(ref) ?? [];
  if (!repo || !name || !number?.startsWith(n!)) {
    return undefined;
  }
  const by = fuzzy(repo, name);
  return by && 1000 + by.score + (n === number ? 500 : 0);
}

/**
 * Whether every word of a query is in an item, in any order and in part: in its label, else in what else it's found by. How well, a
 * label's words before the rest, a file of it last; and its row's hint, which says what found it when neither the label nor the hint
 * shows that: `author sam-lee`, `file src/bells.ts`. A repo and a number, `front#173`, is that PR's, before anything that only holds
 * the word.
 */
export function wordsIn(q: string, { label, hint, also = [] }: Found) {
  let score = 0;
  const why = new Set<string>();
  const words = wordsOf(q);
  for (const w of words) {
    const refs = also.flatMap(([what, text]) =>
      what === "PR" ? (refIn(w, text) ?? []) : []
    );
    if (refs.length) {
      score += Math.max(...refs);
      continue;
    }
    if (holds(label, w)) {
      score += fuzzy(w, label)!.score;
      continue;
    }
    const by = also.filter(([, text]) => holds(text, w));
    if (!by.length) {
      return undefined;
    }
    const [what, text] = by[0]!;
    score += what === "file" ? 100 : 500;
    if (!by.some(([, t]) => holds(hint, t.toLowerCase()))) {
      why.add(`${what} ${text.split("\n").find((line) => holds(line, w))}`);
    }
  }
  return {
    score: score / (words.length || 1),
    hint: why.size ? [...why].join(" · ") : hint,
  };
}

/** Where a query's words are in a text, each letter's place, in order: what a row marks. */
export const placesOf = (q: string, text: string) => {
  const s = text.toLowerCase();
  const at = wordsOf(q).flatMap((w) =>
    s.includes(w) ? [...w].map((_, i) => s.indexOf(w) + i) : []
  );
  return [...new Set(at)].sort((a, b) => a - b);
};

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
      s.regex ? s.pattern : escapeRegExp(s.pattern),
      s.case ? "gu" : "giu"
    );
  } catch {
    return undefined;
  }
}
