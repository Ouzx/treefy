import { effect } from "@preact/signals";
import { render } from "preact";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "preact/hooks";

import { Seg } from "../../shared/bits";
import { escape, paint, useTokens } from "../../shared/highlight";
import { widest } from "../../shared/Hunk";
import { External, PathIcon, X } from "../../shared/icons";
import { hit, stepTo, inField, which } from "../../shared/keys";
import { pushLayer } from "../../shared/Modal";
import { tip } from "../../shared/Tip";
import { plural, splitPath } from "../../shared/util";
import { VList } from "../../shared/VList";
import type { VApi } from "../../shared/VList";
import type { Range as Marks } from "../../shared/words";
import { fileNow, go, name, readFile, route, src } from "../../store";
import type { Def, Hit, Side } from "../../types";
import { ScrollMarks } from "./ScrollMarks";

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
  // As wide as the code's view, whatever the line's length, and held at its left edge as the line scrolls: a card's, its code's one
  // scroller (ADR-123)
  const view =
    row.closest<HTMLElement>(".cscroll") ??
    row.closest<HTMLElement>(".lines, .vbody");
  box.style.setProperty(
    "--pk-w",
    `${Math.max(280, view?.clientWidth ?? 640)}px`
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
      } else if ((hit(e, "peek") || hit(e, "uses")) && !inField(e)) {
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
          // A definition's file whole, its lines lit; several, listed beside it as the uses are
          <Places
            places={got.defs.map((d) => ({
              path: d.path,
              lines: d.lines,
              text: d.text.split("\n")[0]!,
              own: d.text,
            }))}
            ask={ask}
            list={got.defs.length > 1}
          />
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
        <Places
          places={got.hits.map((h) => ({
            path: h.path,
            lines: [h.line, h.line],
            text: h.text,
          }))}
          cut={got.cut}
          ask={ask}
          find={asWord(ask.word)}
          list
        />
      ) : (
        <div class="pk-none">
          No line uses <code>{ask.word}</code> as a word.
        </div>
      )}
    </div>
  );
}

/** A place a peek lists: lines of a file, and the text of the first; a definition's own text, for a file that can't be read. */
interface Place {
  path: string;
  lines: [number, number];
  text: string;
  own?: string;
}

/**
 * The places found, as VS Code's peek shows references: on the left the picked one's file whole, to scroll anywhere, every place
 * in it lit and marked on its scrollbar, the picked one a third down; with `list`, the files on the right, each with its count and
 * its places, a row picking it and a double click opening it there. A uses' place lights the name in its line.
 */
