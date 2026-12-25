import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "preact/hooks";

import { Seg } from "../../shared/bits";
import { finder, search } from "../../shared/box";
import { sideIn } from "../../shared/files";
import { ChevronRight, PathIcon, Search } from "../../shared/icons";
import { light } from "../../shared/lit";
import { useSearched } from "../../shared/used";
import { plural, splitPath, toggle } from "../../shared/util";
import { fill, go, name, reviews, route, src } from "../../store";
import type { Def, Hit, Side } from "../../types";
import { marked } from "../peek/Peek";

type Found = { hits: Hit[]; cut: boolean } | string | undefined;

/** Opens Files' search, keeping the query there was, its box picked. */
export function searchCode() {
  go({ ...route.value, view: "files", find: route.value.find ?? "" });
  requestAnimationFrame(() =>
    document.querySelector<HTMLInputElement>(".sx-q input")?.select()
  );
}

/**
 * Code search in Files' sidebar, as VS Code's search view: git grep over the working tree or either side of the review picked,
 * with GitHub's `path:`, `/regex/` and `symbol:`. Its hits by file; each opens in the viewer.
 */
export function SearchPane() {
  const r = route.value;
  const q = r.find ?? "";
  const s = useMemo(() => search(q), [q]);
  const find = useMemo(() => finder(s), [s]);
  // What it finds, lit in the file open beside it, as VS Code lights a search's matches
  useEffect(() => {
    light("sx-all", find);
    return () => light("sx-all", undefined);
  }, [find]);
  const [side, setSide] = useState<"tree" | Side>("tree");
  const [shut, setShut] = useState<ReadonlySet<string>>(new Set());
  const at = r.entry && side !== "tree" ? { entry: r.entry, side } : undefined;
  const review = r.entry ? reviews.value.get(r.entry) : undefined;
  const box = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => box.current?.focus(), []);

  // Asked a moment after the typing stops: the lines that hold it, or where a symbol is defined, as hits
  const [found, setFound] = useState<Found>();
  useEffect(() => {
    if (!s.pattern && !s.symbol) {
      return setFound(undefined);
    }
    const { definitions, grep } = src.value;
    if (!(s.symbol ? definitions : grep)) {
      return setFound("Search needs the local server: treefy app.");
    }
    // A newer query drops this one, which ends the server's git for it
    const gone = new AbortController();
    const ask = () =>
      s.symbol
        ? definitions!(
            name.value,
            s.symbol.split(".").pop()!,
            undefined,
            at
          ).then((d) => ({
            hits: d.defs
              .filter(
                (x) =>
                  !s.paths.length ||
                  s.paths.some((p) => x.path.startsWith(p.replace(/\*.*$/, "")))
              )
              .map(defHit),
            cut: d.cut,
          }))
        : grep!(
            name.value,
            {
              pattern: s.pattern!,
              regex: s.regex,
              case: s.case,
              paths: s.paths,
            },
            at,
            gone.signal
          );
    let live = true;
    setFound(undefined);
    const t = setTimeout(
      () =>
        void ask().then(
          (x) => live && setFound(x),
          (e: unknown) =>
            live && setFound(e instanceof Error ? e.message : String(e))
        ),
      250
    );
    return () => {
      live = false;
      clearTimeout(t);
      gone.abort();
    };
  }, [q, side, r.entry]);
  const hits = typeof found === "object" ? found.hits : [];
  const picked = useSearched("code", { chars: q.length, found: hits.length });
  const files = useMemo(() => [...Map.groupBy(hits, (h) => h.path)], [found]);

  const open = (h: Hit) => {
    go({
      ...r,
      view: "files",
      file: h.path,
      line: h.line,
      to: undefined,
      symbol: undefined,
      side: at && sideIn(review?.files, h.path, at.side),
    });
  };
  return (
    <>
      <div class="sx-q">
        <div style={{ position: "relative" }}>
          <span
            style={{
              position: "absolute",
              left: "10px",
              top: "9px",
              color: "var(--fg-3)",
            }}
          >
            <Search size={15} />
          </span>
          <input
            ref={box}
            class="input"
            style={{ paddingLeft: "32px" }}
            placeholder="Search the code"
            value={q}
            onInput={(e) => fill({ find: e.currentTarget.value })}
            aria-label="Search the code"
            spellcheck={false}
          />
        </div>
        {r.entry && (
          <Seg
            value={side}
            onChange={setSide}
            options={[
              { value: "tree", label: "Working tree" },
              { value: "base", label: "Before" },
              { value: "head", label: "After" },
            ]}
          />
        )}
        {hits.length > 0 && (
          <p class="sx-sum">
            {plural(hits.length, s.symbol ? "definition" : "hit")} in{" "}
            {plural(files.length, "file")}
            {typeof found === "object" && found.cut
              ? ", and more: narrow it with path:"
              : ""}
          </p>
        )}
      </div>
      <div class="body sx-body">
        {q.trim() ? (
          found === undefined ? (
            <div class="sx-wait" />
          ) : typeof found === "string" ? (
            <p class="sx-none" role="alert">
              {found}
            </p>
          ) : hits.length ? (
            files.map(([path, rows]) => (
              <div class="sx-g" key={path}>
                <button
                  type="button"
                  class="sx-gh"
                  aria-expanded={!shut.has(path)}
                  onClick={() => setShut((x) => toggle(x, path))}
                >
                  <ChevronRight
                    size={13}
                    class={`xchev ${shut.has(path) ? "" : "open"}`}
                  />
                  <PathIcon path={path} size={14} />
                  <span class="sx-n">{splitPath(path).name}</span>
                  <span class="sx-d">{splitPath(path).dir}</span>
                  {shut.has(path) && <span class="sx-c">{rows.length}</span>}
                </button>
                {!shut.has(path) &&
                  rows.map((h) => (
                    <button
                      type="button"
                      key={h.line}
                      class={`sx-h ${r.file === h.path && r.line === h.line ? "on" : ""}`}
                      title={`${h.path}:${h.line}`}
                      onClick={() => (picked(hits.indexOf(h)), open(h))}
                    >
                      <span class="ln">{h.line}</span>
                      <span
                        class="sx-t"
                        dangerouslySetInnerHTML={{
                          __html: marked(h.text, find ?? /(?!)/g),
                        }}
                      />
                    </button>
                  ))}
              </div>
            ))
          ) : (
            <p class="sx-none faint">
              Nothing holds “{s.symbol ?? s.pattern ?? q}”
              {at
                ? ` ${at.side === "base" ? "before" : "after"} the change`
                : ""}
              .
            </p>
          )
        ) : (
          <p class="sx-hint faint">
            <code>path:src/</code> <code>/re(try|do)/</code>{" "}
            <code>symbol:send</code> · a capital tells case apart
          </p>
        )}
      </div>
    </>
  );
}

/** A definition found, as a hit: its file, its first line and that line's text. */
const defHit = (d: Def): Hit => ({
  path: d.path,
  line: d.lines[0],
  text: d.text.split("\n")[0] ?? "",
});
