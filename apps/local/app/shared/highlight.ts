import { useEffect, useRef, useState } from "preact/hooks";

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

/**
 * Signs that turn the order of the words around them, or draw nothing at all: with them, code reads as other than it runs. A joiner
 * after a letter of another script, or in an emoji, is a part of how that is written; after code's own, it hides. A BOM before one of prose's own marks is its (shared/chips.ts#INS_).
 */
const UNSEEN = String.raw`[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u206F\u3164\uFFA0\u{E0000}-\u{E01EF}]|\uFEFF(?![\uE001\uE003])|(?<![^\x00-\x7F])[\u200C\u200D]`;
const HOLDS = new RegExp(UNSEEN, "u");
const EACH = new RegExp(`<[^>]*>|${UNSEEN}`, "gu");
/** HTML with each such sign of its text said by its number, what it turns kept inside (shared/code.css); copied, the text is as it was. */
export const seen = (html: string) =>
  HOLDS.test(html)
    ? html.replaceAll(EACH, (x) =>
        x[0] === "<"
          ? x
          : `<span class="unseen" data-is="U+${x.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}">${x}</span>`
      )
    : html;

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
 * and a test no page: they color here, a chunk a task, with the grammars at hand (shared/shiki.ts).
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

/**
 * A block of code as every view of it shows it, held once however many show it (ADR-123): its lines, each plain until colored, the
 * colored ones put in a chunk at a time, in a new array each time so its views draw again; `n` of them colored; while it's colored,
 * who shows it.
 */
interface Block {
  lines: Tok[][];
  n: number;
  shows?: Set<(lines: Tok[][]) => void>;
  done?: true;
}
// The blocks asked for last, by their code, then their language: a block a card's changes and the lines around them all ask for is
// read, split and colored once; its code keys it as it is, never copied into a longer key. 500 at most, of 4 million characters in
// all, but always the last: a long file is another block at each edit an agent saves
const blocks = new Map<string, Map<string, Block>>();
const MOST = { blocks: 500, size: 4_000_000 };
let size = 0;

/** A block, plain, made the first time any view asks for it. */
function blockOf(lang: string, code: string): Block {
  let langs = blocks.get(code);
  if (langs) {
    // Asked for again: the newest
    blocks.delete(code);
  } else {
    langs = new Map();
    size += code.length;
    for (const old of blocks.keys()) {
      if (blocks.size < MOST.blocks && size <= MOST.size) {
        break;
      }
      blocks.delete(old);
      size -= old.length;
    }
  }
  blocks.set(code, langs);
  let b = langs.get(lang);
  if (!b) {
    langs.set(lang, (b = { lines: plain(code), n: 0 }));
  }
  return b;
}

/** Starts coloring a block: each chunk goes over its plain lines, and to whoever shows it; what it couldn't color stays plain. */
function begin(b: Block, lang: string, code: string, first: number) {
  const shows = new Set<(lines: Tok[][]) => void>();
  b.shows = shows;
  const each = (toks: Tok[][]) => {
    const lines = b.lines.slice();
    for (const t of toks) {
      lines[b.n++] = t;
    }
    b.lines = lines;
    for (const s of shows) {
      s(lines);
    }
  };
  (ask ??= colorer())(lang, code, first, each, () => {
    b.done = true;
    b.shows = undefined;
  });
}

// A long block's first chunk ends a screen past where the view opens, so what shows colors in tens of milliseconds
const SCREEN = 80;

/**
 * Colors a block by the language its path names, giving `show` its lines whole as their colors come: a chunk at a time, `first`
 * lines first, the rest plain until colored, the lines colored before kept, so a colored line never goes plain; a block colored
 * before, at once; plain text where no language fits. Every view of a block is given the same lines. Returns what stops the showing.
 */
export function color(
  path: string,
  code: string,
  show: (lines: Tok[][]) => void,
  first = SCREEN
): () => void {
  const lang = langOf(path);
  const b = blockOf(lang ?? "", code);
  if (!lang || b.done) {
    show(b.lines);
    return () => {};
  }
  if (!b.shows) {
    begin(b, lang, code, first);
  } else if (b.n) {
    show(b.lines);
  }
  const shows = b.shows!;
  shows.add(show);
  return () => shows.delete(show);
}

/**
 * A block's tokens: plain at once, colored as its colors come, a chunk of lines at a time, the first up to a screen past line
 * `at`; a block colored before, colored at once. Every view of a block shares its lines (a long file's card asks for it from each
 * change and each stretch between), and draws only the lines near its view, so a chunk redraws only those. What came is kept,
 * whatever the cache forgets. No block yet, as while its file is read: no lines.
 */
export function useTokens(
  path: string,
  code: string | undefined,
  at = 0
): Tok[][] {
  const lang = langOf(path) ?? "";
  const held = useRef<{ code: string; lang: string; lines: Tok[][] }>(
    undefined
  );
  const [, drew] = useState(0);
  if (
    code !== undefined &&
    (held.current?.code !== code || held.current.lang !== lang)
  ) {
    held.current = { code, lang, lines: blockOf(lang, code).lines };
  }
  useEffect(() => {
    if (code === undefined || !lang) {
      return;
    }
    const show = (lines: Tok[][]) => {
      if (held.current?.lines !== lines) {
        held.current = { code, lang, lines };
        drew((n) => n + 1);
      }
    };
    return color(path, code, show, at + SCREEN);
  }, [code, lang]);
  return code === undefined ? [] : held.current!.lines;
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
  out = seen(out);
  if (!marks.length) {
    painted.set(line, out);
  }
  return out;
}
