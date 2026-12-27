import { textOf } from "@treefy/core";
import type { Span, TourStep, Tree } from "@treefy/core";
import type { ComponentChildren } from "preact";
import { useRef, useState } from "preact/hooks";

import { CallPop } from "./AgentCall";
import { MustMark, Pill, Spans } from "./bits";
import { Check } from "./icons";
import type { State } from "./marks";
import { tip } from "./Tip";
import { groups, isMust, parts, titled, unmarked } from "./tree";
import type { Group } from "./tree";

/** What a node shows beside its words. */
export interface Decor {
  /** How far it is reviewed; undefined when there is nothing of it to review. */
  state?: State;
  /** How much of it is reviewed, 0 to 1: how far a partly reviewed check fills. */
  share?: number;
  /** Its line, notes or section changed. */
  changed?: boolean;
  /** The line the change adds is a node it had before, reworded or moved: changed, not new. */
  was?: boolean;
  /** The code changes it explains: its dot says it has some. */
  codes?: number;
  /** The nodes a fold hides under it. */
  hidden?: number;
  /** The pre-review's calls on it, behind your agent's mark: the worst one's, which shows them hovered and opens them pressed. */
  calls?: readonly TourStep[];
  /** What it says is read beside the tree: its name alone here, on its one line. */
  read?: boolean;
}

type Place = { path: string; line?: number; symbol?: string };

export interface TreeProps {
  tree: Tree;
  /** The doc it draws: its nodes can then be mentioned in the review session. */
  doc?: string;
  closed?: ReadonlySet<string>;
  keep?: (id: string) => boolean;
  /** The node lit; left out, the one pressed last. */
  sel?: string;
  decor?: (id: string) => Decor;
  onPress?: (id: string) => void;
  onFold?: (id: string) => void;
  onCheck?: (id: string) => void;
  onRef?: (p: Place) => void;
  onWiki?: (l: { doc: string; node?: string }) => void;
  /** Beside what says a node in full, so the one pressed stays on its line too. */
  dense?: boolean;
}

/**
 * A tree as blocks: each level's line, a dot a node, a node on one line, its name first. The one pressed reads in full, what it says, its
 * notes and its code, till it's pressed again, unless the tree is drawn `dense`, beside what says it. One lit from elsewhere stays on
 * its line, so nothing moves under a pointer that only passes.
 */
export function FlowTree(props: TreeProps) {
  const list = groups(props.tree, props.closed, props.keep);
  const at = props.doc ?? props.tree;
  const [own, setOwn] = useState<{ at: unknown; id: string }>();
  const open = own?.at === at ? own.id : undefined;
  // The node unfolded last: the nodes it shows now grow in under it, a beat apart; another tree starts still
  const grew = useRef<string | undefined>(undefined);
  const drawn = useRef(props.tree);
  if (drawn.current !== props.tree) {
    drawn.current = props.tree;
    grew.current = undefined;
  }
  const { onFold, onPress } = props;
  const p: TreeProps = {
    ...props,
    sel: "sel" in props ? props.sel : open,
    onPress: (id: string) => {
      setOwn(id === open ? undefined : { at, id });
      onPress?.(id);
    },
    ...(onFold && {
      onFold: (id: string) => ((grew.current = id), onFold(id)),
    }),
  };
  let k = 0;
  return (
    <div
      class={`ftree ${props.dense ? "dense" : ""}`}
      role="tree"
      data-at={props.doc && JSON.stringify({ doc: props.doc })}
      // One press for every reference in it; with no one here to open them, the page around it does
      onClick={(e) => {
        const at = (e.target as Element).closest<HTMLElement>("[data-path]");
        if (at && props.onRef) {
          e.stopPropagation();
          const { path, line, symbol } = at.dataset;
          props.onRef({
            path: path!,
            line: line ? Number(line) : undefined,
            symbol,
          });
        }
      }}
    >
      {list.map((g) => (
        <Block
          key={g.id}
          g={g}
          p={p}
          full={g.id === open && !props.dense}
          grow={
            grew.current && g.id.startsWith(`${grew.current}.`)
              ? k++
              : undefined
          }
        />
      ))}
    </div>
  );
}

const tone = (d?: string) => (d === "+" ? "add" : d === "-" ? "del" : "");
const sign = (d?: string) => (d === "+" ? "+" : d === "-" ? "−" : "");

