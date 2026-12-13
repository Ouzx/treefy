import { signal, useSignal } from "@preact/signals";
import type { Signal } from "@preact/signals";
import { symbolLines } from "@treefy/core";
import type { ComponentChildren } from "preact";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "preact/hooks";

import {
  Avatar,
  Badge,
  Empty,
  Loading,
  roomy,
  scrollerOf,
  Seg,
  tip as keyTip,
  walk,
} from "../../shared/bits";
import { outlineOf } from "../../shared/box";
import { Crumbs } from "../../shared/Crumbs";
import { body } from "../../shared/derive";
import { bytes, imageSides, kindOf, opens } from "../../shared/files";
import { CodeHistory, Outline } from "../../shared/FileSide";
import { FileTree } from "../../shared/FileTree";
import { FlowTree } from "../../shared/FlowTree";
import { paint, useTokens } from "../../shared/highlight";
import { dragLines, widest } from "../../shared/Hunk";
import {
  Book,
  Code,
  External,
  FileIcon,
  History,
  PanelRight,
  PathIcon,
  Search,
} from "../../shared/icons";
import { inField, which } from "../../shared/keys";
import { parts } from "../../shared/md";
import { model, places } from "../../shared/tree";
import { ago, fuzzy, plural, store as kept } from "../../shared/util";
import { VList } from "../../shared/VList";
import type { VApi } from "../../shared/VList";
import { here, openInEditor, openOnGitHub } from "../../shared/where";
import {
  fileNow,
  go,
  here as viewHere,
  loadReview,
  name,
  patch,
  project,
  readFile,
  reviews,
  route,
  src,
  toast,
} from "../../store";
import { binaryOf, IMAGE_CAP, imageType } from "../../types";
import type { Blame, Side } from "../../types";
import { resolveDoc } from "../docs/Docs";
import { typing } from "../review/Review";
import { SearchPane } from "./Search";

export interface Naming {
  doc: string;
  title: string;
  id: string;
  node: string;
  symbol?: string;
  line?: number;
}

/** `t`, as GitHub's: Files' filter, picked, the sidebar listing files. */
export function filterFiles() {
  const r = route.value;
  if (r.view !== "files") {
    go({ view: "files", entry: r.entry });
  } else if (r.find !== undefined) {
    patch({ find: undefined });
  }
  requestAnimationFrame(() =>
    document.querySelector<HTMLInputElement>(".files-filter")?.select()
  );
}

/** A binary file, shown as what it is: its name, kind and size, and, from the local server, a way to open it on your computer. */
function BinaryFile({
  path,
  size,
  at,
}: {
  path: string;
  size?: number;
  at?: { entry: string; side: Side };
}) {
  return (
    <div class="binfile">
      <PathIcon path={path} size={32} />
      <div class="bin-meta">
        <b class="mono">{path.split("/").at(-1)}</b>
        <span class="faint">
          {kindOf(path)}
          {size !== undefined && size > 0 ? ` · ${bytes(size)}` : ""}
          {at ? ` · the ${at.side} side of this change` : ""}
        </span>
        {src.value.launch && !onDisk(at) && (
          <span class="faint">
            The copy on disk is the working tree's, which may differ from this
            side.
          </span>
        )}
      </div>
      <OpenFile path={path} at={at} />
    </div>
  );
}

/** Whether a file shown is the copy on disk: the working tree's, or a worktree's head. */
const onDisk = (at?: { entry: string; side: Side }) =>
  !at || (at.side === "head" && at.entry.startsWith("worktree:"));

/**
 * From the local server, a button that opens a file in your OS's default app. Only the copy on disk opens: the working tree's, or a
 * worktree's; a snapshot page has none.
 */
function OpenFile({
  path,
  at,
}: {
  path: string;
  at?: { entry: string; side: Side };
}) {
  const s = src.value;
  const [busy, setBusy] = useState(false);
  if (!(s.launch && onDisk(at) && opens(path))) {
    return null;
  }
  return (
    <button
      type="button"
      class="btn primary"
      disabled={busy}
      onClick={() => {
        setBusy(true);
        s.launch!(name.value, path, at?.entry)
          .then(
            () => toast(`Opened ${path} in your default app`),
            (e: unknown) =>
              toast(
                `It didn't open: ${e instanceof Error ? e.message : String(e)}`
              )
          )
          .finally(() => setBusy(false));
      }}
    >
      <External size={14} /> Open on your computer
    </button>
  );
}

/**
 * An image drawn, from the local server: before and after side by side for a modified one, its one side when added or deleted. Each
 * an <img> of the server's bytes, never inlined, so an SVG's script never runs; with its kind, its size and its pixels.
 */
