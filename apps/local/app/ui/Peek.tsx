import { effect } from "@preact/signals";
import { render } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";

import { escape, paint, useTokens } from "../lib/highlight";
import { hit } from "../lib/keys";
import { runsOf } from "../lib/lines";
import { plural, splitPath } from "../lib/util";
import { fileNow, go, name, readFile, route, src } from "../store";
import type { Def, Hit, Side } from "../types";
import { pushLayer, scrollerOf, Seg, tip } from "./bits";
import { External, PathIcon, X } from "./icons";
import { typing } from "./Review";

/** What a peek was asked: a name's definitions or its uses, from a line of a file, in the working tree or on a side of a review. */
export interface Ask {
  word: string;
  path: string;
  line?: number;
  at?: { entry: string; side: Side };
  mode: "defs" | "uses";
}

const WORD = /[\p{L}\p{N}_$]/u;

/** The name of code around a place in a line's text, read across the spans that color it: the word, its range, and its row. */
function wordIn(
  node: Node,
  offset: number
): { word: string; range: Range; row: HTMLElement } | undefined {
  const code = node.parentElement?.closest<HTMLElement>(".src");
  const row = code?.closest<HTMLElement>(".fl, .cl, .pk-l");
  if (node.nodeType !== Node.TEXT_NODE || !code || !row) {
    return undefined;
  }
  const texts: Text[] = [];
  const walk = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
  let at = -1;
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (n === node) {
      at = texts.reduce((sum, t) => sum + t.length, 0) + offset;
    }
    texts.push(n as Text);
  }
  const line = code.textContent ?? "";
  let [a, b] = [at, at];
  while (a > 0 && WORD.test(line[a - 1]!)) {
    a--;
  }
  while (b < line.length && WORD.test(line[b]!)) {
    b++;
  }
  const word = line.slice(a, b);
  if (at < 0 || !/^[\p{L}_$]/u.test(word)) {
    return undefined;
  }
  const point = (i: number): [Text, number] => {
    let p = 0;
    for (const t of texts) {
      if (i < p + t.length || t === texts.at(-1)) {
        return [t, Math.min(i - p, t.length)];
      }
      p += t.length;
    }
    return [texts[0]!, 0];
  };
  const range = document.createRange();
  range.setStart(...point(a));
  range.setEnd(...point(b));
  return { word, range, row };
}

/** The name of code under a point of the page, if it is over a line of code. */
function wordAt(x: number, y: number) {
  if ("caretPositionFromPoint" in document) {
    const p = document.caretPositionFromPoint(x, y);
    return p ? wordIn(p.offsetNode, p.offset) : undefined;
  }
  const r = (
    document as Document & {
      caretRangeFromPoint?: (x: number, y: number) => Range | null;
    }
  ).caretRangeFromPoint?.(x, y);
  return r ? wordIn(r.startContainer, r.startOffset) : undefined;
}

let peeked: { box: HTMLElement; ask: Ask; off: () => void } | undefined;

/** Where a row of code is: its file and line, and the side of the review it's on; a change's removed line is on its base. */
function placeOf(row: HTMLElement): Omit<Ask, "word" | "mode"> | undefined {
  const line = Number(row.dataset.line) || undefined;
  if (row.classList.contains("pk-l")) {
    const box = row.closest<HTMLElement>(".pk-code");
    return box?.dataset.path
      ? { path: box.dataset.path, line, at: peeked?.ask.at }
      : undefined;
  }
  if (row.classList.contains("fl")) {
    const body = row.closest<HTMLElement>(".vbody");
    const file = (JSON.parse(body?.dataset.at ?? "{}") as { file?: string })
      .file;
    const entry = body?.dataset.entry;
    return file
      ? {
          path: file,
          line,
          at: entry ? { entry, side: body.dataset.side as Side } : undefined,
        }
      : undefined;
  }
  const file = (
    JSON.parse(
      row.closest<HTMLElement>(".chg[data-at]")?.dataset.at ?? "{}"
    ) as { file?: string }
  ).file;
  const entry = route.value.entry;
  return file
    ? {
        path: file,
        line,
        at: entry
          ? { entry, side: row.classList.contains("del") ? "base" : "head" }
          : undefined,
      }
    : undefined;
}

