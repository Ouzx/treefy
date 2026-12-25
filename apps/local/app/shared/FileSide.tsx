import type { Definition } from "@treefy/core";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "preact/hooks";

import { go, name, src } from "../store";
import type { Commit, Side } from "../types";
import { Avatar } from "./bits";
import { Kind } from "./Crumbs";
import { ago } from "./util";
import { VList } from "./VList";
import type { VApi } from "./VList";

/** Code whose history is asked: some lines of a file, a symbol of it, or the whole file. */
export interface Asked {
  path: string;
  lines?: [number, number];
  symbol?: string;
}

/**
 * The commits that changed some code, newest first, each opening its review with its flows: lines' and symbols' by `git log -L`,
 * which follows them as they move, a whole file's by its log. Several places' histories read as one.
 */
export function CodeHistory({
  asks,
  at,
}: {
  asks: Asked[];
  at?: { entry: string; side: Side };
}) {
  const [got, setGot] = useState<
    { commits: Commit[]; cut: boolean } | string
  >();
  const key = JSON.stringify(asks);
  useEffect(() => {
    let live = true;
    setGot(undefined);
    const s = src.value;
    const one = async (a: Asked) =>
      (a.lines || a.symbol) && s.history
        ? ((await s.history(
            name.value,
            a.path,
            a.lines ? { lines: a.lines } : { symbol: a.symbol! },
            at
          )) ?? { commits: [], cut: false })
        : { commits: await s.log(name.value, a.path), cut: false };
    // Asked a moment after the asks settle: a pointer passing over nodes, or a selection being dragged, asks once
    const wait = setTimeout(
      () =>
        void Promise.all(asks.map(one)).then(
          (all) => {
            const seen = new Map(
              all.flatMap((h) => h.commits).map((c) => [c.rev, c])
            );
            if (live) {
              setGot({
                commits: [...seen.values()].sort(
                  (a, b) => Date.parse(b.date) - Date.parse(a.date)
                ),
                cut: all.some((h) => h.cut),
              });
            }
          },
          (e: unknown) =>
            live && setGot(e instanceof Error ? e.message : String(e))
        ),
      150
    );
    return () => {
      live = false;
      clearTimeout(wait);
    };
  }, [key, at?.entry, at?.side]);
  if (got === undefined) {
    return <div class="hx-wait">Reading the history…</div>;
  }
  if (typeof got === "string") {
    return <p class="hx-none faint">{got}</p>;
  }
  if (!got.commits.length) {
    return <p class="hx-none faint">No commit changed this yet.</p>;
  }
  return (
    <div class="hx">
      {got.commits.map((c, i) => (
        <button
          type="button"
          key={c.rev}
          class="hx-c"
          style={{ "--i": Math.min(i, 12) }}
          title={`${c.subject}\n${c.author}, ${ago(c.date)}: open its review`}
          onClick={() => go({ view: "review", entry: `commit:${c.rev}` })}
        >
          <Avatar name={c.author || "?"} />
          <span class="hx-s">{c.subject}</span>
          <span class="hx-m mono">
            {c.short} · {ago(c.date)}
          </span>
        </button>
      ))}
      {got.cut && (
        <p class="hx-none faint">
          The newest {got.commits.length}; older ones are cut.
        </p>
      )}
    </div>
  );
}

/** Each symbol's place among those beside it in the outline, and how many they are: what a screen reader says of a tree's row. */
function placesOf(outline: readonly Definition[]) {
  const places: { at: number; of: number }[] = [];
  // The symbols beside the one being passed, a level each
  const open: { at: number; of: number }[][] = [];
  const close = (depth: number) => {
    for (const beside of open.splice(depth)) {
      for (const p of beside) {
        p.of = beside.length;
      }
    }
  };
  for (const { depth } of outline) {
    close(depth + 1);
    const beside = (open[depth] ??= []);
    const place = { at: beside.length + 1, of: 0 };
    beside.push(place);
    places.push(place);
  }
  close(0);
  return places;
}

/**
 * A file's outline, as VS Code's Outline view lists it: its symbols by their nesting, a dot where the change touches one; the symbol
 * the view is in lit, and kept in sight as the file scrolls. A long file's draws only the rows near its view.
 */
export function Outline({
  outline,
  touched,
  inView,
  onSymbol,
}: {
  outline: Definition[];
  touched: ReadonlySet<number>;
  inView?: Definition;
  onSymbol: (s: Definition) => void;
}) {
  const list = useRef<VApi>(undefined);
  const lit = inView ? outline.indexOf(inView) : -1;
  useLayoutEffect(() => list.current?.show(lit, "near"), [inView]);
  const places = useMemo(() => placesOf(outline), [outline]);
  // As the last draw has them: a row drawn before calls them as it is
  const on = useRef(onSymbol);
  on.current = onSymbol;
  const row = useCallback(
    (i: number) => {
      const s = outline[i]!;
      let hit = false;
      for (let l = s.line; l <= s.end && !hit; l++) {
        hit = touched.has(l);
      }
      return (
        <div
          class={`ol-r ${i === lit ? "on" : ""}`}
          style={{ "--d": s.depth }}
          role="treeitem"
          aria-level={s.depth + 1}
          aria-posinset={places[i]!.at}
          aria-setsize={places[i]!.of}
          aria-current={i === lit || undefined}
        >
          <button
            type="button"
            class="ol-b"
            title={`${s.path}, lines ${s.line}–${s.end}`}
            onClick={() => on.current(s)}
          >
            <Kind kind={s.kind} />
            <span class="ol-n">{s.name}</span>
            {hit && <span class="ol-dot" title="The change touches it" />}
            <span class="ol-l num">{s.line}</span>
          </button>
        </div>
      );
    },
    [outline, touched, lit, places]
  );
  if (!outline.length) {
    return <p class="ol-none faint">No symbols here.</p>;
  }
  return (
    <div class="ol" role="tree" aria-label="The file's symbols">
      <VList count={outline.length} row={row} cls="ol-list" api={list} />
    </div>
  );
}
