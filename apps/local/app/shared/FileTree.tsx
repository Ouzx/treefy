import type { ComponentChildren } from "preact";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "preact/hooks";

import { fileTree } from "./files";
import type { Dir } from "./files";
import { ChevronRight, FoldAll, PathIcon, UpDown } from "./icons";
import { which } from "./keys";
import { toggle } from "./util";

interface Row {
  dir: boolean;
  path: string;
  name: string;
  depth: number;
  open?: boolean;
}

/** The rows a tree shows: each folder, then what it holds while it is open; then the files. */
function rowsOf(d: Dir, isOpen: (path: string) => boolean, depth = 0): Row[] {
  return [
    ...d.dirs.flatMap((x) => {
      const open = isOpen(x.path);
      return [
        { dir: true, path: x.path, name: x.name, depth, open },
        ...(open ? rowsOf(x, isOpen, depth + 1) : []),
      ];
    }),
    ...d.files.map((f) => ({
      dir: false,
      path: f,
      name: f.slice(f.lastIndexOf("/") + 1),
      depth,
    })),
  ];
}

/** The folders a path is in, outermost first. */
const foldersOf = (path: string) =>
  path
    .split("/")
    .slice(0, -1)
    .map((_, i, parts) => parts.slice(0, i + 1).join("/"));

/** The lines of the levels above a row, one each. */
const levels = (depth: number) =>
  Array.from({ length: depth }, (_, k) => (
    <i key={k} class="xg" style={{ "--k": k }} />
  ));

/**
 * Files as VS Code's explorer lists them: folders that fold, a chain of lone folders as one, folders first, a guide down each level,
 * each file and folder with its icon from Charmed Icons, picked as VS Code picks it, and the arrow keys walking it as they do there.
 */
