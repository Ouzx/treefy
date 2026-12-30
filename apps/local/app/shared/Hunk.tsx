import { signal } from "@preact/signals";
import type { Doubted, Hunk, TourStep } from "@treefy/core";
import type { RefObject } from "preact";
import { useEffect, useMemo } from "preact/hooks";

import {
  fromHere,
  noteRefs,
  noting,
  sessionOpen,
  settings,
  writeNote,
} from "../store";
import type { Anchor } from "../types";
import { LineCall } from "./AgentCall";
import { body } from "./derive";
import { callPins, pinnedRows } from "./first";
import { paint, useTokens } from "./highlight";
import {
  columns,
  numbered,
  pin,
  positions,
  rewritten,
  sideRows,
} from "./lines";
import type { Ctx, Sides } from "./lines";
import { respaced } from "./moves";
import { hidden } from "./NoiseMenu";
import { resizeDrag } from "./scroll";
import { tip } from "./Tip";
import { store as kept, plural } from "./util";
import { VList } from "./VList";
import { wordMarks } from "./words";

export const PICK =
  "A note for your agent on this line, or drag for more; shift-click takes the lines up to this one";

/**
 * Whether the pane the changes are listed in is wide enough, 900 pixels, for a rewritten hunk to open old beside new. Only crossing
 * that width renders the changes again, so dragging the panels' line stays as smooth as it was.
 */
export const paneWide = signal(false);
export function useWidth(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) {
      return;
    }
    const look = new ResizeObserver(
      () => (paneWide.value = el.clientWidth >= 900)
    );
    look.observe(el);
    return () => look.disconnect();
  }, []);
}

/** The changes turned old beside new, or back, by hand (v), by key; the rest are side by side when rewritten in a wide pane. */
export const sides = signal<ReadonlyMap<string, boolean>>(new Map());
export const sideOf = (key: string, h: Hunk) =>
  // The pane's width last: a change it says nothing of isn't drawn again as the width is known
  sides.value.get(key) ?? (rewritten(body(h.lines)) && paneWide.value);
/** Whether a hunk has lines before the change and after it, so it turns old beside new: an added or deleted file's never does. */
export const twoSided = (h: Hunk) => h.oldLines > 0 && h.newLines > 0;

const MORE = {
  up: { sign: "↑", where: "above this change", key: "moreUp" },
  down: { sign: "↓", where: "below this change", key: "moreDown" },
  both: { sign: "↕", where: "between these changes", key: "moreDown" },
} as const;

/**
 * A row that shows what the change left alone above a hunk, below it or between two, all of it in one press; gone once it's open. How
 * many are left below is known once the file is read: till then it promises no number.
 */
export function MoreLines({
  dir,
  left,
  onMore,
}: {
  dir: keyof typeof MORE;
  left?: number;
  onMore: (e: MouseEvent) => void;
}) {
  const { sign, where, key } = MORE[dir];
  return (
    <button
      type="button"
      class={`cmore ${dir}`}
      onClick={onMore}
      {...tip(`Show the file's lines ${where}`, key)}
    >
      <span class="cma">{sign}</span>
      {left === undefined ? "More lines" : plural(left, "line")}
    </button>
  );
}

/** The widest of some lines of code in columns, tabs as wide as the settings say: a long list's room is as wide from its first row. */
export const widest = (texts: Iterable<string>) => {
  const tab = settings.value.tabWidth;
  let n = 0;
  for (const t of texts) {
    n = Math.max(n, columns(t, tab));
  }
  return n;
};

/**
 * Lines the change left alone, shown around a hunk: numbered on both sides, highlighted as the file whole after the change, a line by
 * its number (ADR-123), else as one block, each line pickable as the hunk's are; side by side, on both.
 */