function Block({
  g: at,
  p,
  full,
  grow,
}: {
  g: Group;
  p: TreeProps;
  full: boolean;
  grow?: number;
}) {
  const d = p.decor?.(at.id) ?? {};
  const g = d.was ? { ...at, diff: undefined } : at;
  const cls = [
    "grp press",
    g.gap && "gap",
    p.sel === g.id && "sel",
    d.state === "done" && "done",
    full ? "full" : "short",
    grow !== undefined && "grow",
  ]
    .filter(Boolean)
    .join(" ");
  const words = (spans: Span[]) => <Spans spans={spans} onWiki={p.onWiki} />;
  const pills = (marks: string[]) =>
    marks.map((mk) =>
      isMust(mk, p.tree.legend) ? (
        <MustMark key={mk} />
      ) : (
        <Pill key={mk} mark={mk} name={p.tree.legend[mk]} />
      )
    );
  return (
    <div
      class={cls}
      data-node={g.id}
      data-name={g.name}
      style={{ "--d": g.depth, "--i": grow, "--o": g.hue }}
      role="treeitem"
      aria-selected={p.sel === g.id}
      // A press on what its words name is that one's; one that picks words picks them alone
      onClick={(e) =>
        !(e.target as Element).closest("[data-path], [data-doc]") &&
        getSelection()?.isCollapsed !== false &&
        p.onPress!(g.id)
      }
    >
      <div class={`gl ${tone(g.diff)}`}>
        <span class="gm">{sign(g.diff)}</span>
        <span class="gt" title={full ? undefined : textOf(g.spans)}>
          <Words
            spans={g.spans}
            words={words}
            pills={pills}
            full={full}
            root={g.depth === 0}
            brief={d.read && !full}
          />
        </span>
        <span class="gside">
          {d.calls && <CallPop calls={d.calls} away />}
          {d.state && p.onCheck && (
            <CheckButton
              state={d.state}
              share={d.share}
              onClick={() => p.onCheck!(g.id)}
              label="its changes"
            />
          )}
        </span>
      </div>
      {full &&
        g.notes.map((n, i) => {
          const { marks, spans } = unmarked(n.spans);
          return (
            <div key={i} class={`gn ${tone(n.diff)}`}>
              <span class="gm">{sign(n.diff)}</span>
              <span class="gt">
                {pills(marks)}
                {words(spans)}
              </span>
            </div>
          );
        })}
      <Guides g={g} d={d} onFold={p.onFold} />
    </div>
  );
}

/**
 * A node's words: its step or option as a badge, its markers, then its name; on one line, what it says follows a dot, quieter; in full,
 * what it says is a line of its own and its code a row of chips under it.
 */
function Words({
  spans,
  words,
  pills,
  full,
  root,
  brief,
}: {
  spans: Span[];
  words: (s: Span[]) => ComponentChildren;
  /** Its markers, named by the tree's legend. */
  pills: (marks: string[]) => ComponentChildren;
  full: boolean;
  /** A tree's root: on one line, its title alone sets the tree's width, what follows its colon fills what's left (shared/tree.ts#titled). */
  root: boolean;
  /** Its name alone. */
  brief?: boolean;
}) {
  const fix = (list: Span[]) =>
    list.flatMap((s, j): Span[] =>
      s.kind === "step" || s.kind === "option"
        ? [{ ...s, text: s.text.replace(/\.$/, "") }]
        : s.kind === "text" &&
            !s.text.trim() &&
            (list[j - 1]?.kind === "step" || list[j - 1]?.kind === "option")
          ? []
          : [s]
    );
  const { name, desc, refs, marks } = parts(spans);
  // Its step or option, then its markers, then its name, as the plugin draws a row
  const named = fix(name);
  const lead = named[0]?.kind === "step" || named[0]?.kind === "option" ? 1 : 0;
  // A root with no arrow, on one line, says what it says after its title's colon; in full it reads whole, as written
  const cut =
    root && !full && !desc.length ? titled(named.slice(lead)) : undefined;
  const said = cut?.[1] ?? desc;
  return (
    <>
      <span class="nm">
        {words(named.slice(0, lead))}
        {pills(marks)}
        {words(
          cut
            ? cut[0].map((s) =>
                brief && s.kind === "text"
                  ? { ...s, text: s.text.replace(/:$/, "") }
                  : s
              )
            : named.slice(lead)
        )}
      </span>
      {said.length > 0 &&
        !brief &&
        (full ? (
          <span class="desc">{words(said)}</span>
        ) : (
          // After its dot, in what's left of the row: the tree's width is its step's, name's and badges' (styles.css, .gsay)
          <span class="gsay">
            {!cut && (
              <span class="s-sep" aria-hidden="true">
                ·
              </span>
            )}
            <span class="desc">{words(said)}</span>
          </span>
        ))}
      {full && refs.length > 0 && <span class="refs">{words(refs)}</span>}
    </>
  );
}

