import { symbolLines } from "@treefy/core";
import type { FileChange, Hunk } from "@treefy/core";
import type { ComponentChildren, RefObject } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";

import {
  CtxRows,
  dragLines,
  MoreLines,
  Split,
  twoSided,
} from "../../shared/Hunk";
import {
  ALL,
  askFor,
  baseOf,
  gapsOf,
  opened,
  startAsk,
} from "../../shared/lines";
import type { Ctx, Gap, Sides } from "../../shared/lines";
import { where } from "../../shared/marks";
import { holdView, scrollerOf } from "../../shared/scroll";
import { plural } from "../../shared/util";
import { readFile, settings, shown, toast } from "../../store";
import { Lines } from "./Lines";

/** A file's lines being read, and once read, null where it can't be. */
interface Read {
  text?: string[] | null;
  read: Promise<string[] | null>;
}
/**
 * Each changed file's lines as read, by the review's file that holds them (a review read again, a new head, holds new ones): read
 * once however often its cards draw, and drawn at once by a card drawn again.
 */
const lines = new WeakMap<FileChange, Read>();
const NONE: string[][] = [];
const NAMES: string[] = [];

/** Reads a changed file after its change, once however many ask. */
function readOnce(f: FileChange): Read {
  let kept = lines.get(f);
  if (!kept) {
    const entry = shown.value;
    const k: Read = {
      read: readFile(
        f.path,
        entry ? { entry, side: "head" } : undefined,
        true
      ).then(
        (t) =>
          (k.text = t === undefined ? null : t.replace(/\n$/, "").split("\n"))
      ),
    };
    lines.set(f, (kept = k));
  }
  return kept;
}
/**
 * A changed file's lines after its change where they're wanted: undefined till they're first read, null where they can't be. Read again, as
 * after any commit, the ones before stand till the new ones come, so what's read by them never goes and comes back.
 */
export function useText(f: FileChange, want: boolean) {
  const [, come] = useState(0);
  // Whoever read it: another card's, as a step's come back to, is there already
  const [last] = useState<{ text?: string[] | null }>(() => ({}));
  const text = want ? lines.get(f)?.text : null;
  if (want && text !== undefined) {
    last.text = text;
  }
  useEffect(() => {
    if (text !== undefined) {
      return;
    }
    let live = true;
    void readOnce(f).read.then(() => live && come((n) => n + 1));
    return () => {
      live = false;
    };
  }, [f, text === undefined]);
  return text === undefined ? last.text : text;
}

/** Whether a card has come within a screen of its pane's view, once and for good. */
export function useNear(card: RefObject<Element | null>) {
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (near) {
      return;
    }
    const sight = new IntersectionObserver(
      (seen) => seen.some((e) => e.isIntersecting) && setNear(true),
      { root: scrollerOf(card.current), rootMargin: "100% 0px" }
    );
    sight.observe(card.current!);
    return () => sight.disconnect();
  }, [near]);
  return near;
}

/**
 * The file around a card's changes, read from its side after the change: with the whole file (the setting "Unchanged lines", or Alt
 * and V), at once, every gap open and its row gone; around the changes, when first asked for, a press opening a whole gap. Only
 * for a file the change modified, none for one that became a link, whose one hunk is all there is; one that can't be read is said
 * only when asked for. Read before you ask either way, so its lines take their colors from the file whole on each side, its side
 * before the change rebuilt from it (ADR-123): as the card first draws with the whole file, else once it's `near` the view
 * (ADR-150), so a change of 150 files reads the ones you come to. Read since your last check (since.ts), a file is the review's `of` with
 * other changes, and the same text. A function its card reads whole (`fns`) opens with it.
 */
