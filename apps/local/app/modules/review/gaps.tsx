import type { FileChange, Hunk } from "@treefy/core";
import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";

import {
  CtxRows,
  dragLines,
  MoreLines,
  Split,
  twoSided,
} from "../../shared/Hunk";
import { gapsOf, opened } from "../../shared/lines";
import type { Ctx, Gap } from "../../shared/lines";
import { where } from "../../shared/marks";
import { plural } from "../../shared/util";
import { readFile, shown, toast } from "../../store";
import { Lines } from "./Lines";

/**
 * The file around a card's changes, read from its side after the change when first asked for: each gap's lines opened from its
 * edges, twenty a press, all of a short one; only for a file the change modified.
 */
export function useGaps(f: FileChange, ix: readonly number[]) {
  const [asks, setAsks] = useState<Record<string, [number, number]>>({});
  // The file as read, for where the change's hunks were then: once they move (one undone here, the agent's edit), it's read again
  const now = f.hunks
    .map((h) => `${h.old},${h.oldLines},${h.new},${h.newLines}`)
    .join(" ");
  const [got, setGot] = useState<{ of: string; text: string[] | null }>();
  const text = got?.of === now ? got.text : undefined;
  const gaps = useMemo(() => gapsOf(f.hunks, ix), [f, ix.join(",")]);
  const opens =
    !f.binary &&
    (f.status === "modified" || f.status === "renamed") &&
    text !== null &&
    ix.every((i) => i >= 0);
  const read = () => {
    const entry = shown.value;
    void readFile(
      f.path,
      entry ? { entry, side: "head" } : undefined,
      true
    ).then((t) => {
      if (t === undefined) {
        toast(`${f.path} can't be read here`);
      }
      setGot({
        of: now,
        text: t === undefined ? null : t.replace(/\n$/, "").split("\n"),
      });
    });
  };
  useEffect(() => {
    if (got && got.of !== now) {
      read();
    }
  }, [now, got?.of]);
  const grow = (g: Gap, top: number, bottom: number) => {
    const k = `${g.at}:${g.from}`;
    setAsks((a) => {
      const [t, b] = a[k] ?? [0, 0];
      return { ...a, [k]: [t + top, b + bottom] };
    });
    if (!got) {
      read();
    }
  };
  const texts = useMemo(
    () =>
      opens
        ? gaps.flatMap((g) => {
            const [t, b] = asks[`${g.at}:${g.from}`] ?? [0, 0];
            const o = opened(g, text ?? undefined, t, b);
            return [...o.head, ...o.tail].map((r) => r.text);
          })
        : [],
    [opens, gaps, asks, text]
  );
  return {
    /** The text of every line opened around the card's changes. */
    texts,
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
          key={`${g.at}:${g.from}`}
          path={f.path}
          g={g}
          file={text ?? undefined}
          ask={asks[`${g.at}:${g.from}`] ?? [0, 0]}
          split={split}
          context={context}
          onGrow={(t, b) => grow(g, t, b)}
        />
      );
      const here = opens ? gaps.filter((g) => g.at === k) : [];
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
}: {
  f: FileChange;
  hs: Hunk[];
  side: boolean;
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
            <Split key={h.new} path={f.path} h={h} />
          ) : (
            <Lines key={h.new} path={f.path} h={h} />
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
  ask,
  split,
  context,
  onGrow,
}: {
  path: string;
  g: Gap;
  file?: readonly string[];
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
    r.length > 0 && <CtxRows path={path} rows={r} pick={pick} split={split} />;
  return (
    <div class="cgaps">
      {rows(o.head)}
      {left !== 0 &&
        (g.up && g.down ? (
          <div class="cgap">
            {left !== undefined && left <= 20 ? (
              <button
                type="button"
                class="cmore both"
                onClick={() => onGrow(left, 0)}
                title="Show the lines between these changes"
              >
                <span class="cma">↕</span>
                {plural(left, "line")}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  class="cmore down"
                  onClick={() => onGrow(20, 0)}
                  title="Show the lines under the change above"
                >
                  <span class="cma">↓</span>
                </button>
                <button
                  type="button"
                  class="cmore up"
                  onClick={() => onGrow(0, 20)}
                  title="Show the lines over the change below"
                >
                  <span class="cma">↑</span>
                </button>
                <span class="faint">
                  {left === undefined ? "More lines" : plural(left, "line")}
                </span>
              </>
            )}
            {context && <span class="ctx mono">{context}</span>}
          </div>
        ) : (
          <MoreLines
            dir={g.up ? "up" : "down"}
            left={left}
            onMore={() => (g.up ? onGrow(0, 20) : onGrow(20, 0))}
          />
        ))}
      {rows(o.tail)}
    </div>
  );
}
