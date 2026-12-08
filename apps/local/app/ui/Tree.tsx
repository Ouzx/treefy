import { textOf } from "@treefy/core";
import type { Span, Tree } from "@treefy/core";
import type { ComponentChildren } from "preact";
import { useRef } from "preact/hooks";

import type { State } from "../lib/marks";
import { groups, parts, unmarked } from "../lib/tree";
import type { Group } from "../lib/tree";
import { set, settings } from "../store";
import type { Call } from "../types";
import { CallMark, Pill, Spans, tip } from "./bits";
import { Check, Flag, Info, Message } from "./icons";

/** What a node shows beside its words. */
export interface Decor {
  /** How far it is reviewed; undefined when there is nothing of it to review. */
  state?: State;
  /** How much of it is reviewed, 0 to 1: how far a partly reviewed check fills. */
  share?: number;
  /** Its line, notes or section changed. */
  changed?: boolean;
  /** Its section, and whether its words changed. */
  section?: { changed: boolean };
  /** Whether its section and flags show under it. */
  open?: boolean;
  flags?: number;
  /** The code changes it explains. */
  codes?: number;
  /** Open notes left on it. */
  notes?: number;
  /** The nodes a fold hides under it. */
  hidden?: number;
  /** A must-read node: its changes read first, each checked on its own. */
  must?: boolean;
  /** The pre-review's call on it, the worst of them; pressed, its why opens under it. */
  call?: Call;
}

type Place = { path: string; line?: number; symbol?: string };

export interface TreeProps {
  tree: Tree;
  /** The doc it draws: its nodes can then be mentioned in the review session. */
  doc?: string;
  closed?: ReadonlySet<string>;
  keep?: (id: string) => boolean;
  sel?: string;
  linked?: ReadonlySet<string>;
  decor?: (id: string) => Decor;
  /** What opens under a node: its section, its flags. */
  under?: (id: string) => ComponentChildren;
  onPress?: (id: string) => void;
  onFold?: (id: string) => void;
  onCheck?: (id: string) => void;
  onOpen?: (id: string) => void;
  onComment?: (id: string) => void;
  onRef?: (p: Place) => void;
  onWiki?: (l: { doc: string; node?: string }) => void;
  dense?: boolean;
  /** Every node in full, whatever Details says. */
  full?: boolean;
}

/**
 * A tree as blocks, one a node with its notes, so whatever marks a node (pressed, linked, reviewed) covers its notes too.
 * Modern draws each level's line and a dot a node; classic keeps the text rails the doc holds.
 */