/** The name of code under a point of the page where a peek opens, as a Ctrl+click there would read it; our right-click menu offers it. */
export function peekableAt(x: number, y: number) {
  const w = wordAt(x, y);
  const place = w && placeOf(w.row);
  return w && place ? { word: w.word, row: w.row, place } : undefined;
}

/** Opens the peek a Ctrl+click on that name opens: where it is defined, or its uses when asked from its definition. */
export const peekWord = (w: NonNullable<ReturnType<typeof peekableAt>>) =>
  openPeek(w.row, { word: w.word, mode: "defs", ...w.place });

/** Closes the peek open, if any, after a short fold. */
export function closePeek() {
  const p = peeked;
  if (!p) {
    return;
  }
  peeked = undefined;
  p.off();
  p.box.classList.add("out");
  setTimeout(() => {
    render(null, p.box);
    p.box.remove();
  }, 140);
}
// A move elsewhere closes it: the line it hangs under may be gone
effect(() => void (route.value, closePeek()));

/** Opens a peek under a row of code, in the row itself, so the view keeps its place; asked inside a peek, that peek shows the new name. */
function openPeek(row: HTMLElement, ask: Ask) {
  if (peeked?.box.contains(row)) {
    peeked.ask = ask;
    render(
      <Peek key={`${ask.word}\0${ask.path}\0${ask.mode}`} ask={ask} />,
      peeked.box
    );
    return;
  }
  closePeek();
  const box = document.createElement("div");
  box.className = "pk-host";
  // As wide as the code's view, whatever the line's length, and held at its left edge as the line scrolls
  box.style.setProperty(
    "--pk-w",
    `${Math.max(280, row.closest<HTMLElement>(".lines, .vbody")?.clientWidth ?? 640)}px`
  );
  row.append(box);
  // A layer: Esc closes it when it's on top
  peeked = { box, ask, off: pushLayer({ close: closePeek }) };
  render(<Peek ask={ask} />, box);
}

/**
 * Definitions and uses the cheap way, in any code view (Files, a change's lines, a peek): Ctrl or Cmd and a click, or F12, on a
 * name opens a peek under its line with where it is defined; Shift+F12, or Shift with the click, lists its uses; Esc closes it.
 * Holding Ctrl or Cmd underlines the name under the pointer.
 */
export function PeekKeys() {
  useEffect(() => {
    let last: { x: number; y: number } | undefined;
    const hl =
      typeof Highlight === "undefined" || !("highlights" in CSS)
        ? undefined
        : CSS.highlights;
    const lit = (r?: Range) =>
      r ? hl?.set("treefy-name", new Highlight(r)) : hl?.delete("treefy-name");
    const ready = (on: boolean) =>
      document.documentElement.classList.toggle("pk-ready", on);
    const ask = (w: ReturnType<typeof wordIn>, mode: Ask["mode"]) => {
      const place = w && placeOf(w.row);
      if (!w || !place) {
        return false;
      }
      openPeek(w.row, { word: w.word, mode, ...place });
      return true;
    };
    const move = (e: PointerEvent) => {
      last = { x: e.clientX, y: e.clientY };
      const on = e.ctrlKey || e.metaKey;
      ready(on);
      lit(on ? wordAt(e.clientX, e.clientY)?.range : undefined);
    };
    const click = (e: MouseEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.button === 0 &&
        ask(wordAt(e.clientX, e.clientY), e.shiftKey ? "uses" : "defs")
      ) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const down = (e: KeyboardEvent) => {
      if (e.key === "Control" || e.key === "Meta") {
        ready(true);
        if (last) {
          lit(wordAt(last.x, last.y)?.range);
        }
      } else if ((hit(e, "peek") || hit(e, "uses")) && !typing(e)) {
        // The word picked, else the one under the pointer
        const s = getSelection();
        const w =
          s && !s.isCollapsed && s.anchorNode
            ? wordIn(s.anchorNode, s.anchorOffset)
            : last && wordAt(last.x, last.y);
        if (ask(w, e.shiftKey ? "uses" : "defs")) {
          e.preventDefault();
        }
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === "Control" || e.key === "Meta") {
        (ready(false), lit());
      }
    };
    const away = () => (ready(false), lit());
    addEventListener("pointermove", move, { passive: true });
    addEventListener("click", click, true);
    addEventListener("keydown", down, true);
    addEventListener("keyup", up);
    addEventListener("blur", away);
    return () => {
      removeEventListener("pointermove", move);
      removeEventListener("click", click, true);
      removeEventListener("keydown", down, true);
      removeEventListener("keyup", up);
      removeEventListener("blur", away);
    };
  }, []);
  return null;
}