/** Where a line sits in a tree, as its guides draw it. */
export type Geo = Pick<
  Group,
  "id" | "depth" | "guides" | "last" | "kids" | "open" | "diff"
>;

/** What a dot says, by its kind: its tooltip, and the legend's words. */
export const DOTS = {
  root: "The root of the tree",
  none: "Untouched by this change",
  code: "Same text, but code it names changed",
  chg: "Its text changed",
  add: "Added in this change",
  del: "Removed in this change",
  done: "Reviewed",
};

/** The lines of the levels above a node, its connector, the line down to its children, and its dot: a fold button when it has children. */
export function Guides({
  g,
  d,
  onFold,
  kind: as,
}: {
  g: Geo;
  d: Decor;
  onFold?: (id: string) => void;
  kind?: string;
}) {
  const kind =
    d.state === "done"
      ? "done"
      : (as ??
        (g.diff === "+"
          ? "add"
          : g.diff === "-"
            ? "del"
            : d.changed
              ? "chg"
              : d.codes
                ? "code"
                : ""));
  const can = g.kids && !!onFold;
  const say =
    DOTS[(kind || (g.depth === 0 ? "root" : "none")) as keyof typeof DOTS];
  const tip = `${say}${g.kids && !g.open ? `; ${d.hidden ? `${d.hidden} nodes` : "its children"} folded under it` : ""}${can ? `. Press to ${g.open ? "fold" : "unfold"} its children` : ""}`;
  const dot = (
    <>
      {d.state === "done" && <Check size={9} />}
      {can && (
        <svg
          class={`chev ${g.open ? "open" : ""}`}
          width="9"
          height="9"
          viewBox="0 0 10 10"
          aria-hidden="true"
        >
          <path
            d="M3.5 2 6.5 5 3.5 8"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
            stroke-linecap="round"
          />
        </svg>
      )}
    </>
  );
  const cls = `tm ${kind} ${g.depth === 0 ? "root" : ""} ${can ? "can" : ""} ${g.kids && !g.open ? "shut" : ""}`;
  return (
    <span class="guides">
      {g.guides.map(
        (on, k) => on && <i key={k} class="gv" style={{ "--k": k }} />
      )}
      {/* The parent's line, on past it or, at the last, down to its turn */}
      {g.depth > 0 && (
        <i class={g.last ? "gv ends" : "gv"} style={{ "--k": g.depth - 1 }} />
      )}
      {g.depth > 0 && (
        <i class={`ge ${tone(g.diff)}`} style={{ "--k": g.depth - 1 }} />
      )}
      {g.kids && g.open && <i class="gd" style={{ "--k": g.depth }} />}
      {can ? (
        <button
          type="button"
          class={cls}
          style={{ "--k": g.depth }}
          title={tip}
          aria-label={g.open ? "Fold its children" : "Unfold its children"}
          aria-expanded={g.open}
          onClick={(e) => (e.stopPropagation(), onFold!(g.id))}
        >
          {dot}
        </button>
      ) : (
        <span class={cls} style={{ "--k": g.depth }} title={tip}>
          {dot}
        </span>
      )}
    </span>
  );
}

/**
 * Your round check: empty, filled as far as it is reviewed (share, 0 to 1), or done; its tooltip says it's yours, as your agent's
 * marks say they're its (shared/calls.tsx#CallMark).
 */
export function CheckButton({
  state,
  onClick,
  label,
  size = 18,
  share,
}: {
  state: State;
  onClick: () => void;
  label: string;
  size?: number;
  share?: number;
}) {
  return (
    <button
      type="button"
      class={`ck ${state}`}
      style={{ width: `${size}px`, height: `${size}px`, "--p": share }}
      aria-pressed={
        state === "done" ? true : state === "part" ? "mixed" : false
      }
      aria-label={
        state === "done"
          ? `Your check, reviewed: mark ${label} not reviewed`
          : `Your check: mark ${label} reviewed`
      }
      {...tip(
        state === "done"
          ? "Your check: reviewed. Press to mark it not reviewed"
          : state === "part"
            ? "Your check: partly reviewed. Mark the rest"
            : "Your check: mark it reviewed",
        state === "done" ? "uncheck" : "act"
      )}
      onClick={(e) => (e.stopPropagation(), onClick())}
    >
      <Check size={Math.round(size * 0.62)} />
    </button>
  );
}