function ImageFile({
  path,
  from,
  status,
  at,
}: {
  path: string;
  from?: string;
  status?: string;
  at?: { entry: string; side: Side };
}) {
  const sides = imageSides(at && status);
  return (
    <div class="imgfile">
      <div class={`img-sides ${sides.length > 1 ? "two" : ""}`}>
        {sides.map((side) => (
          <ImageSide
            key={side ?? "disk"}
            path={side === "base" ? (from ?? path) : path}
            at={at && side && { entry: at.entry, side }}
            label={
              side &&
              (sides.length > 1
                ? side === "base"
                  ? "Before"
                  : "After"
                : side === "base"
                  ? "Deleted"
                  : "Added")
            }
          />
        ))}
      </div>
      <OpenFile path={path} at={at} />
    </div>
  );
}

function ImageSide({
  path,
  at,
  label,
}: {
  path: string;
  at?: { entry: string; side: Side };
  label?: string;
}) {
  // Its size from the file's read: a binary's mark, an SVG's text
  const [text, setText] = useState(() => fileNow(path, at));
  useEffect(() => {
    let live = true;
    setText(fileNow(path, at));
    void readFile(path, at).then((t) => live && setText(t));
    return () => {
      live = false;
    };
  }, [path, at?.entry, at?.side]);
  const [px, setPx] = useState<[number, number]>();
  const [failed, setFailed] = useState(false);
  const size =
    typeof text === "string"
      ? (binaryOf(text)?.size ?? new TextEncoder().encode(text).length)
      : undefined;
  return (
    <figure class="img-side">
      {label && <figcaption class="img-label">{label}</figcaption>}
      <div class="img-stage">
        {text === null ? (
          <span class="faint">Reading…</span>
        ) : text === undefined ? (
          <span class="faint">Not on this side</span>
        ) : size !== undefined && size > IMAGE_CAP ? (
          <span class="faint">
            Too large to draw here: over {bytes(IMAGE_CAP)}
          </span>
        ) : failed ? (
          <span class="faint">It couldn't be drawn</span>
        ) : (
          <img
            src={src.value.image!(name.value, path, at)}
            alt={`${path}${label ? `, ${label.toLowerCase()}` : ""}`}
            class={px ? "in" : ""}
            onLoad={(e) =>
              setPx([
                e.currentTarget.naturalWidth,
                e.currentTarget.naturalHeight,
              ])
            }
            onError={() => setFailed(true)}
          />
        )}
      </div>
      <div class="img-meta faint">
        {kindOf(path)}
        {size === undefined ? "" : ` · ${bytes(size)}`}
        {px?.[0] ? ` · ${px[0]} × ${px[1]} px` : ""}
      </div>
    </figure>
  );
}

/**
 * Files' moving keys: Q and E switch the sidebar between the files and the search; W, A, S and D walk the files' tree, from the file
 * open, or the first, once the tree isn't focused yet; in the search, W and S walk its hits.
 */
function FilesKeys() {
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (inField(e) || document.querySelector(".scrim, :popover-open")) {
        return;
      }
      const k = which(e, ["prevTab", "nextTab", "up", "down", "out", "in"]);
      const tree = document.querySelector<HTMLElement>(".split2 .xtree");
      const hits = document.querySelector(".split2 .sx-body");
      if (!k || (k !== "prevTab" && k !== "nextTab" && !tree && !hits)) {
        return;
      }
      e.preventDefault();
      if (k === "prevTab" || k === "nextTab") {
        const r = route.value;
        patch({ find: r.find === undefined ? "" : undefined });
      } else if (hits) {
        if (k === "up" || k === "down") {
          walk([...hits.querySelectorAll<HTMLElement>("button")], k === "down");
        }
      } else if (!tree!.contains(document.activeElement)) {
        tree!
          .querySelector<HTMLElement>(
            "[data-path][aria-selected=true], [data-path]"
          )
          ?.focus();
      }
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  }, []);
  return null;
}

/** Whether Files shows who last changed each line: its key flips it, for every file, until the page reloads. */
export const blameOn = signal(false);

/** The repo's files as the server last listed them, by project: shown at once, and read again each time Files opens. */
const repoFiles = signal<
  { name: string; files: string[]; cut: boolean } | undefined
>(undefined);
function useRepoFiles() {
  const at = name.value;
  useEffect(() => {
    src.value
      .files?.(at)
      .then((l) => name.value === at && (repoFiles.value = { name: at, ...l }))
      .catch(() => {});
  }, [at]);
  return repoFiles.value?.name === at ? repoFiles.value : undefined;
}