export function useGaps(
  f: FileChange,
  ix: readonly number[],
  near: boolean,
  of = f,
  /** The functions its card reads whole, by their names. */
  fns: readonly string[] = NAMES
) {
  const whole = settings.value.lines === "whole";
  const [asks, setAsks] = useState<Record<string, [number, number]>>({});
  // The file as read, for where the change's hunks were then: once they move (one undone here, the agent's edit), it's read again
  const now = of.hunks
    .map((h) => `${h.old},${h.oldLines},${h.new},${h.newLines}`)
    .join(" ");
  const [got, setGot] = useState<
    { of: string; text: string[] | null } | undefined
  >(() => {
    const text = lines.get(of)?.text;
    return text === undefined ? undefined : { of: now, text };
  });
  const text = got?.of === now ? got.text : undefined;
  const gaps = useMemo(() => gapsOf(f.hunks, ix), [f, ix.join(",")]);
  const could =
    !f.binary &&
    !f.retyped &&
    (f.status === "modified" || f.status === "renamed");
  const opens = could && text !== null && ix.every((i) => i >= 0);
  // Each side whole, for the card's lines to take their colors from, from where it opens: none for a file that can't be read, or
  // doesn't hold the hunks as they say, whose lines are colored a hunk at a time, as an added or deleted file's are
  const lead = f.hunks[ix[0] ?? -1];
  const sides = useMemo((): Sides | undefined => {
    if (!could || !lead || text === null) {
      return undefined;
    }
    const at: Sides["at"] = [
      Math.max(0, lead.old - 1),
      Math.max(0, lead.new - 1),
    ];
    if (!text) {
      return { at };
    }
    const base = baseOf(text, f.hunks);
    return base && { base: base.join("\n"), head: text.join("\n"), at };
  }, [could, lead, text, f]);
  const stretches = useMemo(
    () =>
      text
        ? fns.flatMap((x) => {
            const at = symbolLines(text.join("\n"), x);
            return at ? [at] : [];
          })
        : [],
    [text, fns.join(",")]
  );
  /** What a gap shows before a press. */
  const first = (g: Gap): [number, number] =>
    whole
      ? startAsk(true)
      : (stretches
          .map((at) => askFor(g, at, text!.length))
          .find(([t, b]) => t + b > 0) ?? [0, 0]);
  const read = (asked = true) => {
    void readOnce(of).read.then((text) => {
      if (text === null && asked) {
        toast(`${f.path} can't be read here`);
      }
      setGot({ of: now, text });
    });
  };
  useEffect(() => {
    if (got && got.of !== now) {
      read(false);
    }
  }, [now, got?.of]);
  // Read as the card first draws, or as it first comes near
  const due = could && !got && (whole || near);
  useEffect(() => {
    if (due) {
      read(false);
    }
  }, [due]);
  const grow = (g: Gap, top: number, bottom: number) => {
    const k = String(g.from);
    setAsks((a) => {
      const [t, b] = a[k] ?? first(g);
      return { ...a, [k]: [Math.min(ALL, t + top), Math.min(ALL, b + bottom)] };
    });
    if (!got) {
      read();
    }
  };
  // Each gap's lines opened, in the order the card draws the gaps
  const runs = useMemo(
    () =>
      opens
        ? gaps.map((g) => {
            const [t, b] = asks[String(g.from)] ?? first(g);
            const o = opened(g, text ?? undefined, t, b);
            return [...o.head, ...o.tail].map((r) => r.text);
          })
        : [],
    [opens, gaps, asks, text, whole, stretches]
  );
  const texts = useMemo(() => runs.flat(), [runs]);
  // The whole file's gaps draw once it's read: no row that opens them meanwhile
  const drawn = opens && !(whole && !text);
  return {
    /** The file whole on each side, for the card's lines to take their colors from; none where they're colored a hunk at a time. */
    sides,
    /** The text of every line opened around the card's changes. */
    texts,
    /** The lines opened in each gap the card draws, in its order: what a long card's minimap reads its gaps' matches from. */
    runs: drawn ? runs : NONE,
    /** The change each of them is before, by its place in the card. */
    before: gaps.map((g) => g.at),
    /** Whether the whole file is still being read, its gaps drawn once it is. */
    reading: whole && could && text === undefined,
    /**
     * The gaps before the card's change `k` (its count: after the last), drawn old beside new or not, the change's context named; what
     * the card leaves out between them, `skipped`, under the gap that opens down to it and over the one that opens up from it.
     */
    at: (
      k: number,
      split: boolean,
      context?: string,
      skipped?: ComponentChildren
    ) => {
      const row = (g: Gap) => (
        <GapRows
          key={String(g.from)}
          path={f.path}
          g={g}
          file={text ?? undefined}
          sides={sides}
          ask={asks[String(g.from)] ?? first(g)}
          split={split}
          context={context}
          onGrow={(t, b) => grow(g, t, b)}
        />
      );
      const here = drawn ? gaps.filter((g) => g.at === k) : [];
      return [
        ...here.filter((g) => g.down).map(row),
        skipped,
        ...here.filter((g) => !g.down).map(row),
      ];
    },
  };
}

