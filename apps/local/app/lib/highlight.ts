import { useEffect, useMemo, useRef, useState } from "preact/hooks";

import type { Range } from "./words";

// JavaScript's grammar reads JSX too, and HTML's brings it along
export const EXT: Record<string, string> = {
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "tsx",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "javascript",
  json: "json",
  md: "markdown",
  sh: "shellscript",
  bash: "shellscript",
  zsh: "shellscript",
  css: "css",
  html: "html",
  xml: "xml",
  svg: "xml",
  yml: "yaml",
  yaml: "yaml",
  toml: "toml",
  rs: "rust",
  py: "python",
  go: "go",
  cs: "csharp",
  sql: "sql",
};

export const escape = (s: string) =>
  s.replaceAll(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!
  );

/** The language a path's extension names, if one is colored. */
export const langOf = (path: string) =>
  EXT[/\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase() ?? ""];

/** A token: its text, and its style: a color for both themes, which the page's color-scheme picks. */
export type Tok = { text: string; style?: string };

const plain = (code: string): Tok[][] =>
  code.split("\n").map((text) => [{ text }]);

/** Colors a block of a language a chunk of lines at a time, each chunk to `each`, then says it's `done`. */
type Colorer = (
  lang: string,
  code: string,
  first: number,
  each: (toks: Tok[][]) => void,
  done: () => void
) => void;

/**
 * Where code is colored: in a worker, so no long file holds up a scroll or a key. A snapshot page has no server to start one from,
 * and a test no page: they color here, a chunk a task, with the grammars at hand (lib/shiki.ts).
 */
function colorer(): Colorer {
  if (typeof window === "undefined" || window.TREEFY_SNAPSHOT) {
    return (lang, code, first, each, done) =>
      void import("./shiki")
        .then((s) => s.highlight(lang, code, each, first))
        .catch(() => false)
        .finally(done);
  }
  const worker = new Worker(import.meta.env.DEV ? "/worker.ts" : "/worker.js", {
    type: "module",
  });
  const asked = new Map<
    number,
    { each: (toks: Tok[][]) => void; done: () => void }
  >();
  let ids = 0;
  worker.onmessage = ({
    data,
  }: MessageEvent<{ id: number; toks?: Tok[][]; done?: true }>) => {
    const a = asked.get(data.id);
    if (data.toks) {
      a?.each(data.toks);
    }
    if (data.done) {
      (asked.delete(data.id), a?.done());
    }
  };
  return (lang, code, first, each, done) => {
    asked.set(++ids, { each, done });
    worker.postMessage({ id: ids, lang, code, first });
  };
}

let ask: Colorer | undefined;
// The newest 500 blocks colored, and the ones being colored, so a block asked for twice is colored once
const cache = new Map<string, Tok[][]>();
type Run = {
  lines: Tok[][];
  shows: Set<(toks: Tok[][]) => void>;
  big: boolean;
};
const runs = new Map<string, Run>();
const keyOf = (path: string, code: string) =>
  `${langOf(path) ?? ""}\u0000${code}`;

/**
 * A block this many lines long or longer draws plain at once and takes its colors once, whole, when they are all done: drawn again
 * a chunk at a time, it lays out every one of its lines each time.
 */
export const BIG = 1000;

/** Starts coloring a block: each chunk adds to its lines and goes to whoever shows it, a big block's only once done; then it's kept whole. */
function begin(key: string, lang: string, code: string, first: number): Run {
  const all = code.split("\n");
  const run: Run = { lines: [], shows: new Set(), big: all.length >= BIG };
  runs.set(key, run);
  const tell = () => {
    for (const s of run.shows) {
      s(run.lines);
    }
  };
  const each = (toks: Tok[][]) => {
    run.lines = run.lines.concat(toks);
    if (!run.big) {
      tell();
    }
  };
  (ask ??= colorer())(lang, code, first, each, () => {
    runs.delete(key);
    // What it couldn't color stays plain
    const rest = all.slice(run.lines.length);
    if (rest.length) {
      run.lines = run.lines.concat(rest.map((text) => [{ text }]));
    }
    if (rest.length || run.big) {
      tell();
    }
    if (cache.size >= 500) {
      cache.delete(cache.keys().next().value!);
    }
    cache.set(key, run.lines);
  });
  return run;
}