/** A line of text as HTML, with what was searched for marked; its indent left out, and a long one starting a little before its first mark. */
export function marked(text: string, find: RegExp) {
  let t = text.trimStart();
  const i = t.search(find);
  if (i > 48) {
    t = `…${t.slice(i - 32)}`;
  }
  let out = "";
  let at = 0;
  for (const m of t.matchAll(find)) {
    if (!m[0]) {
      continue;
    }
    out += `${escape(t.slice(at, m.index))}<mark>${escape(m[0])}</mark>`;
    at = m.index + m[0].length;
  }
  return out + escape(t.slice(at));
}

/** Opens a file in Files at a line, on the side of the review the peek was asked from. */
const openAt = (file: string, line: number, ask: Ask) =>
  go({
    view: "files",
    file,
    line,
    symbol: undefined,
    entry: ask.at?.entry,
    side: ask.at?.side,
  });

/** A double click on a line opens it there; one with Ctrl or Cmd is two peeks, not a move. */
const twice = (file: string, line: number, ask: Ask) => (e: MouseEvent) =>
  e.ctrlKey || e.metaKey ? undefined : openAt(file, line, ask);

/** A name of code as a whole word, wherever it stands. */
const asWord = (word: string) =>
  new RegExp(
    `(?<![\\p{L}\\p{N}_$])${word.replaceAll("$", "\\$")}(?![\\p{L}\\p{N}_$])`,
    "gu"
  );