/**
 * The file's changes a card leaves out between two of its own, which another card holds: a row that names their lines, and pressed,
 * draws them there as the card draws its own, with no check of theirs, so the lines around them never read as one stretch.
 */
export function LeftOut({
  f,
  hs,
  side,
  sides,
}: {
  f: FileChange;
  hs: Hunk[];
  side: boolean;
  sides?: Sides;
}) {
  const [open, setOpen] = useState(false);
  const last = hs.at(-1)!;
  const lines =
    hs.length === 1
      ? where(last, f)
      : `Lines ${hs[0]!.new}–${last.new + Math.max(last.newLines, 1) - 1}`;
  return (
    <div class={`cleft ${open ? "open" : ""}`}>
      <button
        type="button"
        class="cmore both"
        aria-expanded={open}
        title={
          open
            ? "Hide the change another card holds"
            : "Show the change another card holds, here"
        }
        onClick={(e) => (e.stopPropagation(), setOpen(!open))}
      >
        <span class="cma">{open ? "−" : "+"}</span>
        {plural(hs.length, "change")} not in this card: {lines}
      </button>
      {open &&
        hs.map((h) =>
          side && twoSided(h) ? (
            <Split key={h.new} path={f.path} h={h} file={sides} />
          ) : (
            <Lines key={h.new} path={f.path} h={h} file={sides} />
          )
        )}
    </div>
  );
}

/** A gap of a card: the lines opened from its top edge, a row that opens more, the lines opened from its bottom edge. */
function GapRows({
  path,
  g,
  file,
  sides,
  ask,
  split,
  context,
  onGrow,
}: {
  path: string;
  g: Gap;
  file?: readonly string[];
  sides?: Sides;
  ask: [number, number];
  split: boolean;
  context?: string;
  onGrow: (top: number, bottom: number) => void;
}) {
  const o = useMemo(
    () => opened(g, file, ask[0], ask[1]),
    [g, file, ask[0], ask[1]]
  );
  const pick = (e: PointerEvent) => dragLines(e, path);
  const left = o.hidden;
  const rows = (r: Ctx[]) =>
    r.length > 0 && (
      <CtxRows path={path} rows={r} pick={pick} split={split} file={sides} />
    );
  return (
    <div class="cgaps">
      {rows(o.head)}
      {left !== 0 && (
        <div class="cgap">
          <MoreLines
            dir={g.up ? (g.down ? "both" : "up") : "down"}
            left={left}
            onMore={(e) => {
              if (g.up && !g.down) {
                // The code you read under it stays where it is, as by the key (Review.tsx#openMore)
                const row = e.currentTarget as Element;
                holdView(scrollerOf(row), row, true);
                onGrow(0, ALL);
              } else {
                onGrow(ALL, 0);
              }
            }}
          />
          {g.up && context && <span class="ctx mono">{context}</span>}
        </div>
      )}
      {rows(o.tail)}
    </div>
  );
}