export function FlowTree(props: TreeProps) {
  const classic = settings.value.tree === "classic";
  const list = groups(props.tree, props.closed, props.keep);
  // The node unfolded last: the nodes it shows now grow in under it, a beat apart; another tree starts still
  const grew = useRef<string | undefined>(undefined);
  const drawn = useRef(props.tree);
  if (drawn.current !== props.tree) {
    drawn.current = props.tree;
    grew.current = undefined;
  }
  const p = props.onFold
    ? {
        ...props,
        onFold: (id: string) => ((grew.current = id), props.onFold!(id)),
      }
    : props;
  let k = 0;
  return (
    <div
      class={`ftree ${classic ? "classic" : "modern"} ${props.dense ? "dense" : ""}`}
      role="tree"
      data-at={props.doc && JSON.stringify({ doc: props.doc })}
    >
      {list.map((g) => (
        <Block
          key={g.id}
          g={g}
          classic={classic}
          p={p}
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
  g,
  classic,
  p,
  grow,
}: {
  g: Group;
  classic: boolean;
  p: TreeProps;
  grow?: number;
}) {
  const d = p.decor?.(g.id) ?? {};
  const pressable = !!p.onPress;
  // Modern draws a node on one line, its name first, the picked one too: what it says in full reads beside the tree; all of them in
  // full with Details on
  const full = classic || p.full || settings.value.details;
  const cls = [
    "grp",
    g.gap && "gap",
    p.sel === g.id && "sel",
    p.linked?.has(g.id) && "linked",
    d.state === "done" && "done",
    pressable && "press",
    !classic && (full ? "full" : "short"),
    grow !== undefined && "grow",
  ]
    .filter(Boolean)
    .join(" ");
  const words = (spans: Span[]) => (
    <Spans spans={spans} onRef={p.onRef} onWiki={p.onWiki} />
  );
  const pills = (marks: string[]) =>
    marks.map((mk) => <Pill key={mk} mark={mk} name={p.tree.legend[mk]} />);
  const extra = p.under?.(g.id);
  return (
    <div
      class={cls}
      data-node={g.id}
      data-name={g.name}
      style={{ "--d": g.depth, "--i": grow }}
      role="treeitem"
      aria-selected={p.sel === g.id}
      onClick={pressable ? () => p.onPress!(g.id) : undefined}
    >
      {classic && g.gap && (
        <div class={`gl ${tone(g.gap.diff)}`}>
          <span class="gm">{sign(g.gap.diff)}</span>
          <span class="rails">{g.gap.rails}</span>
        </div>
      )}
      <div class={`gl ${tone(g.diff)}`}>
        <span class="gm">{sign(g.diff)}</span>
        {classic && <span class="rails">{g.rails}</span>}
        <span class="gt" title={full ? undefined : textOf(g.spans)}>
          {classic ? (
            words(g.lead)
          ) : (
            <Words spans={g.spans} words={words} pills={pills} full={full} />
          )}
        </span>
        <Side g={g} d={d} p={p} />
      </div>
      {full &&
        g.notes.map((n, i) => (
          <div key={i} class={`gn ${tone(n.diff)}`}>
            <span class="gm">{sign(n.diff)}</span>
            {classic && <span class="rails">{n.rails}</span>}
            <span class="gt">
              {classic
                ? words(n.spans)
                : (({ marks, spans }) => [pills(marks), words(spans)])(
                    unmarked(n.spans)
                  )}
            </span>
          </div>
        ))}
      {extra && (
        <div class="gx" onClick={(e) => e.stopPropagation()}>
          {extra}
        </div>
      )}
      {!classic && <Guides g={g} d={d} onFold={p.onFold} />}
    </div>
  );
}

/**
 * A node's words, modern: its step or option as a badge, its markers as pills, then its name; on one line, what it says follows a dot, quieter, and its code is left
 * for when it opens; in full, what it says is a line of its own and its code a row of chips under it.
 */
function Words({
  spans,
  words,
  pills = (marks) => marks.map((mk) => <Pill key={mk} mark={mk} />),
  full = true,
}: {
  spans: Span[];
  words: (s: Span[]) => ComponentChildren;
  /** Its markers as pills, named by the tree's legend where the tree is at hand. */
  pills?: (marks: string[]) => ComponentChildren;
  full?: boolean;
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
  return (
    <>
      <span class="nm">
        {words(named.slice(0, lead))}
        {pills(marks)}
        {words(named.slice(lead))}
      </span>
      {desc.length > 0 &&
        (full ? (
          <span class="desc">{words(desc)}</span>
        ) : (
          <>
            <span class="s-sep" aria-hidden="true">
              ·
            </span>
            <span class="desc">{words(desc)}</span>
          </>
        ))}
      {full && refs.length > 0 && <span class="refs">{words(refs)}</span>}
    </>
  );
}

/** Every node in full, or each on one line with the picked one in full. */
export function DetailsToggle() {
  const on = settings.value.details;
  return (
    <button
      type="button"
      class="btn small ghost"
      aria-pressed={on}
      {...tip(
        on
          ? "Show each node on one line"
          : "Show every node in full: what it says, and its code",
        "details"
      )}
      onClick={() => set({ details: !on })}
    >
      Details
    </button>
  );
}

/** Where a line sits in a tree, as its guides draw it. */
export type Geo = Pick<
  Group,
  "id" | "depth" | "guides" | "last" | "kids" | "open" | "diff"
>;

/** One node on one line, as the map lists it: its levels' lines, its dot and its words. */
export function TreeLine({
  g,
  d = {},
  onPress,
}: {
  g: Group;
  d?: Decor;
  onPress?: () => void;
}) {
  const classic = settings.value.tree === "classic";
  const words = (s: Span[]) => <Spans spans={s} />;
  return (
    <div
      class={`grp one ${d.state === "done" ? "done" : ""} ${onPress ? "press" : ""}`}
      style={{ "--d": g.depth }}
      onClick={onPress}
    >
      <div class={`gl ${tone(g.diff)}`}>
        <span class="gm">{sign(g.diff)}</span>
        {classic && <span class="rails">{g.rails}</span>}
        <span class="gt">
          {classic ? (
            words(g.lead)
          ) : (
            <Words spans={g.spans} words={words} full={false} />
          )}
        </span>
      </div>
      {!classic && <Guides g={g} d={d} />}
    </div>
  );
}

/** What a dot says, by its kind: its tooltip, and the legend's words. */
export const DOTS = {
  root: "The root of the tree",
  none: "Untouched by this change",
  code: "Same text, but code it names changed",
  chg: "Its text changed",
  add: "Added in this change",
  del: "Removed in this change",
  done: "Reviewed",
  lit: "On the way to a doc this change touches",
  warn: "Code no node explains",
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
      {g.depth > 0 && !g.last && (
        <i class="gv" style={{ "--k": g.depth - 1 }} />
      )}
      {g.depth > 0 && (
        <i
          class={`ge ${tone(g.diff)}${g.last ? "" : " mid"}`}
          style={{ "--k": g.depth - 1 }}
        />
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

/** What sits at the end of a node's line: its chips, a note button, its check. */
function Side({ g, d, p }: { g: Group; d: Decor; p: TreeProps }) {
  const open = d.section || d.flags;
  return (
    <span class="gside">
      {d.must ? (
        <span
          class="chip must"
          title="Must read: its changes come first, each checked on its own"
        >
          must read
        </span>
      ) : null}
      {open && !p.onOpen ? (
        <span
          class={`chip ${d.section?.changed ? "sec changed" : d.section ? "sec" : "flag"}`}
          title={`${d.section ? "Its section" : ""}${d.section && d.flags ? " and " : ""}${d.flags ? "its flags" : ""}: beside the tree once it's picked`}
        >
          {d.section ? "§" : null}
          {d.flags ? (
            <>
              <Flag size={11} /> {d.flags}
            </>
          ) : null}
        </span>
      ) : open ? (
        <button
          type="button"
          class={`chip ${d.section?.changed ? "sec changed" : d.section ? "sec" : "flag"} ${d.open ? "on" : ""}`}
          title={
            d.open
              ? "Close what hangs under it"
              : `Open ${d.section ? "its section" : ""}${d.section && d.flags ? " and " : ""}${d.flags ? "its flags" : ""} (o)`
          }
          aria-expanded={!!d.open}
          onClick={(e) => (e.stopPropagation(), p.onOpen?.(g.id))}
        >
          {d.section ? "§" : null}
          {d.flags ? (
            <>
              <Flag size={11} /> {d.flags}
            </>
          ) : null}
        </button>
      ) : null}
      {d.codes ? (
        <span class="chip link" title="Code changes it explains">
          {d.codes}
        </span>
      ) : null}
      {d.hidden ? <span class="chip">+{d.hidden}</span> : null}
      {p.onComment && (
        <button
          type="button"
          class={`cm ${d.notes ? "has" : ""}`}
          {...tip("Add it to the review session", "note")}
          aria-label="Add it to the review session"
          onClick={(e) => (e.stopPropagation(), p.onComment!(g.id))}
        >
          <Message size={13} />
          {d.notes ? <span>{d.notes}</span> : null}
        </button>
      )}
      {d.call ? (
        <CallMark
          call={d.call}
          onClick={p.onOpen && (() => p.onOpen!(g.id))}
          title={
            p.onOpen
              ? `The pre-review's call: press for why${d.open ? "" : " (o)"}`
              : undefined
          }
        />
      ) : null}
      {d.state && p.onCheck ? (
        <CheckButton
          state={d.state}
          share={d.share}
          onClick={() => p.onCheck!(g.id)}
          label="its changes"
        />
      ) : null}
    </span>
  );
}

/** A round check: empty, filled as far as it is reviewed (share, 0 to 1), or done. */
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
          ? `Reviewed: mark ${label} not reviewed`
          : `Mark ${label} reviewed`
      }
      {...tip(
        state === "done"
          ? "Reviewed: press to mark it not reviewed"
          : state === "part"
            ? "Partly reviewed: mark the rest"
            : "Mark reviewed",
        state === "done" ? "uncheck" : "act"
      )}
      onClick={(e) => (e.stopPropagation(), onClick())}
    >
      <Check size={Math.round(size * 0.62)} />
    </button>
  );
}

/** What the dots, the checks, the colors and the chips mean, in a popover behind a button. */
export function Legend() {
  const dot = (k: string, children?: ComponentChildren) => (
    <span class={`tm ${k}`}>{children}</span>
  );
  const row = (mark: ComponentChildren, words: string) => (
    <div class="dk">
      <span class="dkm">{mark}</span>
      <span>{words}</span>
    </div>
  );
  return (
    <>
      <button
        type="button"
        class="iconbtn"
        popovertarget="dotkey"
        {...tip("What the dots and colors mean", "legend")}
        aria-label="What the dots and colors mean"
      >
        <Info size={15} />
      </button>
      <div id="dotkey" popover="auto" class="dotkey">
        <h4>A node's dot</h4>
        {row(dot("root"), DOTS.root)}
        {row(dot(""), DOTS.none)}
        {row(dot("code"), DOTS.code)}
        {row(dot("chg"), DOTS.chg)}
        {row(dot("add"), DOTS.add)}
        {row(dot("del"), DOTS.del)}
        {row(dot("done", <Check size={9} />), DOTS.done)}
        {row(dot("shut"), "Its children folded: press the dot to unfold them")}
        <h4>In the root tree</h4>
        {row(dot("chg"), "The doc changed")}
        {row(dot("code"), "Same doc, but code its nodes name changed")}
        {row(dot("lit"), DOTS.lit)}
        {row(dot("warn"), DOTS.warn)}
        <h4>Checks</h4>
        {row(<span class="ck todo" />, "Not reviewed: press to mark it")}
        {row(
          <span class="ck part" />,
          "Partly reviewed: some of what is under it"
        )}
        {row(
          <span class="ck done">
            <Check size={10} />
          </span>,
          "Reviewed"
        )}
        <h4>Lines</h4>
        {row(<span class="dkl add" />, "Added in this change")}
        {row(<span class="dkl del" />, "Removed in this change")}
        {row(<span class="dkl sel" />, "Picked")}
        {row(<span class="dkl linked" />, "Explains the change you picked")}
        <h4>Chips</h4>
        {row(
          <span class="chip sec">§</span>,
          "Its section: press to read it under the node"
        )}
        {row(
          <span class="chip flag">
            <Flag size={11} /> 1
          </span>,
          "Its flags: what treefy asks about it"
        )}
        {row(<span class="chip link">2</span>, "The code changes it explains")}
        {row(
          <span class="cm has">
            <Message size={13} />
            <span>1</span>
          </span>,
          "Open notes in your review session"
        )}
      </div>
    </>
  );
}