/** A name's definitions or its uses, under the line it was asked from: matched by name, as git grep and the core's finder read them. */
function Peek({ ask }: { ask: Ask }) {
  const [mode, setMode] = useState(ask.mode);
  const [defs, setDefs] = useState<{ defs: Def[]; cut: boolean } | string>();
  const [uses, setUses] = useState<{ hits: Hit[]; cut: boolean } | string>();
  const [own, setOwn] = useState(false);
  const s = src.value;
  const why = (e: unknown) => (e instanceof Error ? e.message : String(e));
  const serverOnly =
    "This needs the local server, treefy app: a snapshot page holds no search.";
  useEffect(() => {
    if (mode !== "defs" || defs !== undefined) {
      return;
    }
    if (!s.definitions) {
      return setDefs(serverOnly);
    }
    s.definitions(name.value, ask.word, ask.path, ask.at).then(
      (d) => {
        // Asked from the line that defines it: where it's used says more
        if (
          d.defs.length === 1 &&
          d.defs[0]!.path === ask.path &&
          d.defs[0]!.lines[0] === ask.line
        ) {
          (setOwn(true), setMode("uses"));
        }
        setDefs(d);
      },
      (e) => setDefs(why(e))
    );
  }, [mode]);
  useEffect(() => {
    if (mode !== "uses" || uses !== undefined) {
      return;
    }
    if (!s.grep) {
      return setUses(serverOnly);
    }
    s.grep(
      name.value,
      { pattern: ask.word, word: true, case: true },
      ask.at
    ).then(setUses, (e) => setUses(why(e)));
  }, [mode]);
  const got = mode === "defs" ? defs : uses;
  const count =
    typeof got === "object"
      ? ("defs" in got
          ? plural(got.defs.length, "definition")
          : `${plural(got.hits.length, "use")} in ${plural(new Set(got.hits.map((h) => h.path)).size, "file")}`) +
        (got.cut ? "+" : "")
      : "";
  return (
    <div
      class="pk"
      role="dialog"
      aria-label={`${mode === "defs" ? "Where" : "Uses of"} ${ask.word}`}
    >
      <div class="pk-h">
        <code class="pk-w">{ask.word}</code>
        <Seg
          value={mode}
          onChange={setMode}
          options={[
            { value: "defs", label: "Definition" },
            { value: "uses", label: "Uses" },
          ]}
        />
        <span class="pk-n">
          {own && mode === "uses" ? "defined on this line; " : ""}
          {count}
        </span>
        <span class="spacer" />
        <span
          class="pk-by"
          title="Found by name with git grep and treefy's symbol finder, not by a language server: a name defined twice shows both, and one made at run time shows none"
        >
          matched by name
        </span>
        <button
          type="button"
          class="iconbtn sm"
          aria-label="Close"
          {...tip("Close", "close")}
          onClick={closePeek}
        >
          <X size={14} />
        </button>
      </div>
      {got === undefined ? (
        <div class="pk-wait">
          {mode === "defs"
            ? `Looking for where ${ask.word} is defined…`
            : `Looking for the uses of ${ask.word}…`}
        </div>
      ) : typeof got === "string" ? (
        <div class="pk-none">{got}</div>
      ) : "defs" in got ? (
        got.defs.length ? (
          // Each definition one after another, in the order found, as VS Code's peek scrolls through them
          <div class="pk-defs">
            {got.defs.map((d) => (
              <DefCode key={`${d.path}:${d.lines[0]}`} def={d} ask={ask} />
            ))}
          </div>
        ) : (
          <div class="pk-none">
            No line of this repo defines <code>{ask.word}</code> by its name: it
            may come from a package, or be made at run time.{" "}
            <button
              type="button"
              class="linkish"
              onClick={() => setMode("uses")}
            >
              Its uses
            </button>
          </div>
        )
      ) : got.hits.length ? (
        <UsesBy hits={got.hits} cut={got.cut} ask={ask} />
      ) : (
        <div class="pk-none">
          No line uses <code>{ask.word}</code> as a word.
        </div>
      )}
    </div>
  );
}

/**
 * The uses found, as VS Code's peek shows references: the files on the right, each with its count and its lines that use the name;
 * on the left the picked file's uses in their lines around, the picked one lit. A row on the right picks it, and a double click
 * opens it there; a line on the left opens there.
 */
