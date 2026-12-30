import type { Doubted, Hunk, TourStep } from "@treefy/core";
import { useCallback, useMemo } from "preact/hooks";

import { LineCall } from "../../shared/AgentCall";
import { body } from "../../shared/derive";
import { callPins, pinnedRows } from "../../shared/first";
import { paint, useTokens } from "../../shared/highlight";
import { dragLines, pickTip, sidesOf, widest } from "../../shared/Hunk";
import type { Focus } from "../../shared/Hunk";
import { columns, numbered, positions } from "../../shared/lines";
import type { Sides } from "../../shared/lines";
import { respaced } from "../../shared/moves";
import { hidden } from "../../shared/NoiseMenu";
import { VList } from "../../shared/VList";
import { wordMarks } from "../../shared/words";
import { settings } from "../../store";

/**
 * A hunk's lines, drawn near the view only (shared/VList.tsx): each side highlighted as its whole file, a line by its number, so a
 * method reads as its class's and a comment or string over lines reads right (ADR-123), else as the hunk's own lines on that side;
 * changed words marked; an added or deleted file's numbered once, on its one side. The pre-review's calls and the
 * agent's doubts on its lines pin to the first of them as the agent's mark: it, or their numbers, hovered lights their block and shows
 * them, and pressed opens them (shared/AgentCall.tsx#LineCall).
 */
export function Lines({
  path,
  h,
  focus,
  doubted,
  calls,
  file,
}: {
  path: string;
  h: Hunk;
  focus?: Focus;
  doubted?: readonly Doubted[];
  calls?: readonly TourStep[];
  /** The file whole on each side, its lines' colors read from it. */
  file?: Sides;
}) {
  const lines = useMemo(() => body(h.lines), [h]);
  const [oldCode, newCode] = useMemo(() => sidesOf(lines), [lines]);
  const before = useTokens(path, file ? file.base : oldCode, file?.at[0]);
  const after = useTokens(path, file ? file.head : newCode, file?.at[1]);
  const words = useMemo(() => wordMarks(lines), [lines]);
  const pos = useMemo(() => positions(lines, h.new), [lines]);
  const rows = useMemo(() => numbered(lines, h.old, h.new), [lines]);
  // An added file has no line before the change, a deleted one none after it: one column of numbers
  const one = h.oldLines === 0 ? "new" : h.newLines === 0 ? "old" : undefined;
  // With whitespace hidden (w), a removed line and the added one that is it but for spaces read as one unchanged line
  const ws = hidden.value.includes("space");
  const same = useMemo(
    () => (ws ? respaced(lines, path) : new Map<number, number>()),
    [lines, path, ws]
  );
  // The rows shown, each a line of the hunk's
  const shown = useMemo(() => {
    const gone = new Set(same.values());
    return lines.flatMap((_, i) => (gone.has(i) ? [] : [i]));
  }, [lines, same]);
  const pins = useMemo(
    () =>
      callPins(
        shown.map((i) => rows[i]!.new),
        calls ?? [],
        doubted
      ),
    [shown, calls, doubted]
  );
  // The rows they cover, your agent's edge down them, each naming its block, which a hover lights (shared/AgentCall.tsx#LineCall)
  const agent = useMemo(() => pinnedRows(pins), [pins]);
  const wrap = settings.value.wrap;
  // Where lines wrap, how many lines each fills before it is drawn; else the room the widest needs, so the view scrolls to its end
  const [lens, width] = useMemo(() => {
    const texts = shown.map((i) => lines[i]!.slice(1));
    const tab = settings.value.tabWidth;
    return wrap
      ? [texts.map((t) => columns(t, tab)), undefined]
      : [undefined, { "--vn": String(widest(texts)) }];
  }, [shown, wrap, settings.value.tabWidth]);
  const pick = (e: PointerEvent) => dragLines(e, path);
  // A row's sign: +, −, or none for a line left alone or only re-indented
  const markOf = (k: number) => {
    const i = shown[k];
    return i === undefined ? undefined : same.has(i) ? " " : lines[i]![0];
  };
  // The same while what it draws is, so the list keeps the rows it drew (shared/VList.tsx) as the card around it draws again
  const row = useCallback(
    (k: number) => {
      const i = shown[k]!;
      const l = lines[i]!;
      const r = rows[i]!;
      const mark = markOf(k)!;
      // The first and last rows of a run of changed lines, which draw its hairlines; none at the block's own top or foot, where the
      // card's edge, its header's or a bar's already is
      const run = `${mark !== " " && k > 0 && markOf(k - 1) !== mark ? "rt" : ""} ${mark !== " " && k < shown.length - 1 && markOf(k + 1) !== mark ? "rb" : ""}`;
      const oldN = same.has(i) ? rows[same.get(i)!]!.old : r.old;
      const toks =
        l[0] === "-"
          ? before[file ? r.old! - 1 : r.before!]
          : after[file ? r.new! - 1 : r.after!];
      const at = focus && (focus.side === "+" ? r.new : oldN);
      const hit = at !== undefined && at >= focus!.first && at <= focus!.last;
      const pin = pins.get(k);
      const num = (n?: number) => (
        <span class="ln" onPointerDown={pick} title={pickTip(hit, focus)}>
          {n}
        </span>
      );
      return (
        <div
          class={`cl ${mark === "+" ? "add" : mark === "-" ? "del" : ""} ${run} ${same.has(i) ? "wsq" : ""} ${hit ? "hl" : ""} ${agent.has(k) ? "agt" : ""}`}
          data-line={r.new}
          data-pos={pos[i]}
          data-pin={agent.get(k)}
        >
          {pin && <LineCall calls={pin.calls} doubts={pin.doubts} />}
          {one !== "new" && num(oldN)}
          {one !== "old" && num(r.new)}
          <span class="mk">{mark === " " ? "" : mark === "-" ? "−" : "+"}</span>
          <span
            class="src"
            dangerouslySetInnerHTML={{
              __html: paint(
                toks ?? [{ text: l.slice(1) }],
                same.has(i) ? undefined : words.get(i)
              ),
            }}
          />
        </div>
      );
    },
    [
      shown,
      lines,
      rows,
      same,
      before,
      after,
      file,
      pins,
      agent,
      one,
      pos,
      words,
      path,
      focus?.side,
      focus?.first,
      focus?.last,
      focus?.title,
    ]
  );
  return (
    <VList
      count={shown.length}
      row={row}
      cls={`lines ${one ? "n1" : ""}`}
      wrap={wrap}
      lens={lens}
      style={width}
    />
  );
}
