import type { Review } from "@treefy/core";
import type { RefObject, VNode } from "preact";
import { useLayoutEffect, useMemo, useRef } from "preact/hooks";

import { CallPop } from "../../shared/AgentCall";
import { MustMark, Words } from "../../shared/bits";
import { codeCalls } from "../../shared/first";
import { CheckButton, Guides } from "../../shared/FlowTree";
import { useGrow } from "../../shared/grow";
import { FoldAll, UnfoldAll } from "../../shared/icons";
import { shareOf, stateOf } from "../../shared/marks";
import type { State } from "../../shared/marks";
import { tip } from "../../shared/Tip";
import { marks } from "../../store";
import type { TourStep } from "../../types";
import { covers, folded, itemsOf, marksOf, partsOf, stretches } from "./one";
import type { One, Row } from "./one";

/** What a press on the tree does, the same functions however often it draws. */
export interface Acts {
  pick: (o: One) => void;
  fold: (key: string, open: boolean) => void;
  check: (o: One) => void;
}

const callsOf = new WeakMap<One, readonly TourStep[]>();
/** Your agent's ✗ and ? on a node, on its own words or on the code it names. */
function weighed(o: One, review: Review, calls: readonly TourStep[]) {
  let known = callsOf.get(o);
  if (!known) {
    known = [
      ...new Set([
        ...o.said,
        ...itemsOf(o, review).flatMap((x) =>
          codeCalls(
            { steps: calls },
            x.f.path,
            x.i < 0 ? undefined : [x.f.hunks[x.i]!]
          )
        ),
      ]),
    ];
    callsOf.set(o, known);
  }
  return known;
}

/**
 * The one tree: the root tree with every doc in its place. A row holds its fold and its state in one mark, its words, a must-read node's
 * sign, your agent's ✗ or ?, and its check. What the change leaves alone is quiet, folded to one line where it comes in a row. A row that
 * says what it said is passed over, so a workspace's every node walks at once; a stretch of rows out of sight is neither styled nor laid
 * out (stretches), as a page of thousands opened a third of a second later with them.
 */