export function CtxRows({
  path,
  rows,
  pick,
  split,
  file,
}: {
  path: string;
  rows: Ctx[];
  pick: (e: PointerEvent) => void;
  split?: boolean;
  /** The file whole on each side, its lines' colors read from it. */
  file?: Sides;
}) {
  const toks = useTokens(
    path,
    file ? file.head : rows.map((r) => r.text).join("\n"),
    file?.at[1]
  );
  const wrap = split || settings.value.wrap;
  // Where lines wrap, how many lines each fills before it is drawn; else the room the widest needs
  const [lens, width] = useMemo(() => {
    const tab = settings.value.tabWidth;
    return wrap
      ? [rows.map((r) => columns(r.text, tab)), undefined]
      : [undefined, { "--vn": String(widest(rows.map((r) => r.text))) }];
  }, [rows, wrap, settings.value.tabWidth]);
  const src = (r: Ctx, k: number) => (
    <span
      class="src"
      dangerouslySetInnerHTML={{
        __html: paint(toks[file ? r.new - 1 : k] ?? [{ text: r.text }]),
      }}
    />
  );
  const row = split
    ? (k: number) => {
        const r = rows[k]!;
        return (
          <div class="sbs">
            {[r.old, r.new].map((n, side) => (
              <div
                key={side}
                class="cl half xtra"
                data-pos={r.new}
                data-line={side ? r.new : undefined}
              >
                <span class="ln" onPointerDown={pick}>
                  {n}
                </span>
                <span class="mk" />
                {src(r, k)}
              </div>
            ))}
          </div>
        );
      }
    : (k: number) => {
        const r = rows[k]!;
        return (
          <div class="cl xtra" data-line={r.new} data-pos={r.new}>
            <span class="ln" onPointerDown={pick}>
              {r.old}
            </span>
            <span class="ln" onPointerDown={pick}>
              {r.new}
            </span>
            <span class="mk" />
            {src(r, k)}
          </div>
        );
      };
  return (
    <VList
      count={rows.length}
      row={row}
      cls={`lines ${split ? "split" : ""}`}
      wrap={wrap}
      lens={lens}
      style={width}
      keyOf={(k) => rows[k]!.new}
    />
  );
}

/** Old beside new's share for the old side, kept in this browser: a drag on the line between them sets it, a double click puts it back. */
const SPLIT = "treefy:split";
const setSplit = (pct?: number) =>
  pct === undefined
    ? document.documentElement.style.removeProperty("--split")
    : document.documentElement.style.setProperty("--split", `${pct}%`);
if (typeof document !== "undefined" && kept.get<number | null>(SPLIT, null)) {
  setSplit(kept.get(SPLIT, 50));
}
function gripDrag(e: PointerEvent) {
  const box = (e.currentTarget as HTMLElement).parentElement!;
  let pct = kept.get(SPLIT, 50);
  resizeDrag(e, {
    move: (m) => {
      const r = box.getBoundingClientRect();
      pct = Math.round(
        Math.min(80, Math.max(20, ((m.clientX - r.left) / r.width) * 100))
      );
      setSplit(pct);
    },
    end: () => kept.set(SPLIT, pct),
    reset: gripReset,
  });
}
const gripReset = () => (setSplit(), kept.set(SPLIT, null));

/** The lines a node's link names, on one side of a change, and what to say of them: lit, the node and its reference in their numbers' tip. */
export interface Focus {
  side: "+" | "-";
  first: number;
  last: number;
  title: string;
}

/** A line number's tip: what lit it, if the node's link names it, then how to pick it. */
export const pickTip = (lit: boolean, focus?: Focus) =>
  lit && focus ? `${focus.title}\n${PICK}` : PICK;

/** A hunk's text before the change and after it, each side one block, so a comment or a string over lines highlights right. */
export const sidesOf = (lines: readonly string[]) =>
  ["+", "-"].map((not) =>
    lines
      .filter((l) => l[0] !== not)
      .map((l) => l.slice(1))
      .join("\n")
  ) as [before: string, after: string];

/**
 * A hunk old beside new: the lines before the change on the left, after it on the right, each removed run beside the added run after
 * it, words marked and each side colored as in one column; more of the file around it the same way. As in one column, the lines a
 * link names are lit, and with whitespace hidden (⇧V) a line only re-indented reads as unchanged, on both sides. The pre-review's
 * calls and the agent's doubts on its lines pin to the first of them, on the side after the change, as the agent's mark that opens
 * them.
 */