export function Files() {
  const p = project.value!;
  const r = route.value;
  const review = r.entry ? reviews.value.get(r.entry) : undefined;
  useEffect(() => {
    if (r.entry) {
      loadReview(r.entry).catch(() => {});
    }
  }, [r.entry]);
  const named = useMemo(() => {
    const map = new Map<string, Naming[]>();
    for (const f of p.catalog.flows) {
      const m = model(f.tree);
      for (const [id, n] of m.byId) {
        for (const pl of places(n)) {
          const list = map.get(pl.path) ?? [];
          list.push({
            doc: f.path,
            title: f.title,
            id,
            node: m.names.get(id) ?? id,
            symbol: pl.symbol,
            line: pl.line,
          });
          map.set(pl.path, list);
        }
      }
    }
    return map;
  }, [p]);
  const changed = new Set(review?.files.map((f) => f.path) ?? []);
  const known = useMemo(
    () => [...new Set([...named.keys(), ...changed])].sort(),
    [named, review]
  );
  // The whole repo, once the server lists it; a snapshot holds only the files named and changed
  const repoFiles = useRepoFiles();
  const all = useMemo(
    () =>
      repoFiles ? [...new Set([...repoFiles.files, ...known])].sort() : known,
    [repoFiles, known]
  );
  const [q, setQ] = useState("");
  // Filtering a whole repo keeps the best matches, a few hundred, in the tree's order
  const list = useMemo(() => {
    const s = q.trim();
    if (!s) {
      return all;
    }
    const hits = all.flatMap((x) => {
      const m = fuzzy(s, x);
      return m ? [{ x, score: m.score }] : [];
    });
    return hits.length > 400
      ? hits
          .sort((a, b) => b.score - a.score)
          .slice(0, 400)
          .map((h) => h.x)
      : hits.map((h) => h.x);
  }, [q, all]);
  const path = r.file ?? known[0] ?? all[0];
  // A phone shows the files or the file, one at a time; a file opened, from the list or anywhere, shows the file
  const [mobile, setMobile] = useState<"list" | "file">("file");
  useEffect(() => setMobile("file"), [r.file, r.line, r.symbol]);
  // A file opens on the side of the review it's in, else in the working tree
  const open = (f: string) => {
    // The file already open, picked again from the list, shows it all the same
    setMobile("file");
    go({
      ...r,
      view: "files",
      file: f,
      line: undefined,
      symbol: undefined,
      side: changed.has(f) ? (r.side ?? "head") : undefined,
    });
  };
  return (
    <div class="split2" data-mobile={mobile}>
      <FilesKeys />
      <div class="mbar">
        <Seg
          value={mobile}
          onChange={setMobile}
          options={[
            { value: "list", label: "Files" },
            { value: "file", label: path?.split("/").at(-1) ?? "The file" },
          ]}
        />
      </div>
      <aside class="side">
        {/* The sidebar lists the files, or searches the code, as VS Code's explorer and search views */}
        <div
          class="sx-mode"
          {...keyTip("The files, or the search", "prevTab", "nextTab")}
        >
          <Seg
            value={r.find === undefined ? "files" : "search"}
            onChange={(v) =>
              patch({ find: v === "search" ? (r.find ?? "") : undefined })
            }
            options={[
              {
                value: "files",
                label: (
                  <>
                    <Code size={13} /> Files
                  </>
                ),
              },
              {
                value: "search",
                label: (
                  <>
                    <Search size={13} /> Search
                  </>
                ),
              },
            ]}
          />
        </div>
        {r.find === undefined ? (
          <>
            <div class="sh">
              <div class="muted" style={{ fontSize: "var(--text-md)" }}>
                {repoFiles
                  ? `Every file in the repo${repoFiles.cut ? `, the first ${repoFiles.files.length.toLocaleString()}` : ""}; the ones no tree doc names are shaded${review ? ", and a dot marks what this change touches" : ""}.`
                  : `The files tree docs name${review ? ", and the ones this change touches" : ""}.`}
              </div>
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
                  class="input files-filter"
                  style={{ paddingLeft: "32px" }}
                  placeholder="Filter"
                  value={q}
                  onInput={(e) => setQ(e.currentTarget.value)}
                  aria-label="Filter the files"
                />
              </div>
            </div>
            <div
              class="body"
              onPointerOver={(e) => {
                const f = (e.target as Element).closest<HTMLElement>(".xr.file")
                  ?.dataset.path;
                if (f) {
                  void readFile(
                    f,
                    changed.has(f) && r.entry
                      ? { entry: r.entry, side: r.side ?? "head" }
                      : undefined
                  );
                }
              }}
            >
              <FileTree
                key={repoFiles ? "repo" : "named"}
                paths={list}
                current={path}
                all={!!q.trim()}
                folded={!!repoFiles}
                shown={known}
                rowClass={(f) => (repoFiles && !named.has(f) ? "unnamed" : "")}
                onPick={open}
                side={(f) => (
                  <>
                    {changed.has(f) && (
                      <span class="dot green" title="Changed in this review" />
                    )}
                    {named.has(f) && (
                      <span
                        class="n"
                        title={`Named by ${plural(named.get(f)!.length, "node")}`}
                      >
                        {named.get(f)!.length}
                      </span>
                    )}
                  </>
                )}
              />
            </div>
          </>
        ) : (
          <SearchPane named={named} />
        )}
      </aside>
      {path ? (
        <Viewer
          key={`${path}|${r.entry ?? ""}|${r.side ?? ""}`}
          path={path}
          names={named.get(path) ?? []}
          line={r.line}
          to={r.to}
          symbol={r.symbol}
          files={all}
          onFile={open}
        />
      ) : (
        <Empty icon={<FileIcon />} title="No files to show">
          No tree doc names a file yet. Code references look like
          src/job.ts#retry.
        </Empty>
      )}
    </div>
  );
}