export function FileTree({
  paths,
  current,
  onPick,
  side,
  rowClass,
  all,
  folded,
  shown = [],
  title,
}: {
  paths: readonly string[];
  current?: string;
  onPick: (path: string) => void;
  /** What a file's row shows at its end. */
  side?: (path: string) => ComponentChildren;
  rowClass?: (path: string) => string;
  /** Every folder open, as while filtering. */
  all?: boolean;
  /** Folders start closed, as in a whole repo, but the ones that hold `shown`. */
  folded?: boolean;
  shown?: readonly string[];
  /** A slim title on the row that holds its fold: a panel's own, as "4 files". */
  title?: ComponentChildren;
}) {
  const tree = useMemo(() => fileTree(paths), [paths]);
  // Its folders, and how many deep they go
  const [dirs, deep] = useMemo(() => {
    const out: string[] = [];
    const walk = (d: Dir): number =>
      Math.max(0, ...d.dirs.map((x) => (out.push(x.path), 1 + walk(x))));
    return [out, walk(tree)] as const;
  }, [tree]);
  // The folders flipped from how they start: closed ones when they start open, open ones when folded
  const [flipped, setFlipped] = useState<ReadonlySet<string>>(
    () =>
      new Set(
        folded
          ? [...shown, ...(current ? [current] : [])].flatMap(foldersOf)
          : []
      )
  );
  const isOpen = (path: string) => !!all || flipped.has(path) === !!folded;
  // The file shown stays in sight: the folders it is in open
  useEffect(() => {
    if (!current) {
      return;
    }
    const up = foldersOf(current);
    setFlipped((c) =>
      up.every((d) => c.has(d) === !!folded)
        ? c
        : new Set(
            folded ? [...c, ...up] : [...c].filter((d) => !up.includes(d))
          )
    );
  }, [current]);
  const rows = rowsOf(tree, isOpen);
  const fold = dirs.length > 0 && !all;
  const open = dirs.some(isOpen);
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (current) {
      box.current
        ?.querySelector(`[data-path="${CSS.escape(current)}"]`)
        ?.scrollIntoView({ block: "nearest" });
    }
  }, [current, tree]);
  // The folder opened last: what it holds grows in under it, a beat apart
  const grew = useRef<string | undefined>(undefined);
  const flip = (path: string) => {
    grew.current = isOpen(path) ? undefined : path;
    setFlipped((c) => toggle(c, path));
  };
  const foldAll = (open: boolean) => (
    (grew.current = undefined),
    setFlipped(new Set(open === !!folded ? dirs : []))
  );
  let k = 0;
  const grows = rows.map((r) =>
    grew.current && r.path.startsWith(`${grew.current}/`) ? k++ : undefined
  );
  // Up and down walk the rows; right opens a folder, then goes into it, or opens a file; left closes it, then goes up to the folder above
  const keys = (e: KeyboardEvent) => {
    const list = [
      ...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>(
        "[data-path]"
      ),
    ];
    const i = list.indexOf(document.activeElement as HTMLElement);
    const row = rows[i];
    if (i === -1 || !row) {
      return;
    }
    const to = (k: number) =>
      list[Math.max(0, Math.min(list.length - 1, k))]?.focus();
    // W A S D walk it as the arrows do
    const key = which(e, ["up", "down", "out", "in"]);
    if (key === "down") {
      to(i + 1);
    } else if (key === "up") {
      to(i - 1);
    } else if (e.key === "Home") {
      to(0);
    } else if (e.key === "End") {
      to(list.length - 1);
    } else if (key === "in" && row.dir) {
      row.open ? to(i + 1) : flip(row.path);
    } else if (key === "in") {
      onPick(row.path);
    } else if (key === "out") {
      if (row.dir && row.open && !all) {
        flip(row.path);
      } else {
        const up = rows.findLastIndex(
          (r, k) => k < i && r.dir && r.depth === row.depth - 1
        );
        if (up !== -1) {
          to(up);
        }
      }
    } else {
      return;
    }
    // The tree's alone: the view around it (Review's, Diff's) walks its own list on the same keys
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <div
      class="xtree"
      role="tree"
      ref={box}
      style={{ "--deep": deep }}
      onKeyDown={keys}
    >
      {/* One fold, as its folders stand: any open, it folds them all; all folded, it opens them; beside its title, if it has one */}
      {(title || fold) && (
        <div class="xbar">
          {title && <span class="xtitle">{title}</span>}
          {fold && (
            <button
              type="button"
              class="iconbtn"
              title={open ? "Fold all folders" : "Unfold all folders"}
              aria-label={open ? "Fold all folders" : "Unfold all folders"}
              onClick={() => foldAll(!open)}
            >
              {open ? <FoldAll size={14} /> : <UpDown size={14} />}
            </button>
          )}
        </div>
      )}
      {rows.map((r, j) =>
        r.dir ? (
          <button
            type="button"
            key={`d:${r.path}`}
            data-path={r.path}
            class={`xr dir ${grows[j] === undefined ? "" : "grow"}`}
            style={{ "--d": r.depth, "--i": grows[j] }}
            role="treeitem"
            aria-level={r.depth + 1}
            aria-expanded={r.open}
            title={r.path}
            onClick={() => !all && flip(r.path)}
          >
            {levels(r.depth)}
            <ChevronRight size={14} class={`xchev ${r.open ? "open" : ""}`} />
            <PathIcon path={r.path} folder open={r.open} />
            <span class="xn">{r.name}</span>
          </button>
        ) : (
          <button
            type="button"
            key={r.path}
            data-path={r.path}
            data-at={JSON.stringify({ file: r.path })}
            class={`xr file ${r.path === current ? "on" : ""} ${grows[j] === undefined ? "" : "grow"} ${rowClass?.(r.path) ?? ""}`}
            style={{ "--d": r.depth, "--i": grows[j] }}
            role="treeitem"
            aria-level={r.depth + 1}
            aria-selected={r.path === current}
            title={r.path}
            onClick={() => onPick(r.path)}
          >
            {levels(r.depth)}
            <PathIcon path={r.path} />
            <span class="xn">{r.name}</span>
            {side && <span class="xs">{side(r.path)}</span>}
          </button>
        )
      )}
    </div>
  );
}
