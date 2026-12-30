import { definesAt, symbolLines } from "@treefy/core";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "preact/hooks";

import { Seg } from "../../shared/bits";
import { kindOf } from "../../shared/files";
import { escape, paint, useTokens } from "../../shared/highlight";
import { widest } from "../../shared/Hunk";
import { asWord } from "../../shared/lit";
import { VList } from "../../shared/VList";
import type { VApi } from "../../shared/VList";
import type { Range as Marks } from "../../shared/words";
import { askAt, fileNow, readFile, src } from "../../store";
import { binaryOf, imageType } from "../../types";
import { NotHere } from "../settings/LinkedRepos";
import { ScrollMarks } from "./ScrollMarks";
import { FileName, Step, useNow } from "./Step";
import type { At, File, Frame, Word } from "./Step";
import { usesOf } from "./uses";
import type { Found } from "./uses";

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

/** A file, at its symbol or its line; an image drawn. */
export function InFile({ s }: { s: File }) {
  const text = useNow(s.path, s.at);
  if (text === null) {
    return <div class="pk-wait" />;
  }
  if (text === undefined) {
    return <NotHere path={s.path} />;
  }
  if (binaryOf(text)) {
    return imageType(s.path) && src.value.image ? (
      <img
        class="pk-img"
        src={src.value.image(askAt(s.at)[0], s.path, askAt(s.at)[1])}
        alt={s.path}
      />
    ) : (
      <p class="pk-none">{kindOf(s.path)}</p>
    );
  }
  const range = s.symbol
    ? symbolLines(text, s.symbol)
    : s.line
      ? ([s.line, s.line] as [number, number])
      : undefined;
  return (
    <>
      {s.symbol && !range && (
        <p class="pk-none">
          <code>{s.symbol}</code> isn't in this file now.
        </p>
      )}
      <Lines
        path={s.path}
        text={text}
        places={range ? [range] : []}
        pick={range?.[0]}
        fit
      />
    </>
  );
}

/** Where a name stands in a line, as marks. */
const marksOf = (text: string, find: RegExp): Marks[] =>
  [...text.matchAll(find)].map((m) => [m.index, m.index + m[0].length]);

/**
 * A file whole, drawn near the view only, colored as Files colors it: its places' lines at full strength and the rest quieter, until
 * you scroll it to read on; `find` lit in them. With `fit`, as tall as the place, a few lines at least; else each place is marked on
 * the scrollbar, a press there picking it. Each name in it peeks further.
 */
