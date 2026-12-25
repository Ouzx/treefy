import type { Review } from "@treefy/core";
import type { RefObject, VNode } from "preact";
import { useLayoutEffect, useMemo, useRef } from "preact/hooks";

import { CallPop } from "../../shared/AgentCall";
import { MustMark } from "../../shared/bits";
import { codeCalls, nodeCalls } from "../../shared/first";
import { CheckButton, Guides } from "../../shared/FlowTree";
import { FoldAll, UnfoldAll } from "../../shared/icons";
import { shareOf, stateOf } from "../../shared/marks";
import type { State } from "../../shared/marks";
import { tip } from "../../shared/Tip";
import { active, marks, prereviews } from "../../store";
import type { Tour, TourStep } from "../../types";
import { covers, itemsOf, marksOf, partsOf } from "./one";
import type { One, Row } from "./one";

/** What a press on the tree does, the same functions however often it draws. */
export interface Acts {
  pick: (o: One) => void;
  fold: (key: string, open: boolean) => void;
  check: (o: One) => void;
}

const callsOf = new WeakMap<One, { pre: unknown; calls: TourStep[] }>();
/** Your agent's ✗ and ? on a node, on its own words or on the code it names. */
function weighed(o: One, review: Review, pre: Tour | null | undefined) {
  let known = callsOf.get(o);
  if (!known || known.pre !== pre) {
    const all = [
      ...partsOf(o).flatMap(({ v, id }) =>
        nodeCalls(pre, v.doc.path, v.m.names.get(id) ?? id)
      ),
      ...itemsOf(o, review).flatMap((x) =>
        codeCalls(pre, x.f.path, x.i < 0 ? undefined : [x.f.hunks[x.i]!])
      ),
    ];
    known = { pre, calls: [...new Set(all)].filter((c) => c.call !== "✓") };
    callsOf.set(o, known);
  }
  return known.calls;
}

/** Whether a row hides something to review: its check stands for that too. */
export const folded = (r: Row) =>
  "one" in r && !r.open && r.one.kids.some((k) => k.touched);

/**
 * The one tree: the root tree with every doc in its place. A row holds its fold and its state in one mark, its words, a must-read node's
 * sign, your agent's ✗ or ?, and its check. What the change leaves alone is quiet, folded to one line where it comes in a row. A row that
 * says what it said is passed over, so a workspace's every node walks at once; none is hidden from layout (content-visibility), which
 * cost a scrolled frame three times what 1,600 rows laid out do.
 */
export function Tree({
  rows,
  sel,
  review,
  acts,
  all,
  onAll,
  box,
}: {
  rows: Row[];
  sel?: One;
  review: Review;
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
  // The pick's ground slides from the row before it to its own
  useLayoutEffect(() => {
    const row = box.current?.querySelector<HTMLElement>(".onerow.sel");
    const at = pill.current;
    if (!at) {
      return;
    }
    at.classList.toggle("on", !!row);
    if (row) {
      at.style.transform = `translateY(${row.offsetTop}px)`;
      at.style.height = `${row.offsetHeight}px`;
      // It never slides in as the page opens
      requestAnimationFrame(() => at.classList.add("slid"));
    }
  });
  const pre = prereviews.value.get(active.value ?? "");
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
                calls: r.one.own.length ? weighed(r.one, review, pre) : [],
              },
            ] as const,
          ];
        })
      ),
    [rows, m, pre, review]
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
  return (
    <div class="onetree ftree" role="tree" ref={box}>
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
      {rows.map(line)}
    </div>
  );
}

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
        style={{ "--d": at.depth }}
        data-key={r.key}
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
      style={{ "--d": at.depth }}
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
      <span class="onename">
        {o.name}
        {o.must && <MustMark />}
      </span>
      <span class="oneside">
        <CallPop calls={calls} />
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
