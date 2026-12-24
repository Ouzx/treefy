import { nodes, parse } from "@treefy/core";
import type { Hunk, Link, Review } from "@treefy/core";
import { Fragment } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";

import { CallPop } from "../../shared/AgentCall";
import { Badge, Seg, useFold } from "../../shared/bits";
import { body, NEEDLESS, needlessOf } from "../../shared/derive";
import type { DocView } from "../../shared/derive";
import { codeCalls, placeCalls } from "../../shared/first";
import { CheckButton } from "../../shared/FlowTree";
import { Guard } from "../../shared/Guard";
import {
  priorOf,
  revertHunk,
  sideOf,
  sides,
  SinceLines,
  Split,
  twoSided,
  UndoHunk,
} from "../../shared/Hunk";
import type { Focus } from "../../shared/Hunk";
import {
  Alert,
  Columns,
  External,
  Message,
  PathIcon,
} from "../../shared/icons";
import { between, columns, indentOf } from "../../shared/lines";
import { span, where } from "../../shared/marks";
import type { Units } from "../../shared/marks";
import { Minimap } from "../../shared/Minimap";
import { excusedIn } from "../../shared/prs";
import { keepBelow } from "../../shared/scroll";
import { tip } from "../../shared/Tip";
import { ago, plural, splitPath } from "../../shared/util";
import {
  active,
  go,
  marked,
  marks,
  notes,
  notesOn,
  prereviews,
  route,
  settings,
  shown,
  src,
  writeNote,
} from "../../store";
import type { Item } from "./cards";
import { LeftOut, useGaps, useNear } from "./gaps";
import { Lines } from "./Lines";
import { doubtsOf, short } from "./Review";

const gone = new WeakMap<Review, Set<string>>();
/** The nodes a review's diff trees hold only before the change, as `doc#id`. */
function removedIn(r: Review) {
  let out = gone.get(r);
  if (!out) {
    out = new Set(
      r.docs.flatMap((d) =>
        nodes(parse(d.tree)).flatMap(([id, n]) =>
          n.diff === "-" ? [`${d.path}#${id}`] : []
        )
      )
    );
    gone.set(r, out);
  }
  return out;
}

/** A change picked by a press on its own card: it is in view already, so picking it moves nothing. Any key lets go of it. */
let quietPick = false;
/** Whether the last pick was a press on its card, which it lets go of: Review's and the Wizard's cards pick so. */
export const pressed = () => {
  const was = quietPick;
  quietPick = false;
  return was;
};

/** A change's card (Card); one that fails to draw says so in its place, its file a press away, the others as they were. */
export function ChangeCard(p: Parameters<typeof Card>[0]) {
  const { f, key } = p.its[0]!;
  return (
    <Guard
      of={p.review}
      instead={(why) => (
        <div class="chg" data-hunk={key}>
          <div class="ch">
            <div class="chin">
              <PathIcon path={f.path} size={14} />
              <span class="fp" title={f.path}>
                {f.path}
              </span>
            </div>
          </div>
          <div class="cx">
            <Alert size={13} /> This card can't be drawn: {why}
            <button
              type="button"
              class="btn small"
              onClick={() =>
                go({ view: "files", file: f.path, entry: shown.value })
              }
            >
              Open the file
            </button>
          </div>
        </div>
      )}
    >
      <Card {...p} />
    </Guard>
  );
}

/**
 * A file's changes in one card, or one change when the settings split files by their changes: its file and lines, the nodes that
 * explain them, the pre-review's calls (on lines under them), its check; folded to its header once reviewed.
 */