function Lines({
  path,
  text,
  places,
  pick,
  find,
  fit,
  onPick,
}: {
  path: string;
  text: string;
  places: [number, number][];
  pick?: number;
  find?: RegExp;
  fit?: boolean;
  onPick?: (line: number) => void;
}) {
  const code = text.replace(/\n$/, "");
  const toks = useTokens(path, code, pick);
  const lines = useMemo(() => code.split("\n"), [code]);
  const at = useMemo(() => {
    const on = new Set<number>();
    for (const [a, b] of places) {
      for (let n = a; n <= b; n++) {
        on.add(n);
      }
    }
    return on;
  }, [places]);
  const [a, b] = places[0] ?? [1, lines.length];
  const style = useMemo(
    () => ({
      "--vn": String(widest(lines)),
      ...(fit && {
        "--rows": String(
          Math.min(
            lines.length,
            places.length ? Math.max(9, Math.min(b - a + 3, 28)) : 16
          )
        ),
      }),
    }),
    [lines, fit, a, b]
  );
  const api = useRef<VApi>(undefined);
  useLayoutEffect(() => {
    if (pick) {
      // A symbol from the line before its first; a line, or one of several places, a third down
      if (fit && b > a) {
        api.current?.show(Math.max(0, pick - 2), "top");
      } else {
        api.current?.show(pick - 1, "third");
      }
    }
  }, [pick, code]);
  const [read, setRead] = useState(!places.length);
  const row = (k: number) => {
    const n = k + 1;
    const t = lines[k]!;
    const on = at.has(n);
    return (
      <div
        class={`pk-l ${on ? "hit" : ""} ${n === pick && !fit ? "lit" : ""}`}
        data-line={n}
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
      class={`pk-file pk-code ${read ? "read" : ""} ${fit ? "fit" : ""}`}
      style={style}
      data-path={path}
      data-at={JSON.stringify({ file: path })}
      onWheel={read ? undefined : () => setRead(true)}
      onTouchMove={read ? undefined : () => setRead(true)}
    >
      <VList own api={api} count={lines.length} row={row} cls="pk-lines" />
      {!fit && lines.length > 20 && (
        <ScrollMarks
          total={lines.length}
          marks={places}
          lit={pick}
          onGo={(n) => onPick?.(n)}
        />
      )}
    </div>
  );
}

/** A place among a name's; `use`, one it's used at. */
export type Use = File & { use?: true };

const asFound = (d: {
  path: string;
  lines: [number, number];
  text: string;
}): Found => ({
  path: d.path,
  lines: d.lines,
  text: d.text.split("\n")[0]!,
});

/** What a list says that isn't all there is: more lines hold the name than a search reads, so none found is no proof. */
const CUT = {
  defs: "More lines hold this name than were read, and none of those read defines it.",
  uses: "More lines hold this name than were read, and none of those read uses it.",
};

/** Whether a name was asked for on the line that defines it, in the file's text as it's shown. */
const onDefinition = (s: Word, text: string | null | undefined) =>
  !!text && s.line !== undefined && definesAt(text, s.word, s.line);

/**
 * A name's definitions or its uses, matched by name, as git grep and the core's finder read them. Asked for on the line that defines it,
 * its uses, as they say more there: decided by that line, before anything shows.
 */
export function Named({
  s,
  onPlace,
  onOpen,
  ...frame
}: Frame & {
  s: Word;
  onPlace: (p: Use) => void;
  onOpen: () => void;
}) {
  const known = s.mode === "uses" || s.pick || s.line === undefined;
  const [own, setOwn] = useState(() => {
    const text = known ? undefined : fileNow(s.path, s.at);
    return known || text ? onDefinition(s, text) : undefined;
  });
  const [picked, setMode] = useState<Word["mode"]>();
  const mode = picked ?? (own ? "uses" : s.mode);
  useEffect(() => {
    if (own === undefined) {
      void readFile(s.path, s.at).then((text) => setOwn(onDefinition(s, text)));
    }
  }, []);
  const [found, setFound] = useState<
    Partial<Record<Word["mode"], { all: Found[]; cut?: boolean } | string>>
  >({});
  useEffect(() => {
    if (own === undefined || found[mode] !== undefined) {
      return;
    }
    const { definitions, grep } = src.value;
    const [of, side] = askAt(s.at);
    const put = (x: (typeof found)[typeof mode]) =>
      setFound((f) => ({ ...f, [mode]: x }));
    const ask = async () => {
      if (!definitions || !grep) {
        return "Finding a name needs treefy app: this page is a snapshot.";
      }
      if (mode === "uses") {
        const [{ hits, cut }, { defs }, text] = await Promise.all([
          grep(of, { pattern: s.word, word: true, case: true }, side),
          definitions(of, s.word, s.path, side),
          readFile(s.path, s.at),
        ]);
        const all = usesOf(
          hits.map((h) => ({
            path: h.path,
            lines: [h.line, h.line],
            text: h.text,
          })),
          defs.map(asFound),
          s.word,
          onDefinition(s, text) ? s : undefined
        );
        return { all, cut };
      }
      const { defs, cut } = await definitions(of, s.word, s.path, side);
      return { all: defs.map(asFound), cut };
    };
    ask().then(put, (e) => put(e instanceof Error ? e.message : String(e)));
  }, [mode, own]);
  const got = own === undefined ? undefined : found[mode];
  return (
    <Step
      title={
        <>
          <code class="pk-w">{s.word}</code>
          <Seg
            value={mode}
            onChange={setMode}
            options={[
              { value: "defs", label: "Definition" },
              { value: "uses", label: "Uses" },
            ]}
          />
        </>
      }
      {...frame}
    >
      {got === undefined ? (
        <div class="pk-wait" />
      ) : typeof got === "string" ? (
        <p class="pk-none">{got}</p>
      ) : got.all.length ? (
        <Places
          key={mode}
          all={got.all}
          cut={got.cut}
          s={s}
          find={mode === "uses" ? asWord(s.word) : undefined}
          onOpen={onOpen}
          onPlace={(p) =>
            onPlace({ ...p, ...(mode === "uses" && { use: true }) })
          }
        />
      ) : (
        <p class="pk-none">
          {got.cut
            ? CUT[mode]
            : mode === "defs"
              ? "Nothing here defines it by this name: it may come from a package."
              : "Nothing uses it by this name."}
        </p>
      )}
    </Step>
  );
}

/**
 * The places of a name, as VS Code's peek shows references: the picked one's file, every place in it marked on its scrollbar; with
 * more than one, the files beside it, a row a place, a press picking it.
 */
function Places({
  all,
  cut,
  s,
  find,
  onPlace,
  onOpen,
}: {
  all: Found[];
  /** More hold the name than are listed. */
  cut?: boolean;
  s: Word;
  find?: RegExp;
  onPlace: (p: File) => void;
  /** Opens the one picked in Files: a second press on it. */
  onOpen: () => void;
}) {
  const files = [...Map.groupBy(all, (p) => p.path)];
  const [pick, setPick] = useState<{ path: string; line: number }>(() => {
    const { pick } = s;
    const p =
      all.find((x) => x.path === pick?.path && x.lines[0] === pick.line) ??
      // The first but the one asked from, which is on screen already
      all.find((x) => x.path !== s.path || x.lines[0] !== s.line) ??
      all[0]!;
    return { path: p.path, line: p.lines[0] };
  });
  useLayoutEffect(
    () => onPlace({ path: pick.path, line: pick.line, at: s.at }),
    [pick]
  );
  const mine = useMemo(
    () => all.filter((x) => x.path === pick.path).map((x) => x.lines),
    [all, pick.path]
  );
  return (
    <div class={`pk-uses ${all.length > 1 ? "" : "alone"}`}>
      <div class="pk-prev">
        <FileName path={pick.path} />
        <Picked
          key={pick.path}
          path={pick.path}
          at={s.at}
          places={mine}
          pick={pick.line}
          find={find}
          fit={all.length === 1}
          onPick={(line) => setPick({ path: pick.path, line })}
        />
      </div>
      {all.length > 1 && (
        <div class="pk-refs" role="listbox" aria-label="Where it is">
          {files.map(([path, xs]) => (
            <div class="pk-rf" key={path} role="group" aria-label={path}>
              <FileName path={path} />
              {xs.map((x) => (
                <button
                  type="button"
                  key={x.lines[0]}
                  role="option"
                  aria-selected={path === pick.path && x.lines[0] === pick.line}
                  class="pk-rl"
                  onClick={() => setPick({ path, line: x.lines[0] })}
                  onDblClick={onOpen}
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
            <p class="pk-none faint">
              {find
                ? "More lines hold this name than are listed."
                : "More may define it than are listed."}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** The picked place's file, read as it is now. */
function Picked({
  path,
  at,
  ...rest
}: Omit<Parameters<typeof Lines>[0], "text"> & { at: At }) {
  const text = useNow(path, at);
  return text === null ? (
    <div class="pk-wait" />
  ) : text === undefined ? (
    <NotHere path={path} />
  ) : (
    <Lines path={path} text={text} {...rest} />
  );
}
