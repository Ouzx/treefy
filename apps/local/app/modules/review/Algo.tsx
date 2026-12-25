import { computed } from "@preact/signals";
import type { Review } from "@treefy/core";
import type { ComponentChildren } from "preact";
import { useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";

import { follow, glide, scrollerOf } from "../../shared/camera";
import type { Units } from "../../shared/marks";
import { fileNamed, repoFiles } from "../../shared/named";
import { plural, zoomOf } from "../../shared/util";
import { marks } from "../../store";
import type { Item } from "./cards";
import { ChangeCard } from "./ChangeCard";
import { lastAt } from "./eye";
import { NamedCode, NodeWords } from "./NodeCard";
import { algoOf, caseOn, linesAt, partsOf } from "./one";
import type { Case, One } from "./one";
import type { News } from "./since";
import { Called, Side } from "./Title";

/** What a press on an algorithm does. */
export interface AlgoActs {
  /** Picks a case where it is, or, with a change, a card. */
  pick: (o: One, it?: Item) => void;
  check: (o: One) => void;
  checkCard: (it: Item) => void;
  /** Shows what a case has folded away under it, where the tree folds. */
  unfold?: (o: One) => void;
}

/** Where a node is, for a note on it. */
const noteAt = (o: One) => {
  const [p] = partsOf(o);
  return (
    p &&
    JSON.stringify({
      doc: p.v.doc.path,
      node: p.v.m.names.get(p.id) ?? p.id,
    })
  );
};

/**
 * An algorithm, read whole (ADR-164): the node that names its function, its words given as `children`, its cases as the tree has them,
 * and one card of that function, first line to last, its changes lit in it. Beside each other where there's room, the words held as the
 * code goes by; else the code under them, the case picked held over it.
 *
 * A case that names its part of the code lights those lines, picked or under the pointer; and the line knows its case: under the
 * pointer, it's lit, and pressed, picked. One that names no part lights nothing.
 */
export function Algo({
  o,
  cases,
  items,
  code,
  review,
  u,
  news,
  pick,
  change,
  acts,
  children,
}: {
  o: One;
  cases: readonly Case[];
  /** The changes read in it, its function's and its cases', and all its cards show: those read before it too (one.ts#Piece). */
  items: readonly Item[];
  code: readonly Item[];
  review: Review;
  u: Units;
  news?: News;
  /** The case picked, if it's one. */
  pick?: One;
  /** The change picked, by its key. */
  change?: string;
  acts: AlgoActs;
  children: ComponentChildren;
}) {
  const doc = partsOf(o)[0]!.v.doc.path;
  const listed = repoFiles();
  // Its functions by the file each is in: as the review tied them, else as its doc's references read
  const fns = useMemo(
    () =>
      (algoOf(o)?.fns ?? []).map(({ path, symbol }) => ({
        symbol,
        path:
          partsOf(o)
            .flatMap(({ v, id }) => v.links.get(id) ?? [])
            .find((l) => l.ref === `${path}#${symbol}`)?.file ??
          fileNamed(doc, path, review),
      })),
    [o, review, listed]
  );
  // Its functions first, each in its file's card, or by itself where the change leaves that file alone; then what else its nodes name
  const files = useMemo(() => {
    const its = Map.groupBy(code, (x) => x.f.path);
    return [...new Set([...fns.map((f) => f.path), ...its.keys()])].map(
      (path) => [path, its.get(path) ?? []] as const
    );
  }, [code, fns]);
  // Its code stays open till all of it is read, by the cases too
  const { value: unread } = useMemo(
    () =>
      computed(() =>
        cases.some((c) => c.o.own.some((k) => !marks.value.has(k)))
      ),
    [cases]
  );
  // The case the pointer is on, in the words or, by its line, in the code
  const [over, setOver] = useState<{ o: One; code: boolean }>();
  const side = useRef<HTMLDivElement>(null);
  const at =
    (over && !over.code && linesAt(over.o).length > 0 && over.o) || pick;
  const lines = at ? linesAt(at) : [];
  useLayoutEffect(() => {
    const box = side.current;
    if (!box || !lines.length) {
      return;
    }
    const rows = () => box.querySelectorAll<HTMLElement>(".cl[data-pos]");
    const light = () =>
      rows().forEach((el) => {
        const file = fileOn(el);
        const n = Number(el.dataset.pos);
        el.classList.toggle(
          "mine",
          lines.some((x) => x.file === file && n >= x.first && n <= x.last)
        );
      });
    light();
    // A row is drawn as it comes near the view
    const drawn = new MutationObserver(light);
    drawn.observe(box, { childList: true, subtree: true });
    return () => {
      drawn.disconnect();
      rows().forEach((el) => el.classList.remove("mine"));
    };
  }, [at, code, news]);
  /** The case of the line something is on. */
  const caseAt = (e: Event) => {
    const el = (e.target as Element).closest<HTMLElement>(".cl[data-pos]");
    return el
      ? caseOn(cases, fileOn(el) ?? "", Number(el.dataset.pos))
      : undefined;
  };
  // What's picked says so; held over its code, a case's own height is room the card's header keeps under it
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = pick && caseEl(box.current, pick);
    const high = el?.offsetHeight ?? 0;
    const holds = high > 0 && high < innerHeight / 4;
    box.current?.style.setProperty("--held", `${holds ? high : 0}px`);
    if (!el) {
      return;
    }
    // As attributes no drawing sets: its class is written again as the pointer comes to its lines
    el.dataset.holds = String(holds);
    el.dataset.on = "node";
    // Beside the code, cases too many for the pane scroll by themselves
    if (scrollerOf(el)?.classList.contains("algow")) {
      follow(el);
    }
    return () => el.removeAttribute("data-on");
  }, [pick, items]);
  return (
    <div class="algo">
      <div class="algos" ref={box}>
        <div class="algow">
          {children}
          {cases.map(({ o: c, depth, away }) => (
            <div
              key={c.key}
              class={`case ${c.touched ? "" : "quiet"} ${over?.code && over.o === c ? "lit" : ""}`}
              data-key={c.key}
              data-at={noteAt(c)}
              style={{ "--d": depth }}
              onPointerEnter={() => setOver({ o: c, code: false })}
              onPointerLeave={() => setOver(undefined)}
              onClick={(e) => {
                // A press on its words picks it where it is; the node's own aren't pressed with it
                if (
                  !(e.target as Element).closest(
                    "button, a, summary, [role=button]"
                  ) &&
                  getSelection()?.isCollapsed !== false
                ) {
                  e.stopPropagation();
                  acts.pick(c);
                }
              }}
            >
              <div class="onetitle">
                <h4>
                  <Called o={c} />
                </h4>
                {c.touched && (
                  <Side o={c} all={!!away} onCheck={() => acts.check(c)} />
                )}
              </div>
              <NodeWords says={c} has />
              {away && (
                <p class="onehint">
                  {plural(away, "node")} folded away under it.{" "}
                  <button
                    type="button"
                    class="linkish"
                    onClick={() => acts.unfold?.(c)}
                  >
                    Unfold
                  </button>
                </p>
              )}
            </div>
          ))}
        </div>
        <div
          class="algoc"
          ref={side}
          onPointerOver={(e) => {
            const c = caseAt(e);
            setOver((was) => (was?.o === c ? was : c && { o: c, code: true }));
          }}
          onPointerLeave={() => setOver(undefined)}
          onClickCapture={(e) => {
            const c = caseAt(e);
            if (
              c &&
              !(e.target as Element).closest("button, a, .ln, [role=button]") &&
              getSelection()?.isCollapsed !== false
            ) {
              e.stopPropagation();
              acts.pick(c);
            }
          }}
        >
          {files.map(([path, its]) => {
            const here = fns.filter((f) => f.path === path);
            const own = items.find((x) => x.f.path === path);
            return (
              <div key={path} class="algof" data-file={path}>
                {its[0] ? (
                  <ChangeCard
                    its={its}
                    review={review}
                    u={u}
                    news={news}
                    sel={its.some((x) => x.key === change)}
                    lead
                    stays={unread}
                    parts={partsOf(o)}
                    fns={here.map((f) => f.symbol)}
                    as={own?.key}
                    // One read before it is picked there: here, its node is
                    onPick={() => acts.pick(o, own)}
                    onCheck={() => acts.checkCard(its[0]!)}
                  />
                ) : (
                  here.map((f) => <NamedCode key={f.symbol} place={f} whole />)
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

const fileOn = (el: Element) => el.closest<HTMLElement>(".algof")?.dataset.file;
/** Where an algorithm draws a case. */
export const caseEl = (root: ParentNode | null | undefined, o: One) =>
  [...(root?.querySelectorAll<HTMLElement>(".case") ?? [])].find(
    (el) => el.dataset.key === o.key
  );

/** Where a pane is on screen, its top under what's held there. */
interface Pane {
  top: number;
  high: number;
}
/**
 * How far a pane is to go for a case to be read with its lines, in pixels on screen; none where they're both in sight. Its lines come
 * under the case held over them, or a quarter down beside it; with no part named, the words come up alone, and none say where it is.
 */
export function wayTo(
  block: HTMLElement,
  o: One,
  { top, high }: Pane,
  title: number
): number | undefined {
  const words = block.querySelector<HTMLElement>(".algow");
  const el = caseEl(block, o);
  if (!words || !el) {
    return undefined;
  }
  const beside = getComputedStyle(words).display !== "contents";
  const c = el.getBoundingClientRect();
  const from = block.querySelector(".algos")!.getBoundingClientRect().top;
  const foot = top + high;
  const seen =
    c.top >= top - 1 && c.bottom <= (beside ? foot : top + high * 0.6);
  const [part] = linesAt(o);
  const row = part && rowAt(block, part.file, part.first);
  if (!row) {
    return seen ? undefined : (beside ? from : c.top) - top - title;
  }
  const held = top + 48 + (beside ? 0 : c.height);
  return seen && row.top >= held && row.top + 4 * row.high <= foot
    ? undefined
    : beside
      ? Math.max(row.top - held - high / 5, from - top - title)
      : row.top - held - 12;
}

/** Brings a case to where it's read with its lines, in a pane by itself, as the Wizard's; what's held at its foot isn't in sight. */
export function landCase(pane: HTMLElement | null, o: One) {
  const block = caseEl(pane, o)?.closest<HTMLElement>(".algo");
  if (!pane || !block) {
    return;
  }
  const way = () => {
    const { top, height } = pane.getBoundingClientRect();
    const foot = pane.querySelector<HTMLElement>(":scope > .wnav");
    const high = height - (foot?.getBoundingClientRect().height ?? 0);
    return wayTo(block, o, { top, high }, 24);
  };
  if (way() !== undefined) {
    glide(pane, () =>
      block.isConnected ? { y: (way() ?? 0) / zoomOf() } : undefined
    );
  }
}

/** Where a line of a file is in an algorithm's code: as drawn, or, not drawn yet, about where it will be, by the nearest that is. */
function rowAt(block: HTMLElement, file: string, line: number) {
  const box = block.querySelector<HTMLElement>(
    `.algof[data-file="${CSS.escape(file)}"]`
  );
  let near: { el: HTMLElement; by: number } | undefined;
  for (const el of box?.querySelectorAll<HTMLElement>(
    ".cl[data-pos]:not(.del)"
  ) ?? []) {
    const by = line - Number(el.dataset.pos);
    if (!near || Math.abs(by) < Math.abs(near.by)) {
      near = { el, by };
    }
  }
  if (!near) {
    // Its card shut, there's nowhere to go
    return undefined;
  }
  const r = near.el.getBoundingClientRect();
  return { top: r.top + near.by * r.height, high: r.height };
}

/** What's read at a height on screen in an algorithm: the case of the line there, or whose words are; else `was`, or its own node. */
export function readAt(
  block: HTMLElement,
  o: One,
  cases: readonly Case[],
  y: number,
  was: One
): One {
  /** The last of some elements in a column that starts over a height, looked for by halves. */
  const last = (list: readonly HTMLElement[]) => {
    const i = lastAt(
      list.length,
      (k) => list[k]!.getBoundingClientRect().top,
      y
    );
    return list[i] && list[i].getBoundingClientRect().top <= y
      ? list[i]
      : undefined;
  };
  const line = last([
    ...block.querySelectorAll<HTMLElement>(".cl[data-pos]:not(.del)"),
  ]);
  const on =
    line && caseOn(cases, fileOn(line) ?? "", Number(line.dataset.pos));
  if (on) {
    return on;
  }
  const words = block.querySelector<HTMLElement>(".algow")!;
  if (getComputedStyle(words).display !== "contents") {
    return cases.some((c) => c.o === was) ? was : o;
  }
  const code = block.querySelector(".algoc")!.getBoundingClientRect().top;
  const key =
    y < code
      ? last([...block.querySelectorAll<HTMLElement>(".case")])?.dataset.key
      : undefined;
  return cases.find((c) => c.o.key === key)?.o ?? o;
}