export function Tree({
  rows,
  sel,
  review,
  calls: said,
  acts,
  all,
  onAll,
  box,
}: {
  rows: Row[];
  sel?: One;
  review: Review;
  /** Your agent's ✗ and ? on the change, as the rows' tree was made with. */
  calls: readonly TourStep[];
  acts: Acts;
  /** Every fold open. */
  all: boolean;
  onAll: () => void;
  box: RefObject<HTMLDivElement | null>;
}) {
  const m = marks.value;
  const now = useRef(acts);
  now.current = acts;
  const drawn = useRef(
    new Map<string, { sig: string; of: unknown; v: VNode }>()
  );
  const pill = useRef<HTMLDivElement>(null);
  // The pick's ground slides from the row before it to its own; asked where that is once the frame is laid out, as asked before, each
  // pick a scroll makes had the page laid out for it alone
  useLayoutEffect(() => {
    const row = box.current?.querySelector<HTMLElement>(".onerow.sel");
    const at = pill.current;
    if (!at) {
      return;
    }
    at.classList.toggle("on", !!row);
    if (!row) {
      return;
    }
    const laid = new ResizeObserver(() => {
      // From its stretch's top, and that from the tree's; on a phone the tree isn't shown while a node is read
      const from = row.offsetParent as HTMLElement | null;
      const down = from && from !== box.current ? from.offsetTop : 0;
      at.style.transform = `translateY(${down + row.offsetTop}px)`;
      at.style.height = `${row.offsetHeight}px`;
      // It never slides in as the page opens
      requestAnimationFrame(() => at.classList.add("slid"));
    });
    laid.observe(row);
    return () => laid.disconnect();
  });
  // How far each row is reviewed and what your agent says of it: read again as a mark or a fold changes, not as the pick moves
  const facts = useMemo(
    () =>
      new Map(
        rows.flatMap((r) => {
          if (!("one" in r && r.one.touched)) {
            return [];
          }
          const keys = marksOf(covers(r.one, folded(r)));
          const state = stateOf(keys, m);
          return [
            [
              r.key,
              {
                state,
                share: state === "part" ? shareOf(keys, m) : undefined,
                calls: weighed(r.one, review, said),
              },
            ] as const,
          ];
        })
      ),
    [rows, m, said, review]
  );
  const was = drawn.current;
  drawn.current = new Map();
  const line = (r: Row) => {
    const { one } = r as { one?: One };
    const { state, share, calls = [] } = facts.get(r.key) ?? {};
    const sig = [
      r.depth,
      r.guides.map(Number).join(""),
      Number(r.last),
      "open" in r && Number(r.open),
      Number(one !== undefined && one === sel),
      state,
      share,
      "same" in r ? r.same.length : calls.length,
    ].join(",");
    const of = one ?? "same";
    const known = was.get(r.key);
    const v =
      known?.sig === sig && known.of === of ? (
        known.v
      ) : (
        <Line
          key={r.key}
          r={r}
          sel={one !== undefined && one === sel}
          state={state}
          share={share}
          calls={calls}
          acts={now}
        />
      );
    drawn.current.set(r.key, { sig, of, v });
    return v;
  };
  const [root, ...below] = stretches(rows);
  // Drawn from what's in view outward, a stretch or two a frame, and the pick's always; the rest is room as high as it will be
  const tree = rows[0] && "one" in rows[0] ? rows[0].one : undefined;
  const view = useMemo(() => {
    const top = box.current?.parentElement?.scrollTop ?? 0;
    let n = top / rowHigh(box.current);
    return Math.max(
      0,
      below.findIndex((list) => (n -= list.length) < 0)
    );
  }, [tree]);
  const [from, to] = useGrow(below.length, view, tree, { first: 3, step: 2 });
  const deep = useMemo(
    () => rows.reduce((n, r) => Math.max(n, r.depth - 1), 0),
    [rows]
  );
  return (
    <div class="onetree ftree" ref={box} style={{ "--deep": deep }}>
      <div class="onehead">
        <button
          type="button"
          class="iconbtn sm"
          aria-pressed={all}
          aria-label={all ? "Fold all" : "Unfold all"}
          {...tip(all ? "Back to what this change touches" : "Unfold all")}
          onClick={onAll}
        >
          {all ? <FoldAll size={14} /> : <UnfoldAll size={14} />}
        </button>
      </div>
      <div class="onepill" ref={pill} aria-hidden="true" />
      <div role="tree" aria-label="What the change touches, by its flows">
        {root!.map(line)}
        {below.map((list, i) => {
          const here =
            (i >= from && i < to) ||
            list.some((r) => "one" in r && r.one === sel);
          return (
            <div
              key={list[0]!.key}
              class={`onerows ${here ? "" : "wait"}`}
              role="presentation"
              style={{ "--n": list.length }}
            >
              {here && list.map(line)}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** How high a row of one line is, in the tree's own pixels. */
const rowHigh = (tree: HTMLElement | null) =>
  tree?.querySelector<HTMLElement>(".onerow:not(.top)")?.offsetHeight || 32;

function Line({
  r,
  sel,
  state,
  share,
  calls,
  acts,
}: {
  r: Row;
  sel: boolean;
  state?: State;
  share?: number;
  calls: readonly TourStep[];
  acts: RefObject<Acts>;
}) {
  // The root's own children are the tree's trunks: no line from it to them, so what hangs deep keeps its room
  const at = {
    id: r.key,
    depth: Math.max(0, r.depth - 1),
    guides: r.guides.slice(1),
    last: r.depth > 1 ? r.last : undefined,
  };
  if ("same" in r) {
    const n = r.same.length;
    return (
      <button
        type="button"
        class="onerow grp quiet same"
        style={{ "--d": at.depth, "--s": "12px" }}
        data-key={r.key}
        role="treeitem"
        aria-level={r.depth + 1}
        aria-expanded={false}
        title={r.same.map((o) => o.name).join("\n")}
        onClick={() => acts.current!.fold(r.key, true)}
      >
        <span class="onename">{n} untouched</span>
        <Guides g={{ ...at, kids: false, open: false }} d={{}} />
      </button>
    );
  }
  const { one: o, open } = r;
  const place = partsOf(o)[0];
  const kids = o.kids.length > 0;
  const top = r.depth === 0;
  return (
    <div
      class={`onerow grp press ${o.touched ? "" : "quiet"} ${sel ? "sel" : ""} ${state === "done" ? "done" : ""} ${top ? "top" : ""} ${o.own.length ? "" : "bare"} ${o.kind && `k-${o.kind}`}`}
      style={{
        "--d": at.depth,
        "--s": `${36 + (o.must ? 22 : 0) + (calls.length ? 26 : 0)}px`,
      }}
      data-key={r.key}
      data-node={place?.id}
      data-at={
        place &&
        JSON.stringify({
          doc: place.v.doc.path,
          node: place.v.m.names.get(place.id) ?? place.id,
        })
      }
      role="treeitem"
      aria-level={r.depth + 1}
      aria-selected={sel}
      aria-expanded={kids ? open : undefined}
      onClick={() =>
        getSelection()?.isCollapsed !== false && acts.current!.pick(o)
      }
    >
      <span class="onename" data-words>
        <Words text={o.name} />
      </span>
      <span class="oneside">
        {o.must && <MustMark />}
        <CallPop calls={calls} away />
        {state && !top && (
          <CheckButton
            size={16}
            state={state}
            share={share}
            label={o.name}
            onClick={() => acts.current!.check(o)}
          />
        )}
      </span>
      {!top && (
        <Guides
          g={{ ...at, kids, open }}
          d={{}}
          kind={o.kind}
          onFold={() => acts.current!.fold(r.key, !open)}
        />
      )}
    </div>
  );
}