export function Split({
  path,
  h,
  focus,
  doubted,
  calls,
  file,
}: {
  path: string;
  h: Hunk;
  /** The lines the node's link names, on one side: lit. */
  focus?: Focus;
  /** The agent's doubts on lines of it: tinted on the new side, and pinned. */
  doubted?: readonly Doubted[];
  /** The pre-review's calls on lines of it. */
  calls?: readonly TourStep[];
  /** The file whole on each side, its lines' colors read from it. */
  file?: Sides;
}) {
  const lines = useMemo(() => body(h.lines), [h]);
  const [oldCode, newCode] = useMemo(() => sidesOf(lines), [lines]);
  const before = useTokens(path, file ? file.base : oldCode, file?.at[0]);
  const after = useTokens(path, file ? file.head : newCode, file?.at[1]);
  const words = useMemo(() => wordMarks(lines), [lines]);
  const nums = useMemo(() => numbered(lines, h.old, h.new), [lines]);
  const pos = useMemo(() => positions(lines, h.new), [lines]);
  const rows = useMemo(() => sideRows(lines), [lines]);
  // A removed line beside the added one that is it but for spaces: one row, as respaced pairs them
  const ws = hidden.value.includes("space");
  const same = useMemo(
    () => (ws ? respaced(lines, path) : new Map<number, number>()),
    [lines, path, ws]
  );
  const pins = useMemo(
    () =>
      callPins(
        rows.map(([, b]) => (b === undefined ? undefined : nums[b]!.new)),
        calls ?? [],
        doubted
      ),
    [rows, calls, doubted]
  );
  // The rows they cover, your agent's edge down them, each naming its block, which a hover lights (shared/AgentCall.tsx#LineCall)
  const agent = useMemo(() => pinnedRows(pins), [pins]);
  const lens = useMemo(() => {
    const tab = settings.value.tabWidth;
    const w = (i?: number) => (i === undefined ? 0 : columns(lines[i]!, tab));
    return rows.map(([a, b]) => Math.max(w(a), w(b)));
  }, [rows]);
  const pick = (e: PointerEvent) => dragLines(e, path);
  // Whether a line's number on the link's side is one it names
  const named = (i: number | undefined) => {
    const n =
      i === undefined || !focus
        ? undefined
        : focus.side === "+"
          ? nums[i]!.new
          : nums[i]!.old;
    return n !== undefined && n >= focus!.first && n <= focus!.last;
  };
  // A row's sign on one side: +, −, none for a line left alone or only re-indented, nothing where that side has no line
  const markOf = (k: number, side: 0 | 1) => {
    const ab = rows[k];
    const i = ab?.[side];
    if (!ab || i === undefined) {
      return undefined;
    }
    const plain =
      ab[0] !== undefined && ab[1] !== undefined && same.get(ab[1]) === ab[0];
    return plain ? " " : lines[i]![0];
  };
  const half = (
    k: number,
    side: "-" | "+",
    lit: boolean,
    pin?: { calls: TourStep[]; doubts: Doubted[] }
  ) => {
    const at = side === "-" ? 0 : 1;
    const i = rows[k]![at];
    if (i === undefined) {
      return <div class="cl half none" />;
    }
    const l = lines[i]!;
    const r = nums[i]!;
    const mark = markOf(k, at)!;
    const plain = mark === " " && l[0] !== " ";
    const toks =
      side === "-"
        ? before[file ? r.old! - 1 : r.before!]
        : after[file ? r.new! - 1 : r.after!];
    // The first and last rows of a run of changed lines on this side, which draw its hairlines; none at the block's own top or
    // foot, where the card's edge, its header's or a bar's already is
    const run = `${mark !== " " && k > 0 && markOf(k - 1, at) !== mark ? "rt" : ""} ${mark !== " " && k < rows.length - 1 && markOf(k + 1, at) !== mark ? "rb" : ""}`;
    return (
      <div
        class={`cl half ${mark === "-" ? "del" : mark === "+" ? "add" : ""} ${run} ${plain ? "wsq" : ""} ${lit ? "hl" : ""}`}
        data-pos={pos[i]}
        data-line={side === "+" ? r.new : undefined}
      >
        {pin && <LineCall calls={pin.calls} doubts={pin.doubts} />}
        <span class="ln" onPointerDown={pick} title={pickTip(lit, focus)}>
          {side === "-" ? r.old : r.new}
        </span>
        <span class="mk">{mark === "-" ? "−" : mark === "+" ? "+" : ""}</span>
        <span
          class="src"
          dangerouslySetInnerHTML={{
            __html: paint(
              toks ?? [{ text: l.slice(1) }],
              plain ? undefined : words.get(i)
            ),
          }}
        />
      </div>
    );
  };
  const row = (k: number) => {
    const [a, b] = rows[k]!;
    // A line only re-indented is one line: either side's number lights both
    const plain = a !== undefined && b !== undefined && same.get(b) === a;
    const both = plain && (named(a) || named(b));
    const pin = pins.get(k);
    return (
      <div class={`sbs ${agent.has(k) ? "agt" : ""}`} data-pin={agent.get(k)}>
        {half(k, "-", both || named(a), b === undefined ? pin : undefined)}
        {half(k, "+", both || named(b), pin)}
      </div>
    );
  };
  return (
    <VList
      count={rows.length}
      row={row}
      cls="lines split"
      wrap
      lens={lens}
      head={
        <div
          class="sgrip"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize old beside new"
          title="Drag to resize old beside new; a double click puts it back"
          onPointerDown={gripDrag}
        />
      }
    />
  );
}