// A long block's first chunk ends a screen past where the view opens, so what shows colors in tens of milliseconds
const SCREEN = 80;

/**
 * Colors a block by the language its path names, giving `show` its colored lines as they come: a chunk at a time, `first` lines
 * first, each time with the lines before kept, so a colored line never goes plain; a block of BIG lines or more once, whole, when
 * done; a block colored before, whole at once; plain text where no language fits. Returns what stops the showing.
 */
export function color(
  path: string,
  code: string,
  show: (toks: Tok[][]) => void,
  first = SCREEN
): () => void {
  const key = keyOf(path, code);
  const lang = langOf(path);
  const whole = cache.get(key);
  if (whole || !lang) {
    show(whole ?? plain(code));
    return () => {};
  }
  const run = runs.get(key) ?? begin(key, lang, code, first);
  if (run.lines.length && !run.big) {
    show(run.lines);
  }
  run.shows.add(show);
  return () => run.shows.delete(show);
}

/**
 * A block's tokens: plain at once, colored as its colors come, a chunk of lines at a time, the first up to a screen past line
 * `at`. A block colored before draws colored at once; a block of BIG lines or more draws plain first, even then, and takes its
 * colors once, whole, in a render of their own. What came is kept, whatever the cache forgets.
 */
export function useTokens(path: string, code: string, at = 0): Tok[][] {
  const key = keyOf(path, code);
  const flat = useMemo(() => plain(code), [code]);
  const held = useRef<{ key: string; toks: Tok[][] }>(undefined);
  const [, drew] = useState(0);
  const known = cache.get(key);
  if (known && (flat.length < BIG || held.current?.key === key)) {
    held.current = { key, toks: known };
  }
  useEffect(() => {
    if (!langOf(path) || held.current?.key === key) {
      return;
    }
    const show = (toks: Tok[][]) => {
      held.current = {
        key,
        toks:
          toks.length < flat.length
            ? toks.concat(flat.slice(toks.length))
            : toks,
      };
      drew((n) => n + 1);
    };
    return color(path, code, show, at + SCREEN);
  }, [key]);
  return held.current?.key === key ? held.current.toks : flat;
}

/** Starts the highlighter once the page is idle, with the commonest grammars, so the first file opened colors at once. */
export function warm() {
  const sample = `import { a, type B } from './b'\nexport interface C<T> { d?: T[]; e: Record<string, number> }\n/** f */\nexport async function g(h: string, i = 1): Promise<void> {\n  const j = \`\${h}-\${i}\` // k\n  if (!/^x+$/i.test(j)) throw new Error('l')\n  for (const [m, n] of Object.entries({ o: 2 })) await p?.(m, n ?? 0)\n}\nconst q = (r: number) => <div class="s">{r > 2 ? 't' : null}</div>\nexport default class U extends V implements W { #x = 0; get y() { return this.#x } }\n`;
  for (const path of ["a.ts", "a.tsx"]) {
    color(path, sample, () => {});
  }
}

// A line's HTML unmarked, by its tokens: a long file drawn again as its colors come draws only the lines newly colored
const painted = new WeakMap<readonly Tok[], string>();

/** A line of tokens as HTML, the ranges given marked as changed words. */
export function paint(
  line: readonly Tok[],
  marks: readonly Range[] = []
): string {
  if (!marks.length && painted.has(line)) {
    return painted.get(line)!;
  }
  let at = 0;
  let out = "";
  for (const t of line) {
    const end = at + t.text.length;
    const cuts = [
      ...new Set([at, end, ...marks.flat().filter((x) => x > at && x < end)]),
    ].sort((p, q) => p - q);
    for (let k = 0; k < cuts.length - 1; k++) {
      const [x, y] = [cuts[k]!, cuts[k + 1]!];
      const hit = marks.some(([a, b]) => x >= a && y <= b);
      const text = escape(t.text.slice(x - at, y - at));
      out +=
        t.style || hit
          ? `<span${t.style ? ` style="${t.style}"` : ""}${hit ? ' class="wd"' : ""}>${text}</span>`
          : text;
    }
    at = end;
  }
  if (!marks.length) {
    painted.set(line, out);
  }
  return out;
}