function Places({
  places,
  cut,
  ask,
  find,
  list,
}: {
  places: Place[];
  cut?: boolean;
  ask: Ask;
  find?: RegExp;
  list?: boolean;
}) {
  const files = [...Map.groupBy(places, (p) => p.path)];
  const [pick, setPick] = useState<{ path: string; line: number }>(() => {
    const own = places.find(
      (p) => p.path === ask.path && p.lines[0] !== ask.line
    );
    const p = own ?? files[0]![1][0]!;
    return { path: p.path, line: p.lines[0] };
  });
  const { dir, name: base } = splitPath(pick.path);
  const mine = files.find(([p]) => p === pick.path)?.[1] ?? [];
  const defs = !find;
  // W and S walk the places listed, before the page under the peek
  useEffect(() => {
    if (!list) {
      return;
    }
    const all = files.flatMap(([path, xs]) =>
      xs.map((x) => ({ path, line: x.lines[0] }))
    );
    const keys = (e: KeyboardEvent) => {
      const k = which(e, ["up", "down"]);
      if (!k || inField(e) || document.querySelector(".scrim")) {
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      const i = all.findIndex(
        (p) => p.path === pick.path && p.line === pick.line
      );
      const to = all[stepTo(all.length, i, k === "down") ?? -1];
      if (to) {
        setPick(to);
        requestAnimationFrame(() =>
          document
            .querySelector(".pk-refs [aria-selected=true]")
            ?.scrollIntoView({ block: "nearest" })
        );
      }
    };
    addEventListener("keydown", keys, true);
    return () => removeEventListener("keydown", keys, true);
  });
  return (
    <div class={`pk-uses ${list ? "" : "alone"}`}>
      <div class="pk-prev">
        <div class="pk-gh">
          <PathIcon path={pick.path} size={13} />
          <span class="fp">
            <span class="dir">{dir}</span>
            {base}
          </span>
          <span class="pk-c">{mine.length}</span>
          <button
            type="button"
            class="btn small ghost"
            title={`Open ${pick.path} in Files${defs ? " at the definition" : ", at this line"}; a double click on a line opens it at that line`}
            onClick={() =>
              defs
                ? go({
                    view: "files",
                    file: pick.path,
                    symbol: ask.word,
                    line: undefined,
                    entry: ask.at?.entry,
                    side: ask.at?.side,
                  })
                : openAt(pick.path, pick.line, ask)
            }
          >
            <External size={13} /> Open
          </button>
        </div>
        <FilePane
          key={pick.path}
          path={pick.path}
          places={mine}
          ask={ask}
          find={find}
          lit={pick.line}
          onLit={(line) => setPick({ path: pick.path, line })}
        />
      </div>
      {list && (
        <div
          class="pk-refs"
          role="listbox"
          aria-label={defs ? "The definitions" : "The files that use it"}
        >
          {files.map(([path, xs]) => (
            <div class="pk-rf" key={path}>
              <button
                type="button"
                class={`pk-rfh ${path === pick.path ? "on" : ""}`}
                title={path}
                onClick={() => setPick({ path, line: xs[0]!.lines[0] })}
              >
                <PathIcon path={path} size={13} />
                <b>{splitPath(path).name}</b>
                <span class="dir">{splitPath(path).dir}</span>
                <span class="pk-c">{xs.length}</span>
              </button>
              {xs.map((x) => (
                <button
                  type="button"
                  key={x.lines[0]}
                  role="option"
                  aria-selected={path === pick.path && x.lines[0] === pick.line}
                  class="pk-rl"
                  title={`${path}:${x.lines[0]}: a double click opens it there`}
                  onClick={() => setPick({ path, line: x.lines[0] })}
                  onDblClick={twice(path, x.lines[0], ask)}
                >
                  <span class="ln">{x.lines[0]}</span>
                  <span
                    class="pk-t"
                    dangerouslySetInnerHTML={{
                      __html: find
                        ? marked(x.text.trim(), find)
                        : escape(x.text.trim()),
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
      )}
    </div>
  );
}

const DBL = "A double click opens the file at this line";

/** Where a name stands in a line, as marks. */
const marksOf = (text: string, find: RegExp): Marks[] =>
  [...text.matchAll(find)].map((m) => [m.index, m.index + m[0].length]);

/**
 * A file whole in a peek, drawn near the view only, highlighted as Files colors it: its places' lines lit, the name lit in them,
 * the place picked (`lit`) a third down; each place marked on the scrollbar, a press there scrolling to it and picking it. Each line
 * a further Ctrl+click or F12 reads from, and a double click opens in Files. A file that can't be read shows a definition's own text.
 */
function FilePane({
  path,
  places,
  ask,
  find,
  lit,
  onLit,
}: {
  path: string;
  places: Place[];
  ask: Ask;
  find?: RegExp;
  lit: number;
  onLit: (line: number) => void;
}) {
  const [text, setText] = useState(() => fileNow(path, ask.at));
  useEffect(() => {
    if (text === null) {
      void readFile(path, ask.at).then(setText, () => setText(undefined));
    }
  }, [path]);
  const code = typeof text === "string" ? text.replace(/\n$/, "") : "";
  // The file as Files colors it, so either colors it for both
  const toks = useTokens(path, code, lit);
  const lines = useMemo(
    () => (typeof text === "string" ? code.split("\n") : undefined),
    [code]
  );
  const at = useMemo(() => {
    const on = new Set<number>();
    for (const p of places) {
      for (let n = p.lines[0]; n <= p.lines[1]; n++) {
        on.add(n);
      }
    }
    return on;
  }, [places]);
  const width = useMemo(
    () => ({ "--vn": String(lines ? widest(lines) : 0) }),
    [lines]
  );
  const api = useRef<VApi>(undefined);
  useLayoutEffect(
    () => void (lines && api.current?.show(lit - 1, "third")),
    [lit, !!lines]
  );
  if (!lines) {
    const own = places.find((p) => p.own)?.own;
    return text === null ? (
      <div class="pk-wait">Reading {splitPath(path).name}…</div>
    ) : own ? (
      // The definition's own lines, as the finder read them
      <div
        class="pk-file pk-code"
        data-path={path}
        data-at={JSON.stringify({ file: path })}
      >
        <div class="pk-lines">
          {own.split("\n").map((l, k) => (
            <div key={k} class="pk-l hit" data-line={places[0]!.lines[0] + k}>
              <span class="ln">{places[0]!.lines[0] + k}</span>
              <span class="src">{l}</span>
            </div>
          ))}
        </div>
      </div>
    ) : (
      <div class="pk-none">{path} can't be read here.</div>
    );
  }
  const row = (k: number) => {
    const n = k + 1;
    const on = at.has(n);
    const t = lines[k]!;
    return (
      <div
        class={`pk-l ${on ? "hit" : ""} ${n === lit ? "lit" : ""} ${path === ask.path && n === ask.line ? "here" : ""}`}
        data-line={n}
        title={DBL}
        onDblClick={twice(path, n, ask)}
      >
        <span class="ln">{n}</span>
        <span
          class="src"
          dangerouslySetInnerHTML={{
            __html: paint(
              toks[k] ?? [{ text: t }],
              on && find ? marksOf(t, find) : []
            ),
          }}
        />
      </div>
    );
  };
  return (
    <div
      class="pk-file pk-code"
      data-path={path}
      data-at={JSON.stringify({ file: path })}
    >
      <VList
        own
        api={api}
        count={lines.length}
        row={row}
        cls="pk-lines"
        style={width}
      />
      <ScrollMarks
        total={lines.length}
        marks={places.map((p) => p.lines)}
        lit={lit}
        onGo={(n) => (onLit(n), api.current?.show(n - 1, "third"))}
      />
    </div>
  );
}
