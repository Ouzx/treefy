import type { ComponentChildren, VNode } from "preact";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "preact/hooks";

import { follow } from "./camera";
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

/** How many rows are laid out together, as they come near the view (filetree.css, .xrows): about a screen of them. */
const STRETCH = 40;

/**
 * Files as VS Code's explorer lists them: folders that fold, a chain of lone folders as one, folders first, a guide down each level,
 * each file and folder with its icon from Charmed Icons, picked as VS Code picks it, and the arrow keys walking it as they do there.
 * Rows out of sight are neither styled nor laid out, so a change of thousands of files opens as one of ten does.
 */
export function FileTree({
  paths,
  current,
  onPick,
  side,
  says,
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
  /**
   * The same in a word or two, `done` the first where the file is dealt with: a row that says what it said, of what it said it `of`,
   * isn't drawn again.
   */
  says?: { of: unknown; row: (path: string) => string };
  /** Every folder open, as while filtering. */
  all?: boolean;
  /** Folders start closed, as in a whole repo, but the ones that hold `shown`. */
  folded?: boolean;
  shown?: readonly string[];
  /** A slim title on the row that holds its fold, as "4 files". */
  title?: string;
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
      follow(
        box.current?.querySelector(`[data-path="${CSS.escape(current)}"]`)
      );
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
    // The tree's alone: the view around it walks its own list on the same keys
    e.preventDefault();
    e.stopPropagation();
  };
  // Each row as last drawn, passed over while it says the same
  const drawn = useRef(
    new Map<string, { sig: string; of: unknown; v: VNode }>()
  );
  // One no longer in the tree is let go: it would hold the whole review it was drawn from
  useLayoutEffect(() => {
    if (drawn.current.size > rows.length) {
      const here = new Set(rows.map((r) => r.path));
      for (const path of drawn.current.keys()) {
        if (!here.has(path)) {
          drawn.current.delete(path);
        }
      }
    }
  });
  const onRow = useRef({ flip, onPick });
  onRow.current = { flip: (path) => !all && flip(path), onPick };
  const row = (r: Row, j: number): VNode => {
    const said = r.dir ? "" : says?.row(r.path);
    const of = r.dir ? undefined : says?.of;
    const on = r.path === current;
    const grow = grows[j];
    const sig = [r.dir, r.depth, r.open, on, grow, said].join(" ");
    const was = drawn.current.get(r.path);
    if (said !== undefined && was?.sig === sig && was.of === of) {
      return was.v;
    }
    const cls = `${r.dir ? "dir" : "file"} ${on ? "on" : ""} ${grow === undefined ? "" : "grow"}`;
    const style = { "--d": r.depth, "--i": grow };
    const v = r.dir ? (
      <button
        type="button"
        key={`d:${r.path}`}
        data-path={r.path}
        class={`xr ${cls}`}
        style={style}
        role="treeitem"
        aria-level={r.depth + 1}
        aria-expanded={r.open}
        title={r.path}
        onClick={() => onRow.current.flip(r.path)}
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
        class={`xr ${cls} ${said?.startsWith("done") ? "done" : ""}`}
        style={style}
        role="treeitem"
        aria-level={r.depth + 1}
        aria-selected={on}
        title={r.path}
        onClick={() => onRow.current.onPick(r.path)}
      >
        {levels(r.depth)}
        <PathIcon path={r.path} />
        <span class="xn">{r.name}</span>
        {side && <span class="xs">{side(r.path)}</span>}
      </button>
    );
    drawn.current.set(r.path, { sig, of, v });
    return v;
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
        <div class={`xbar ${title ? "titled" : ""}`}>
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
      {Array.from({ length: Math.ceil(rows.length / STRETCH) }, (_, i) => {
        const some = rows.slice(i * STRETCH, (i + 1) * STRETCH);
        return (
          <div
            key={i}
            class="xrows"
            role="presentation"
            style={{ "--n": some.length }}
          >
            {some.map((r, j) => row(r, i * STRETCH + j))}
          </div>
        );
      })}
    </div>
  );
}