function UsesBy({ hits, cut, ask }: { hits: Hit[]; cut: boolean; ask: Ask }) {
  const files = [...Map.groupBy(hits, (h) => h.path)];
  const [pick, setPick] = useState<{ path: string; line: number }>(() => {
    const own = hits.find((h) => h.path === ask.path && h.line !== ask.line);
    return own ?? { path: files[0]![0], line: files[0]![1][0]!.line };
  });
  const find = asWord(ask.word);
  const { dir, name: base } = splitPath(pick.path);
  const mine = files.find(([p]) => p === pick.path)?.[1] ?? [];
  return (
    <div class="pk-uses">
      <div class="pk-prev">
        <div class="pk-gh">
          <PathIcon path={pick.path} size={13} />
          <span class="fp">
            <span class="dir">{dir}</span>
            {base}
          </span>
          <span class="pk-c">{mine.length}</span>
        </div>
        <Uses
          key={pick.path}
          path={pick.path}
          hits={mine}
          ask={ask}
          lit={pick.line}
          whole
        />
      </div>
      <div class="pk-refs" role="listbox" aria-label="The files that use it">
        {files.map(([path, xs]) => (
          <div class="pk-rf" key={path}>
            <button
              type="button"
              class={`pk-rfh ${path === pick.path ? "on" : ""}`}
              title={path}
              onClick={() => setPick({ path, line: xs[0]!.line })}
            >
              <PathIcon path={path} size={13} />
              <b>{splitPath(path).name}</b>
              <span class="dir">{splitPath(path).dir}</span>
              <span class="pk-c">{xs.length}</span>
            </button>
            {xs.map((h) => (
              <button
                type="button"
                key={h.line}
                role="option"
                aria-selected={path === pick.path && h.line === pick.line}
                class="pk-rl"
                title={`${path}:${h.line}: a double click opens it there`}
                onClick={() => setPick({ path, line: h.line })}
                onDblClick={twice(path, h.line, ask)}
              >
                <span class="ln">{h.line}</span>
                <span
                  class="pk-t"
                  dangerouslySetInnerHTML={{
                    __html: marked(h.text.trim(), find),
                  }}
                />
              </button>
            ))}
          </div>
        ))}
        {cut && (
          <div class="pk-more">
            More uses than shown here; search the code for the rest.
          </div>
        )}
      </div>
    </div>
  );
}

/** The longest file the uses' peek shows whole; a longer one shows each use with its lines around. */
const WHOLE = 5000;

/**
 * A file's uses, each from three lines above it to two below, highlighted as the definitions are, so where it stands reads at a
 * glance; uses that close merge into one run. The lines around come from the file once it's read, the line alone till then. Each
 * line opens there, and a right-click mentions it.
 */