/** The lines noted last by their numbers, for shift to stretch. */
let last: Anchor[] = [];

/**
 * A press on a line number picks lines for a note: dragging over more takes them all, lit as it goes, and letting go writes a note on
 * them there, lit till its box closes, or puts them in the one written in the session's window, where they glow a moment; shift takes
 * the lines from the place picked last in that file. A row names its line in data-pos, else data-line. Only classes change as it
 * moves, so nothing renders again until it ends.
 */
export function dragLines(e: PointerEvent, file: string) {
  const rowAt = (el: Element | null) =>
    el?.closest<HTMLElement>("[data-pos], [data-line]") ?? undefined;
  const lineOf = (row: HTMLElement) =>
    Number(row.dataset.pos ?? row.dataset.line);
  const knob = e.currentTarget as HTMLElement;
  const first = rowAt(knob);
  const box = first?.parentElement?.closest<HTMLElement>(".lines, .vbody");
  if (!first || !box || e.button !== 0) {
    return;
  }
  e.preventDefault();
  const a = lineOf(first);
  let b = a;
  let to = first;
  /** What the rows from the first to the last say, where the change took them all out; none for any other. */
  const gone = () => {
    // Old beside new, the other side's rows lie between them
    const rows = [...box.querySelectorAll<HTMLElement>(".cl")].filter(
      (r) => !(r.matches(".half") && r.dataset.line)
    );
    const [i, j] = [rows.indexOf(first), rows.indexOf(to)];
    const its = rows.slice(Math.min(i, j), Math.max(i, j) + 1);
    return i >= 0 && j >= 0 && its.every((r) => r.matches(".del"))
      ? its.map((r) => r.querySelector(".src")?.textContent ?? "").join("\n")
      : undefined;
  };
  const lit = new Set<HTMLElement>();
  const light = (lo: number, hi: number, cls = "lpick") => {
    for (const r of lit) {
      if (!(lineOf(r) >= lo && lineOf(r) <= hi)) {
        (r.classList.remove(cls), lit.delete(r));
      }
    }
    for (let n = lo; n <= hi; n++) {
      for (const r of box.querySelectorAll<HTMLElement>(
        `[data-pos="${n}"], [data-line="${n}"]`
      )) {
        if (!lit.has(r)) {
          (r.classList.add(cls), lit.add(r));
        }
      }
    }
  };
  const move = (m: PointerEvent) => {
    const r = rowAt(document.elementFromPoint(m.clientX, m.clientY));
    if (r && box.contains(r)) {
      to = r;
      if (lineOf(r) !== b) {
        ((b = lineOf(r)), light(Math.min(a, b), Math.max(a, b)));
      }
    }
  };
  const up = () => {
    knob.removeEventListener("pointermove", move);
    document.documentElement.classList.remove("picking");
    for (const r of lit) {
      r.classList.remove("lpick");
    }
    lit.clear();
    if (!sessionOpen.value) {
      const was = e.shiftKey ? last[0] : undefined;
      last = pin(last, file, a, b, e.shiftKey, fromHere, gone()).slice(-1);
      const [lo, hi] = last[0]!.lines!;
      light(lo, hi);
      const end = [...lit].find((r) => lineOf(r) === hi);
      writeNote(last[0], end?.querySelector(".ln") ?? knob, was);
      const mine = noting.peek();
      const done = noting.subscribe((n) => {
        if (n !== mine) {
          for (const r of lit) {
            r.classList.remove("lpick");
          }
          done();
        }
      });
      return;
    }
    noteRefs.value = pin(
      noteRefs.value,
      file,
      a,
      b,
      e.shiftKey,
      fromHere,
      gone()
    );
    // What went in glows a moment, the lines a shift stretched to included
    const [lo, hi] = noteRefs.value.at(-1)?.lines ?? [a, b];
    light(lo, hi, "lpinned");
    const glowing = [...lit];
    setTimeout(
      () => glowing.forEach((r) => r.classList.remove("lpinned")),
      700
    );
  };
  knob.setPointerCapture(e.pointerId);
  knob.addEventListener("lostpointercapture", up, { once: true });
  if (e.shiftKey) {
    return;
  }
  light(a, a);
  document.documentElement.classList.add("picking");
  knob.addEventListener("pointermove", move);
}