function Card({
  its: group,
  review,
  u,
  names,
  titles,
  cur,
  sel,
  lead = true,
  skip,
  here,
  unexplained = true,
  onPick,
  onCheck,
  onNode,
}: {
  its: Item[];
  review: Review;
  u: Units;
  names: Map<string, Map<string, string>>;
  titles: ReadonlyMap<string, string>;
  cur?: DocView;
  sel: boolean;
  /** The file's first card in its list: the calls on the whole file read on it. */
  lead?: boolean;
  /** The node shown above the card: its calls read there, not here. */
  skip?: { doc: string; node: string };
  /** The node picked beside it, by id: no link to where you already are. */
  here?: { doc: string; id: string };
  /** Whether a change no node explains says so: not in a repo with no tree docs, where none does (Diff). */
  unexplained?: boolean;
  /** Picks it: the keys are on it then, in Review and in the Wizard. */
  onPick?: () => void;
  onCheck: () => void;
  onNode: (doc: string, id: string) => void;
}) {
  const its = useMemo(
    () => [...group].sort((a, b) => a.i - b.i),
    [group.map((x) => x.key).join(","), group[0]!.f]
  );
  const { f } = its[0]!;
  const parts = useMemo(
    () => its.flatMap((it) => (it.i >= 0 ? [{ it, h: f.hunks[it.i]! }] : [])),
    [its]
  );
  const hs = useMemo(() => parts.map((p) => p.h), [parts]);
  // One change: its lines, its side and its undo in the header
  const h = its.length === 1 ? hs[0] : undefined;
  const keys = its.map((x) => u.change.get(x.key) ?? "");
  const done = keys.every((k) => marks.value.has(k));
  // Read first: a must-read node explains it, the agent doubted lines of it, a pre-review called it
  const must = keys.some((k) => u.must.has(k));
  const ix = its.map((x) => x.i);
  // Each the same while what it's read from is, so the lines drawn from them keep their rows (Lines.tsx)
  const all = doubtsOf(review);
  const doubted = useMemo(
    () => all.filter((d) => d.file === f.path && ix.includes(d.hunk)),
    [all, f.path, ix.join(",")]
  );
  // Each call once: the node's above on its card, the file's on its first card, one on lines under them
  const pre = prereviews.value.get(active.value ?? "");
  const placed = useMemo(
    () =>
      placeCalls(
        codeCalls(pre, f.path, hs).filter(
          (c) => !(skip && c.at.doc === skip.doc && c.at.node === skip.node)
        ),
        hs
      ),
    [pre, f.path, hs, skip?.doc, skip?.node]
  );
  const top = lead ? placed.top : [];
  // What the card's minimap draws, and each part's Lines: its lines and your agent's marks on them
  const mapParts = useMemo(
    () =>
      parts.map((p, k) => ({
        h: p.h,
        calls: placed.at[k],
        doubts: doubted.filter((d) => d.hunk === p.it.i),
      })),
    [parts, placed, doubted]
  );
  const inner = useRef<HTMLDivElement>(null);
  const fold = settings.value.fold;
  const [open, setOpen] = useState(!(done && fold));
  // Reviewed, its body eases shut and opened again eases open; a long one at once: it draws only the lines in view, so it opens
  // and folds in a frame, and an ease over its whole height would only slide past them
  const big = hs.reduce((n, x) => n + x.lines.length, 0) > 300;
  const drawn = useFold(open, big ? 0 : undefined);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (done && fold) {
      if (open) {
        keepBelow(card.current, big ? 0 : 350);
      }
      setOpen(false);
    }
    if (!done) {
      setOpen(true);
    }
  }, [done, fold]);
  // The nodes that explain it, once a name: a node reworded is in the diff tree twice, its old line and its new one, and the new one wins
  const removed = removedIn(review);
  const explains = useMemo(() => {
    const seen = new Map<string, Link>();
    for (const l of review.links) {
      if (l.file !== f.path || !ix.includes(l.hunk)) {
        continue;
      }
      const key = `${l.doc}#${names.get(l.doc)?.get(l.node) ?? l.node}`;
      const prev = seen.get(key);
      if (
        !prev ||
        (removed.has(`${prev.doc}#${prev.node}`) &&
          !removed.has(`${l.doc}#${l.node}`))
      ) {
        seen.set(key, l);
      }
    }
    return [...seen.values()];
  }, [review, f, ix.join(","), names]);
  const loose = unexplained && !explains.length;
  // Why no node needs to: what the change is, by rule; else its agent's word, its flag answered in the PR
  const spare = useMemo(() => {
    const by = needlessOf(review);
    const why = its.map((x) => by.get(x.key));
    return why.every(Boolean) ? NEEDLESS[why[0]!] : undefined;
  }, [review, its]);
  const said =
    loose && !spare
      ? excusedIn(shown.value ?? "", review).get(f.path)
      : undefined;
  const links = explains.filter(
    (l) => !(here && l.doc === here.doc && l.node === here.id)
  );
  const [add, del] = useMemo(() => {
    const all = hs.flatMap((x) => body(x.lines));
    return ["+", "-"].map((k) => all.filter((l) => l[0] === k).length);
  }, [hs]);
  const { dir, name: base } = splitPath(f.path);
  // An untracked file the review didn't read says why: over 1 MB, or past the first few hundred
  const status = f.from
    ? `renamed from ${f.from}`
    : f.unread
      ? `${f.status}, not read: ${f.unread}`
      : f.binary
        ? "binary"
        : f.retyped
          ? "type changed"
          : f.status === "modified"
            ? ""
            : f.status;
  const at =
    parts.length > 1 ? { file: f.path } : { file: f.path, lines: span(h) };
  const n = notesOn(notes.value, at).length;
  // Old beside new for the whole card: any of its changes turned so, or rewritten in a wide pane
  const side = parts.some((p) => sideOf(p.it.key, p.h));
  const sides2 = parts.some((p) => twoSided(p.h));
  // Changed since you reviewed an earlier version of it: what moved since then first, the whole a press away
  const remembered = marked.value;
  const prior = useMemo(
    () => (done ? [] : hs.map((x) => priorOf(u, f.path, x.lines))),
    [done, hs, u, remembered]
  );
  // Whole at first; what moved since your review a press away (Shift and Q flips the card picked)
  const [whole, setWhole] = useState(true);
  const gaps = useGaps(f, ix, useNear(card));
  // The indentation every line it shows shares, its changes' and the lines opened around them, left out as the settings say
  const { dedent, tabWidth } = settings.value;
  const cut = useMemo(
    () =>
      dedent
        ? columns(
            indentOf([
              ...hs.flatMap((x) => body(x.lines).map((l) => l.slice(1))),
              ...gaps.texts,
            ]),
            tabWidth
          )
        : 0,
    [hs, gaps.texts, dedent, tabWidth]
  );
  // A call or a doubt on lines pins to them as the agent's mark in their numbers' room, which the card widens for it
  const pins = doubted.length > 0 || placed.at.some((x) => x.length > 0);
  // Each call and doubt once, its mark beside what it's about: one on lines at their numbers while they're drawn; the file's, and
  // those on lines folded away or read as what moved since your review, behind the header's mark
  const lined = (k: number) => drawn.shown && !(prior[k] && !whole);
  const headCalls = [
    ...top,
    ...placed.at.flatMap((x, k) => (lined(k) ? [] : x)),
  ];
  const headDoubts = doubted.filter(
    (d) => !lined(parts.findIndex((p) => p.it.i === d.hunk))
  );
  const agent = (headCalls.length > 0 || headDoubts.length > 0) && (
    <CallPop calls={headCalls} doubts={headDoubts} />
  );
  // Its check's zone: from the left edge to the file's icon, or at the right end past its buttons, as the settings say
  const right = settings.value.check === "right";
  const undoes =
    review.target.kind === "worktree" &&
    f.status === "modified" &&
    !f.binary &&
    !f.retyped &&
    !!src.value.hunk &&
    !!route.value.entry;
  const undo = (x: Hunk) =>
    undoes && <UndoHunk onUndo={() => revertHunk(route.value.entry!, f, x)} />;
  const zone = (
    <span
      class={`chz ${right ? "end" : ""}`}
      title={
        done
          ? "Your check: reviewed. Press to mark it not reviewed"
          : "Your check: mark it reviewed"
      }
      onClick={(e) => {
        e.stopPropagation();
        // A press marks it where it is, as the check does
        if (onPick && !sel) {
          quietPick = true;
        }
        onPick?.();
        onCheck();
      }}
    >
      {right && h && undo(h)}
      <CheckButton
        state={done ? "done" : "todo"}
        label={parts.length > 1 ? "this file's changes" : "this change"}
        onClick={onCheck}
      />
      {!right && h && undo(h)}
      {!right && <PathIcon path={f.path} size={14} />}
    </span>
  );
  return (
    <div
      ref={card}
      class={`chg ${done ? "done" : "todo"} ${sel ? "sel" : ""} ${open ? "open" : ""}`}
      data-hunk={its[0]!.key}
      data-at={JSON.stringify(at)}
      data-reading={gaps.reading || undefined}
      // A press on it, but on its header, a control, a line number or words being picked, picks it where it is: Space marks it then
      onClick={(e) => {
        const t = e.target as Element;
        if (
          onPick &&
          !sel &&
          !t.closest(".ch, button, a, input, .ln") &&
          getSelection()?.isCollapsed !== false
        ) {
          quietPick = true;
          onPick();
        }
      }}
    >
      <div
        class="ch"
        title={open ? "Fold it to this line" : "Unfold it"}
        // Two zones: its check's, at the left edge to the file's icon or at the right end, marks it; the rest folds it, as a
        // reviewed one folded shut opens to be read again, its mark kept. Its buttons keep their own press. Presses in a row pick no
        // words, as a double or triple click would
        onMouseDown={(e) => e.detail > 1 && e.preventDefault()}
        onClick={() => {
          // A press folds it where it is: the view stays where you scrolled it
          if (onPick && !sel) {
            quietPick = true;
          }
          onPick?.();
          setOpen(!open);
        }}
      >
        {/* A row of its own, so slim zen holds it centered in the part of the bar in sight (zen-head.css) */}
        <div class="chin">
          {right ? (
            <PathIcon path={f.path} size={14} />
          ) : (
            <>
              {zone}
              {agent}
            </>
          )}
          <span class="fp" title={f.path}>
            <span class="dir">{dir}</span>
            {base}
          </span>
          <span class="where">
            {parts.length > 1 ? plural(parts.length, "change") : where(h, f)}
          </span>
          {status && (
            <Badge
              tone={
                f.status === "added"
                  ? "green"
                  : f.status === "deleted"
                    ? "red"
                    : undefined
              }
            >
              {status}
            </Badge>
          )}
          {prior.some(Boolean) && (
            <Badge
              tone="amber"
              title={`You reviewed an earlier version of it ${ago(prior.find(Boolean)!.at)}`}
            >
              changed since your review
            </Badge>
          )}
          {must && (
            <Badge
              tone="red"
              title="A must-read node explains it: read it, and check it on its own"
            >
              must read
            </Badge>
          )}
          <span class="spacer" />
          {hs.length > 0 && (
            <span class="num counts">
              <span class="plus">+{add}</span> <span class="minus">−{del}</span>
            </span>
          )}
          <button
            type="button"
            class={`cm ${n ? "has" : ""}`}
            {...tip(
              parts.length > 1
                ? "Add this file's changes to the review session"
                : "Add this change to the review session",
              "note"
            )}
            aria-label="Add it to the review session"
            onClick={(e) => (e.stopPropagation(), writeNote(at))}
          >
            <Message size={13} />
            {n ? <span>{n}</span> : null}
          </button>
          {sides2 && (
            <button
              type="button"
              class={`cm sidebtn ${side ? "on" : ""}`}
              aria-pressed={side}
              {...tip(side ? "One column" : "Old beside new", "split")}
              aria-label={
                side ? "Show it in one column" : "Show it old beside new"
              }
              onClick={(e) => {
                e.stopPropagation();
                sides.value = new Map([
                  ...sides.value,
                  ...parts.map((p) => [p.it.key, !side] as const),
                ]);
              }}
            >
              <Columns size={13} />
            </button>
          )}
          <button
            type="button"
            class="cm"
            title="Open the whole file in Files, at this change"
            aria-label="Open the whole file"
            onClick={(e) => (
              e.stopPropagation(),
              go({
                view: "files",
                file: f.path,
                line: hs[0]
                  ? Math.max(1, f.status === "deleted" ? hs[0].old : hs[0].new)
                  : undefined,
                entry: shown.value,
                side: f.status === "deleted" ? "base" : "head",
              })
            )}
          >
            <External size={13} />
          </button>
          {right && agent}
          {right && zone}
        </div>
      </div>
      {drawn.shown && (
        <div class={`cbody ${big ? "big" : drawn.state}`}>
          <div
            ref={inner}
            class={`${pins ? "pins" : ""} ${cut ? "cut" : ""}`}
            style={cut ? { "--cut": String(cut) } : undefined}
          >
            {settings.value.minimap !== "off" && (
              <Minimap
                of={inner}
                parts={mapParts}
                gaps={gaps.runs}
                every={settings.value.minimap === "on"}
              />
            )}
            {(h?.context || links.length > 0 || loose) && (
              <div class="cx">
                {h?.context && <span class="ctx mono">{h.context}</span>}
                {links.map((l) => (
                  <button
                    type="button"
                    key={`${l.doc}#${l.node}`}
                    class="chip link"
                    title={`${l.by === "symbol" ? "By symbol" : "By path"}: ${l.ref}`}
                    onClick={(e) => (
                      e.stopPropagation(),
                      onNode(l.doc, l.node)
                    )}
                  >
                    →{" "}
                    {l.doc === cur?.doc.path
                      ? ""
                      : `${short(titles.get(l.doc) ?? l.doc)} › `}
                    {short(names.get(l.doc)?.get(l.node) ?? l.node)}
                  </button>
                ))}
                {loose &&
                  (spare || said ? (
                    <span
                      class={`chip ${said ? "agt" : ""}`}
                      title={
                        said
                          ? "Its agent answered its flag: no node is missing"
                          : undefined
                      }
                    >
                      needs no node: {spare ?? said}
                    </span>
                  ) : (
                    <span class="chip flag">
                      <Alert size={11} /> no node explains it
                    </span>
                  ))}
              </div>
            )}
            {/* Since your review or the whole, floating at the card's top right under its header as you read down it; after its chips, so it never covers one */}
            {prior.some(Boolean) && (
              <div class="sincefloat">
                <span class="sincetoggle" onClick={(e) => e.stopPropagation()}>
                  <Seg
                    value={whole ? "whole" : "since"}
                    onChange={(v) => setWhole(v === "whole")}
                    options={[
                      { value: "since", label: "Since your review" },
                      { value: "whole", label: "Whole" },
                    ]}
                  />
                </span>
              </div>
            )}
            {/* Its code scrolls sideways as one, every block as wide as its widest line (ADR-123) */}
            <div class={`cscroll ${side ? "split" : ""}`}>
              {parts.map(({ it, h: x }, k) => {
                const then = prior[k];
                // The lines the picked flow's node names: lit, their numbers saying which node and what it names
                const link = review.links.find(
                  (l) =>
                    l.file === f.path &&
                    l.hunk === it.i &&
                    l.lines &&
                    l.doc === cur?.doc.path
                );
                const focus: Focus | undefined = link?.lines && {
                  ...link.lines,
                  title: `Lit: the node “${short(names.get(link.doc)?.get(link.node) ?? link.node)}” names these lines, by ${link.ref}`,
                };
                const own = mapParts[k]!.doubts;
                return (
                  <Fragment key={it.key}>
                    {gaps.at(
                      k,
                      side,
                      parts.length > 1 ? x.context : undefined,
                      between(ix, k).length > 0 && (
                        <LeftOut
                          f={f}
                          hs={between(ix, k).map((i) => f.hunks[i]!)}
                          side={side}
                          sides={gaps.sides}
                        />
                      )
                    )}
                    {parts.length > 1 && undoes && (
                      <div class="hbar">
                        <span class="faint">{where(x, f)}</span>
                        {undo(x)}
                      </div>
                    )}
                    {/* Its lines draw only near the view: a card can hold thousands, a change list tens of thousands */}
                    <div data-hunk={it.key} class="hpart">
                      {then && !whole ? (
                        <SinceLines then={then} now={x.lines} />
                      ) : side ? (
                        <Split
                          path={f.path}
                          h={x}
                          focus={focus}
                          doubted={own}
                          calls={placed.at[k]}
                          file={gaps.sides}
                        />
                      ) : (
                        <Lines
                          path={f.path}
                          h={x}
                          focus={focus}
                          doubted={own}
                          calls={placed.at[k]}
                          file={gaps.sides}
                        />
                      )}
                    </div>
                  </Fragment>
                );
              })}
              {gaps.at(parts.length, side)}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