function Uses({
  path,
  hits,
  ask,
  lit,
  whole,
}: {
  path: string;
  hits: Hit[];
  ask: Ask;
  /** The use picked: lit, and brought into view. */
  lit?: number;
  /** The whole file, as VS Code's peek shows it, once it's read: scroll it anywhere around the use picked. */
  whole?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [text, setText] = useState(() => fileNow(path, ask.at));
  useEffect(() => {
    if (text === null) {
      void readFile(path, ask.at).then(setText, () => setText(undefined));
    }
  }, [path]);
  const lines = typeof text === "string" ? text.split("\n") : undefined;
  // The file as Files colors it, so either colors it for both
  const toks = useTokens(
    path,
    typeof text === "string" ? text.replace(/\n$/, "") : ""
  );
  const at = new Set(hits.map((h) => h.line));
  const all = whole && lines && lines.length <= WHOLE;
  const runs = all
    ? [[1, lines.length] as const]
    : runsOf(
        hits.map((h) => h.line),
        lines?.length
      );
  const find = asWord(ask.word);
  // The use picked a third of the way down its pane, its own scroll alone moved
  useEffect(() => {
    const el = box.current?.querySelector(`[data-n="${lit}"]`);
    const pane = scrollerOf(el);
    if (el && pane) {
      pane.scrollTop +=
        el.getBoundingClientRect().top -
        pane.getBoundingClientRect().top -
        pane.clientHeight / 3;
    }
  }, [lit, !!lines]);
  return (
    <div class={`pk-runs ${all ? "all" : ""}`} ref={box}>
      {runs.map(([a, b]) => (
        <div class="pk-run" key={a}>
          {Array.from({ length: b - a + 1 }, (_, k) => a + k).map((n) => {
            const hit = at.has(n);
            const t =
              lines?.[n - 1] ?? hits.find((h) => h.line === n)?.text ?? "";
            return (
              <button
                type="button"
                key={n}
                class={`pk-u ${hit ? "hit" : "ctx"} ${path === ask.path && n === ask.line ? "here" : ""} ${n === lit ? "lit" : ""}`}
                data-n={n}
                data-at={JSON.stringify({ file: path, lines: [n, n] })}
                title={`Open ${path} at line ${n}`}
                onClick={() => openAt(path, n, ask)}
              >
                <span class="ln">{n}</span>
                <span
                  class="pk-t"
                  dangerouslySetInnerHTML={{
                    __html: lines
                      ? paint(
                          toks[n - 1] ?? [{ text: t }],
                          hit
                            ? [...t.matchAll(find)].map(
                                (m) => [m.index, m.index + m[0].length] as const
                              )
                            : []
                        )
                      : hit
                        ? marked(t, find)
                        : escape(t),
                  }}
                />
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

const DBL = "A double click opens the file at this line";

/**
 * A definition's lines, highlighted, from three lines above it once its file is read, each a line a further Ctrl+click or F12 reads
 * from, and a double click opens there; and where to open it whole.
 */
function DefCode({ def, ask }: { def: Def; ask: Ask }) {
  const lines = def.text.split("\n");
  const toks = useTokens(def.path, def.text);
  // The lines above it, so the reader sees where it stands
  const [file, setFile] = useState(() => fileNow(def.path, ask.at));
  useEffect(() => {
    if (file === null) {
      void readFile(def.path, ask.at).then(setFile, () => setFile(undefined));
    }
  }, [def.path]);
  const fileToks = useTokens(
    def.path,
    typeof file === "string" ? file.replace(/\n$/, "") : ""
  );
  const [start] = def.lines;
  const above =
    typeof file === "string"
      ? file.split("\n").slice(Math.max(0, start - 4), start - 1)
      : [];
  const { dir, name: base } = splitPath(def.path);
  const open = () =>
    go({
      view: "files",
      file: def.path,
      symbol: ask.word,
      line: undefined,
      entry: ask.at?.entry,
      side: ask.at?.side,
    });
  return (
    <div
      class="pk-code"
      data-path={def.path}
      data-at={JSON.stringify({ file: def.path })}
    >
      <div class="pk-fh">
        <PathIcon path={def.path} size={14} />
        <span class="fp">
          <span class="dir">{dir}</span>
          {base}
        </span>
        <span class="faint">
          {def.lines[0] === def.lines[1]
            ? `line ${def.lines[0]}`
            : `lines ${def.lines[0]}–${def.lines[1]}`}
        </span>
        <span class="spacer" />
        <button
          type="button"
          class="btn small ghost"
          onClick={open}
          title="Open the file at the definition; a double click on a line opens it at that line"
        >
          <External size={13} /> Open
        </button>
      </div>
      <div class="pk-body">
        {above.map((l, i) => {
          const n = start - above.length + i;
          return (
            <div
              key={`a${n}`}
              class="pk-l"
              data-line={n}
              title={DBL}
              onDblClick={twice(def.path, n, ask)}
            >
              <span class="ln">{n}</span>
              <span
                class="src"
                dangerouslySetInnerHTML={{
                  __html: paint(fileToks[n - 1] ?? [{ text: l }]),
                }}
              />
            </div>
          );
        })}
        {lines.map((l, i) => (
          <div
            key={i}
            class={`pk-l ${i === 0 ? "def" : ""}`}
            data-line={def.lines[0] + i}
            title={DBL}
            onDblClick={twice(def.path, def.lines[0] + i, ask)}
          >
            <span class="ln">{def.lines[0] + i}</span>
            <span
              class="src"
              dangerouslySetInnerHTML={{
                __html: paint(toks[i] ?? [{ text: l }]),
              }}
            />
          </div>
        ))}
        {def.cut && (
          <button type="button" class="pk-more linkish" onClick={open}>
            {plural(
              def.lines[1] - def.lines[0] + 1 - lines.length,
              "more line"
            )}
            : open the file
          </button>
        )}
      </div>
    </div>
  );
}