function Viewer({
  path,
  names,
  line,
  to,
  symbol,
  files,
  onFile,
}: {
  path: string;
  names: Naming[];
  line?: number;
  to?: number;
  symbol?: string;
  files: readonly string[];
  onFile: (path: string) => void;
}) {
  const r = route.value;
  const review = r.entry ? reviews.value.get(r.entry) : undefined;
  const change = review?.files.find((f) => f.path === path || f.from === path);
  const at =
    r.entry && r.side && change ? { entry: r.entry, side: r.side } : undefined;
  // A file read before draws at once; a new one shows nothing for a moment rather than a spinner, as it rarely takes one
  const [text, setText] = useState<string | undefined | null>(() =>
    fileNow(path, at)
  );
  const [hover, setHover] = useState<number | undefined>();
  // What shows beside the file, its outline or its history, kept in this browser
  const [panel, setPanel] = useState<{
    open: boolean;
    tab: "outline" | "history";
  }>(() => kept.get("treefy:files-panel", { open: true, tab: "outline" }));
  useEffect(() => kept.set("treefy:files-panel", panel), [panel]);
  const body$ = useRef<HTMLDivElement>(null);
  // The arrows scroll the side the keys are on: the files' tree when W and S walk it, else the file you read
  useEffect(() => {
    viewHere.pane = () =>
      roomy(scrollerOf(document.activeElement?.closest(".xtree"))) ??
      body$.current;
    return () => void (viewHere.pane = undefined);
  }, []);
  // The lines picked in the view, by a selection over them: what its history tells of. A selection that ends at a line's very start leaves that line out
  const [picked, setPicked] = useState<[number, number]>();
  useEffect(() => {
    const pick = () => {
      const s = getSelection();
      if (!s || s.isCollapsed || !s.rangeCount) {
        return;
      }
      const r = s.getRangeAt(0);
      const row = (n: Node) =>
        (n instanceof Element ? n : n.parentElement)?.closest<HTMLElement>(
          ".fl"
        );
      const [a, b] = [row(r.startContainer), row(r.endContainer)];
      if (!a || !b || !body$.current?.contains(a) || a.closest(".pk-host")) {
        return;
      }
      const [x, y] = [
        Number(a.dataset.line),
        Number(b.dataset.line) - (r.endOffset === 0 && b !== a ? 1 : 0),
      ];
      setPicked((p) =>
        p?.[0] === Math.min(x, y) && p[1] === Math.max(x, y)
          ? p
          : [Math.min(x, y), Math.max(x, y)]
      );
    };
    document.addEventListener("selectionchange", pick);
    return () => document.removeEventListener("selectionchange", pick);
  }, []);
  useEffect(() => {
    let live = true;
    setText(fileNow(path, at));
    void readFile(path, at).then((t) => live && setText(t));
    return () => {
      live = false;
    };
  }, [path, at?.entry, at?.side]);
  // Blame: who last changed each line, `b` flips it for every file. A step goes to the blame before a change: the file as the
  // commit before it left it, which the blame itself holds, its line there aimed at
  const [blamed, setBlamed] = useState<Blame | string>();
  const [steps, setSteps] = useState<
    { rev: string; path: string; from: number; before: string }[]
  >([]);
  const step = blameOn.value ? steps.at(-1) : undefined;
  useEffect(() => {
    if (!blameOn.value) {
      return setSteps((s) => (s.length ? [] : s));
    }
    if (!src.value.blame) {
      return setBlamed("Blame needs the local server: treefy app.");
    }
    let live = true;
    setBlamed(undefined);
    src.value
      .blame(name.value, step?.path ?? path, step ? { rev: step.rev } : at)
      .then(
        (b) => live && setBlamed(b),
        (e: unknown) =>
          live && setBlamed(e instanceof Error ? e.message : String(e))
      );
    return () => {
      live = false;
    };
  }, [blameOn.value, path, at?.entry, at?.side, step?.rev, step?.path]);
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (typing(e) || document.querySelector(".scrim, :popover-open")) {
        return;
      }
      const k = which(e, ["blame", "filter", "rightPanel"]);
      if (k) {
        e.preventDefault();
        if (k === "blame") {
          blameOn.value = !blameOn.value;
        } else if (k === "rightPanel") {
          setPanel((x) => ({ ...x, open: !x.open }));
        } else {
          filterFiles();
        }
      }
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  }, []);
  const bl = blameOn.value && typeof blamed === "object" ? blamed : undefined;
  // What the view shows: the file, else, a step back, the file before the change, null while it's read
  const shown = step
    ? bl
      ? bl.lines.map((l) => l.text).join("\n")
      : null
    : text;
  // A binary file's bytes never show: what it is, and a way to open it on your computer
  const bin = shown ? binaryOf(shown) : undefined;
  const lines = useMemo(
    () => (bin ? "" : (shown ?? "")).replace(/\n$/, "").split("\n"),
    [shown]
  );
  const cover = useMemo(() => {
    const byLine = new Map<number, Naming[]>();
    const whole: Naming[] = [];
    if (!text || step) {
      return { byLine, whole };
    }
    for (const n of names) {
      const span = n.symbol
        ? symbolLines(text, n.symbol)
        : n.line
          ? ([n.line, n.line] as [number, number])
          : undefined;
      if (!span) {
        whole.push(n);
        continue;
      }
      for (let i = span[0]; i <= span[1]; i++) {
        byLine.set(i, [...(byLine.get(i) ?? []), n]);
      }
    }
    return { byLine, whole };
  }, [text, names, step]);
  const touched = useMemo(() => {
    const set = new Set<number>();
    if (!change || at?.side === "base" || step) {
      return set;
    }
    for (const h of change.hunks) {
      let n = h.new;
      for (const l of body(h.lines)) {
        if (l[0] === "+") {
          set.add(n);
        }
        if (l[0] !== "-") {
          n++;
        }
      }
    }
    return set;
  }, [change, at?.side, step]);
  // The lines to show: a symbol's, else a range or one line; a step back, the line the change started from
  const aim = useMemo(
    (): [number, number] | undefined =>
      step
        ? [step.from, step.from]
        : symbol && text
          ? symbolLines(text, symbol)
          : line
            ? [line, Math.max(to ?? line, line)]
            : undefined,
    [symbol, line, to, text, step]
  );
  const toks = useTokens(
    step?.path ?? path,
    (shown ?? "").replace(/\n$/, ""),
    aim?.[0]
  );
  // A line's HTML, kept by its tokens (lib/highlight.ts#paint): hovering a line renders the file again
  const html = (k: number) => paint(toks[k] ?? [{ text: lines[k] ?? "" }]);
  const list = useRef<VApi>(undefined);
  // A Markdown file reads as it renders, its trees drawn as trees; Source, a line or symbol aimed at, or the blame shows its lines
  const [view, setView] = useState<"preview" | "source">();
  useEffect(() => setView(undefined), [path]);
  const isMd = /\.(md|markdown)$/i.test(path);
  const preview =
    !blameOn.value &&
    !step &&
    (view ?? (line || symbol ? "source" : "preview")) === "preview";
  const prose = isMd && preview;
  // An image drawn, from the server; an SVG's source a press away
  const isSvg = /\.svg$/i.test(path) && !!src.value.image;
  const img =
    !!imageType(path) &&
    !!src.value.image &&
    !blameOn.value &&
    !step &&
    (!isSvg || preview);
  const mdParts = useMemo(
    () => (prose && shown ? parts(shown) : []),
    [prose, shown]
  );
  // In the prose, a wikilink opens its doc and a code reference its file
  const onProse = (e: MouseEvent) => {
    const t = e.target as HTMLElement;
    const wiki = t.closest<HTMLElement>("[data-doc]");
    const cat = project.value?.catalog;
    if (wiki && cat) {
      const to = resolveDoc(cat, wiki.dataset.doc!);
      if (to) {
        go({ view: "docs", doc: to });
      }
      return;
    }
    const ref = t.closest<HTMLElement>("[data-path]");
    if (ref) {
      go({
        view: "files",
        file: ref.dataset.path!,
        line: ref.dataset.line ? Number(ref.dataset.line) : undefined,
        symbol: ref.dataset.symbol,
      });
    }
  };
  useLayoutEffect(() => {
    if (!aim || !shown) {
      return;
    }
    list.current?.show(aim[0] - 1, aim[1] > aim[0] ? "top" : "center");
  }, [aim, shown]);
  // Where `.` opens the editor: the line the pointer was on last, else the one aimed at
  useEffect(
    () => void (here.value = { path, line: aim?.[0] ?? 1, at }),
    [path, aim?.[0], at?.side]
  );
  // The file's outline, and the line at the top of the view: the symbols around it are the breadcrumbs, the ones begun above it stick
  const outline = useMemo(
    () => (shown ? outlineOf(step?.path ?? path, shown) : []),
    [path, shown]
  );
  // The line at the view's top, as the list tells it: only what follows it draws again as it moves (AtTop)
  const top = useSignal(1);
  // The crumbs and the outline follow it a tenth of a second behind, so a fast scroll draws only the scopes held at the top
  const late = useSignal(1);
  const lateBy = useRef(0);
  const follow = (line: number) => {
    top.value = line;
    lateBy.current ||= window.setTimeout(() => {
      lateBy.current = 0;
      late.value = top.value;
    }, 100);
  };
  useEffect(() => () => clearTimeout(lateBy.current), []);
  const toLine = (n: number) => list.current?.show(n - 1, "top");
  const tip = hover === undefined ? undefined : cover.byLine.get(hover);
  // The groups of lines one set of nodes covers, numbered: a hover lights its group by a rule, not by drawing every line again
  const groups = useMemo(() => {
    const out = new Map<Naming[], number>();
    for (const c of cover.byLine.values()) {
      if (!out.has(c)) {
        out.set(c, out.size);
      }
    }
    return out;
  }, [cover]);
  // A line number, pressed or dragged over, refers to those lines in the review session
  const pick = (e: PointerEvent) => dragLines(e, path);
  // A blamed line's commit opens its review, with its flows; what isn't committed yet, the working tree's
  const openCommit = (rev: string) => {
    const here = project.value?.root && `worktree:${project.value.root}`;
    if (!/^0+$/.test(rev)) {
      go({ view: "review", entry: `commit:${rev}` });
    } else if (here && project.value!.entries.some((e) => e.id === here)) {
      go({ view: "review", entry: here });
    }
  };
  // Each commit's age among the file's, newest 100%: its line in the gutter warms with it
  const ages = useMemo(() => {
    const t = Object.values(bl?.commits ?? {}).map(
      (c) => Date.parse(c.date) || Date.now()
    );
    const [lo, hi] = [Math.min(...t), Math.max(...t)];
    return new Map(
      Object.entries(bl?.commits ?? {}).map(([rev, c]) => [
        rev,
        `${hi > lo ? Math.round((((Date.parse(c.date) || hi) - lo) / (hi - lo)) * 100) : 100}%`,
      ])
    );
  }, [bl]);
  const [run, setRun] = useState<string>();
  // The lines, drawn near the view only (ui/VList.tsx), the room as wide as the widest so the view scrolls to its end
  const width = useMemo(() => ({ "--vn": String(widest(lines)) }), [lines]);
  // The same while what it draws is: the view's top line moves as it scrolls, and a new one would draw every row again
  const row = useMemo(
    () => (k: number) => {
      const n = k + 1;
      const c = cover.byLine.get(n);
      const b = bl?.lines[n - 1];
      const who = b && bl!.commits[b.rev];
      const first = b && bl!.lines[n - 2]?.rev !== b.rev;
      return (
        <div
          data-line={n}
          data-cov={c ? groups.get(c) : undefined}
          data-rev={b?.rev}
          class={`fl ${bl ? "blamed" : ""} ${c ? "covered" : ""} ${touched.has(n) ? "changed" : ""} ${aim && n >= aim[0] && n <= aim[1] ? "target" : ""}`}
        >
          {bl && (
            <span
              class={`bl ${first ? "first" : ""}`}
              style={b && { "--age": ages.get(b.rev) }}
              data-rev={b?.rev}
            >
              {first && who && (
                <>
                  <button
                    type="button"
                    class="bl-c"
                    title={`${who.subject}\n${who.author}, ${ago(who.date)}: open its review`}
                    onClick={() => openCommit(b.rev)}
                  >
                    <Avatar name={who.author || "?"} />
                    <span class="bl-s">{who.subject}</span>
                  </button>
                  <span class="bl-t">{ago(who.date)}</span>
                  {who.previous && (
                    <button
                      type="button"
                      class="bl-up"
                      title={`The blame before ${who.short}`}
                      aria-label={`The blame before ${who.short}`}
                      onClick={() =>
                        setSteps((s) => [
                          ...s,
                          {
                            rev: who.previous!.rev,
                            path: who.previous!.path,
                            from: b.from,
                            before: who.short,
                          },
                        ])
                      }
                    >
                      <History size={12} />
                    </button>
                  )}
                </>
              )}
            </span>
          )}
          <span
            class="ln"
            title="Add this line to the review session, or drag for more; shift-click to take the lines up to it"
            onPointerDown={pick}
          >
            {n}
          </span>
          <span class="cov" />
          <span class="src" dangerouslySetInnerHTML={{ __html: html(k) }} />
        </div>
      );
    },
    [lines, toks, cover, groups, touched, aim, path, bl, ages]
  );
  return (
    <section class="viewer">
      <div class="vhead">
        <AtTop top={late}>
          {(t) => (
            <Crumbs
              path={path}
              files={files}
              outline={outline}
              around={aroundOf(outline, t)}
              onFile={onFile}
              onSymbol={(s) =>
                go({
                  ...r,
                  view: "files",
                  file: path,
                  symbol: s.path,
                  line: undefined,
                })
              }
            />
          )}
        </AtTop>
        {at && (
          <Badge tone={at.side === "head" ? "green" : "red"}>
            {at.side === "head" ? "after the change" : "before the change"}
          </Badge>
        )}
        {!at && <Badge>working tree</Badge>}
        <Badge tone="blue">named by {plural(names.length, "node")}</Badge>
        <span class="spacer" />
        {change && (
          <button
            type="button"
            class="btn small"
            onClick={() =>
              go({
                view: "review",
                entry: r.entry,
                file: change.path,
                hunk: change.hunks.length ? 0 : -1,
              })
            }
          >
            <Code size={14} /> Show in the review
          </button>
        )}
        {!src.value.snapshot && project.value?.root && (
          <button
            type="button"
            class="btn small ghost vact"
            {...keyTip("Open in VS Code at the line you're on", "editor")}
            onClick={() => void openInEditor()}
          >
            <External size={13} /> VS Code
          </button>
        )}
        {project.value?.github && (
          <button
            type="button"
            class="btn small ghost vact"
            title="Open this line on GitHub"
            onClick={() => void openOnGitHub()}
          >
            <External size={13} /> GitHub
          </button>
        )}
        {(isMd || isSvg) && (
          <Seg
            value={prose || (isSvg && img) ? "preview" : "source"}
            onChange={(v) => {
              setView(v);
              if (v === "preview") {
                blameOn.value = false;
              }
            }}
            options={[
              { value: "preview", label: "Preview" },
              { value: "source", label: "Source" },
            ]}
          />
        )}
        <button
          type="button"
          class="btn small ghost"
          aria-pressed={blameOn.value}
          {...keyTip("Who last changed each line", "blame")}
          onClick={() => (blameOn.value = !blameOn.value)}
        >
          <History size={13} /> Blame
        </button>
        <button
          type="button"
          class={`iconbtn sm ${panel.open ? "on" : ""}`}
          aria-pressed={panel.open}
          {...keyTip("The file's outline and history", "rightPanel")}
          aria-label="The file's outline and history"
          onClick={() => setPanel({ ...panel, open: !panel.open })}
        >
          <PanelRight size={15} />
        </button>
      </div>
      <div class={`covtip ${step ? "bl-past" : ""}`}>
        {step ? (
          <>
            <History size={13} />
            <span>
              The blame before <b class="mono">{step.before}</b>:{" "}
              <span class="mono">{step.path}</span> as{" "}
              <span class="mono">{step.rev.slice(0, 7)}</span> left it
            </span>
            <span class="spacer" />
            {steps.length > 1 && (
              <button
                type="button"
                class="btn small ghost"
                onClick={() => setSteps(steps.slice(0, -1))}
              >
                Back a step
              </button>
            )}
            <button
              type="button"
              class="btn small"
              onClick={() => setSteps([])}
            >
              Back to now
            </button>
          </>
        ) : typeof blamed === "string" && blameOn.value ? (
          <span class="faint">{blamed}</span>
        ) : tip?.length ? (
          tip.map((n) => (
            <button
              type="button"
              key={`${n.doc}#${n.id}`}
              class="chip link"
              onClick={() => go({ view: "docs", doc: n.doc, node: n.id })}
              title={n.title}
            >
              <Book size={11} /> {n.node}
            </button>
          ))
        ) : cover.whole.length ? (
          <>
            <span>The whole file:</span>
            {cover.whole.map((n) => (
              <button
                type="button"
                key={`${n.doc}#${n.id}`}
                class="chip"
                onClick={() => go({ view: "docs", doc: n.doc, node: n.id })}
              >
                {n.node}
              </button>
            ))}
          </>
        ) : (
          <span class="faint">
            Hover a line with a blue bar to see the nodes that cover it.
          </span>
        )}
      </div>
      <div class="vmain">
        <div
          class="vbody"
          data-at={JSON.stringify({ file: path })}
          data-entry={at?.entry}
          data-side={at?.side}
          ref={body$}
          onMouseLeave={() => setHover(undefined)}
          onMouseOver={(e) => {
            // A peek open under a line is its own code, not that line's
            const n = (e.target as Element).closest(".pk-host")
              ? 0
              : Number(
                  (e.target as Element).closest<HTMLElement>(".fl")?.dataset
                    .line
                );
            if (n && here.value?.line !== n) {
              here.value = { path, line: n, at };
            }
            if (n && n !== hover && cover.byLine.has(n)) {
              setHover(n);
            }
            // Over the blame, the lines of the same commit around it light together
            const rev = (e.target as Element).closest<HTMLElement>(".bl")
              ?.dataset.rev;
            if (rev !== run) {
              setRun(rev);
            }
          }}
        >
          {tip && (
            <style>{`.vbody .fl[data-cov="${groups.get(tip)}"] { background: var(--accent-soft); }`}</style>
          )}
          {run && (
            <style>{`.vbody .fl[data-rev="${run}"] > .bl { background: var(--hover); color: var(--fg-2); }`}</style>
          )}
          <AtTop top={top}>
            {(t) => {
              const stuck = aroundOf(outline, t)
                .filter((s) => s.line < t)
                .slice(-4);
              return (
                stuck.length > 0 && (
                  // The first lines of the scopes the view is inside, held at its top; one pressed scrolls back to it
                  <div class="ss" aria-label="The scopes these lines are in">
                    <div class="ss-in">
                      {stuck.map((s) => (
                        <div
                          key={`${s.path}:${s.line}`}
                          class="ss-l"
                          role="button"
                          tabIndex={0}
                          title={`Back to ${s.path}`}
                          onClick={() => toLine(s.line)}
                          onKeyDown={(e) => e.key === "Enter" && toLine(s.line)}
                        >
                          <span class="ln">{s.line}</span>
                          <span class="cov" />
                          <span
                            class="src"
                            dangerouslySetInnerHTML={{
                              __html: html(s.line - 1),
                            }}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )
              );
            }}
          </AtTop>
          {shown === null ? (
            <Loading
              text={step ? "Reading the blame before…" : "Reading the file…"}
            />
          ) : img && (shown !== undefined || change) ? (
            <ImageFile
              path={path}
              from={change?.from}
              status={change?.status}
              at={at}
            />
          ) : shown === undefined ? (
            <Empty icon={<FileIcon />} title="Not in this snapshot">
              {path} isn't on{" "}
              {at ? `the ${at.side} side of this change` : "disk"}
              {src.value.snapshot ? ", or this page didn’t keep it" : ""}.
            </Empty>
          ) : bin ? (
            <BinaryFile path={path} size={bin.size} at={at} />
          ) : prose ? (
            <div
              class="article prose mdv"
              onClick={onProse as unknown as (e: Event) => void}
            >
              {mdParts.map((p, i) =>
                "tree" in p ? (
                  <div class="treecard" key={i}>
                    <FlowTree
                      tree={model(p.tree).tree}
                      onRef={(pl) =>
                        go({
                          view: "files",
                          file: pl.path,
                          line: pl.line,
                          symbol: pl.symbol,
                        })
                      }
                    />
                  </div>
                ) : (
                  <div key={i} dangerouslySetInnerHTML={{ __html: p.html }} />
                )
              )}
            </div>
          ) : (
            <VList
              key={step?.path ?? path}
              count={lines.length}
              row={row}
              cls="flist"
              api={list}
              style={width}
              onTop={(i) => follow(i + 1)}
            />
          )}
        </div>
        {panel.open && shown && (
          <aside
            class="vside"
            aria-label={panel.tab === "outline" ? "Outline" : "History"}
          >
            <div class="vside-h">
              <Seg
                value={panel.tab}
                onChange={(tab) => setPanel({ ...panel, tab })}
                options={[
                  { value: "outline", label: "Outline" },
                  { value: "history", label: "History" },
                ]}
              />
            </div>
            {panel.tab === "outline" ? (
              <AtTop top={late}>
                {(t) => (
                  <Outline
                    outline={outline}
                    names={names}
                    touched={touched}
                    inView={aroundOf(outline, t).at(-1)}
                    onSymbol={(s) =>
                      go({
                        ...r,
                        view: "files",
                        file: path,
                        symbol: s.path,
                        line: undefined,
                      })
                    }
                    onNode={(n) => go({ view: "docs", doc: n.doc, node: n.id })}
                  />
                )}
              </AtTop>
            ) : (
              <>
                <div class="hx-of">
                  {picked ? (
                    `Lines ${picked[0]}–${picked[1]}`
                  ) : symbol ? (
                    <span class="mono">{symbol}</span>
                  ) : (
                    "The whole file"
                  )}
                  {picked ? (
                    <button
                      type="button"
                      class="linkish"
                      onClick={() => setPicked(undefined)}
                    >
                      the whole file
                    </button>
                  ) : (
                    <span class="faint">· select lines for theirs</span>
                  )}
                </div>
                <CodeHistory
                  asks={[
                    picked
                      ? { path, lines: picked }
                      : symbol
                        ? { path, symbol }
                        : { path },
                  ]}
                  at={at}
                />
              </>
            )}
          </aside>
        )}
      </div>
    </section>
  );
}

/** The symbols around a line of a file's outline: the scopes it is inside, outermost first. */
const aroundOf = (outline: ReturnType<typeof outlineOf>, line: number) =>
  outline.filter((s) => s.line <= line && line <= s.end);

/** What follows the line at the view's top (`top`): drawn again alone as the line moves, never the whole view. */
function AtTop({
  top,
  children,
}: {
  top: Signal<number>;
  children: (line: number) => ComponentChildren;
}) {
  return <>{children(top.value)}</>;
}
