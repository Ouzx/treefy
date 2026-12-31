import { computed } from "@preact/signals";
import { modeSaid, symbolLines } from "@treefy/core";
import type { Hunk, Review } from "@treefy/core";
import { Fragment } from "preact";
import { useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";

import { CallPop } from "../../shared/AgentCall";
import { MustMark, useFold } from "../../shared/bits";
import { letGo, placed as put } from "../../shared/camera";
import { body, hk } from "../../shared/derive";
import { codeCalls, placeCalls } from "../../shared/first";
import { CheckButton } from "../../shared/FlowTree";
import { Guard } from "../../shared/Guard";
import { sideOf, sides, Split, twoSided } from "../../shared/Hunk";
import type { Focus } from "../../shared/Hunk";
import { Alert, Columns, PathIcon } from "../../shared/icons";
import { between, columns, endsSaid, indentOf } from "../../shared/lines";
import { span } from "../../shared/marks";
import type { Units } from "../../shared/marks";
import { Minimap } from "../../shared/Minimap";
import { folding, scrollerOf } from "../../shared/scroll";
import { tip } from "../../shared/Tip";
import { ago, plural, splitPath, zoomOf } from "../../shared/util";
import { active, marks, prereviews, settings, shown, src } from "../../store";
import { imageType } from "../../types";
import { ImageSides } from "../files/BinaryFile";
import type { Item } from "./cards";
import { LeftOut, useGaps, useNear, useText } from "./gaps";
import { Lines } from "./Lines";
import type { Part } from "./one";
import { cutTo, sought, textOf } from "./part";
import type { FilePart } from "./part";
import { doubtsOf } from "./Review";
import { fileSince } from "./since";
import type { News } from "./since";

const SHUT = [false, false] as const;

/** A change picked by a press on its own card: it is in view already, so picking it moves nothing. Any key lets go of it. */
let quietPick = false;
/** Whether the last pick was a press on its card, which it lets go of: Review's and the Wizard's cards pick so. */
export const pressed = () => {
  const was = quietPick;
  quietPick = false;
  return was;
};

/**
 * Whether a hunk changes lines a node's link doesn't name: only then does lighting the ones it names say something. A removed line
 * counts where it was, before the line after it.
 */
export function reaches(h: Hunk, { side, first, last }: Omit<Focus, "title">) {
  let [old, now] = [h.old, h.new];
  for (const l of body(h.lines)) {
    const at = side === "+" ? now : old;
    if (l[0] !== " " && (at < first || at > last + 1)) {
      return true;
    }
    old += Number(l[0] !== "+");
    now += Number(l[0] !== "-");
  }
  return false;
}

/** A change's card (Card); one that fails to draw says so in its place, the others as they were. */
export function ChangeCard(p: Parameters<typeof Card>[0]) {
  const { f, key } = p.its[0]!;
  return (
    <Guard
      of={p.review}
      instead={(why) => (
        <div class="chg" data-hunk={key}>
          <div class="ch">
            <PathIcon path={f.path} size={14} />
            <span class="fp" title={f.path}>
              {f.path}
            </span>
          </div>
          <div class="cx">
            <Alert size={13} /> This card can't be drawn: {why}
          </div>
        </div>
      )}
    >
      <Card {...p} />
    </Guard>
  );
}

/**
 * A file's changes in one card, with what it takes to read and check them: its path, whether the file is new, gone or moved, its lines
 * added and removed, old beside new, your agent's word on its code, its check; folded to its header once reviewed. With `news`, what's
 * new to you in it alone: what moved since you checked it, a change you never checked whole.
 */
function Card({
  its: group,
  review,
  u,
  news,
  sel,
  lead = true,
  must = false,
  parts: under,
  fns,
  only,
  stays = false,
  as,
  onPick,
  onCheck,
}: {
  its: Item[];
  review: Review;
  u: Units;
  news?: News;
  sel: boolean;
  /** The file's first card in its list: the calls on the whole file read on it. */
  lead?: boolean;
  /** Say that a must-read node explains it: where no tree beside it does (Diff, and a step of the Wizard on another node). */
  must?: boolean;
  /** The nodes it's read under: the lines they name are lit, as a change can hold more than theirs. */
  parts?: readonly Part[];
  /** The functions of its file it's read for, by their names: each open whole, the changes lit in it (ADR-164). */
  fns?: readonly string[];
  /** The part of its file it's read for (ADR-174): the change's other lines a row over it and one under it, which open them. */
  only?: FilePart;
  /** Checked, it stays open: what's read beside it isn't all read yet. */
  stays?: boolean;
  /** The change it's found by, folded: its first, but where a card before it holds that one. */
  as?: string;
  /** Picks it: the keys are on it then, in Review and in the Wizard. */
  onPick?: () => void;
  onCheck: () => void;
}) {
  const its = useMemo(
    () => [...group].sort((a, b) => a.i - b.i),
    [group.map((x) => x.key).join(","), group[0]!.f]
  );
  const { f } = its[0]!;
  // The file as its card reads it, and where each of its changes is in that: more than one where only parts of it moved since your check
  const read = useMemo(
    () =>
      news
        ? fileSince(
            f,
            news,
            (i) => u.change.get(hk(f.path, i)),
            its.map((x) => x.i)
          )
        : undefined,
    [f, its, news, u]
  );
  const every = useMemo(
    () =>
      its.flatMap((it) =>
        it.i < 0
          ? []
          : (read?.at.get(it.i) ?? [it.i]).map((at) => ({
              it,
              at,
              h: (read?.f ?? f).hunks[at]!,
            }))
      ),
    [its, read]
  );
  /** Whether it reads otherwise than in the change: line numbers before it are the file's as you left it. */
  const since = !!read && read.f !== f;
  const then = its
    .map((x) => news?.was.get(u.change.get(x.key) ?? ""))
    .find(Boolean);
  // Only the part it's read for, but with the whole file asked for. A name is looked for in the file as the change leaves it: a new
  // one's text is its change, any other's is read
  const { value: looked } = useMemo(
    () => computed(() => its.some((x) => x.key === sought.value)),
    [its]
  );
  const part = settings.value.lines === "whole" || looked ? undefined : only;
  const fresh = !since && f.status === "added" && every.length === 1;
  const text = useText(
    f,
    !!part?.symbol && !part.lines && !fresh && every.length > 0
  );
  const finding = text === undefined;
  const [openTo, setOpenTo] = useState<readonly [boolean, boolean]>(SHUT);
  const own = useMemo(
    () => (part?.symbol && fresh ? textOf(every[0]?.h) : text?.join("\n")),
    [part?.symbol, fresh, every, text]
  );
  const cut = useMemo(() => {
    const at =
      part?.lines ??
      (part?.symbol && own ? symbolLines(own, part.symbol) : undefined);
    return (
      at &&
      cutTo(
        every.map((p) => p.h),
        at,
        openTo
      )
    );
  }, [every, own, part?.symbol, part?.lines?.join(","), openTo]);
  const parts = useMemo(
    () =>
      cut?.kept.map(({ k, h, pieces }) => ({
        ...every[k]!,
        h,
        pieces,
        uncut: every[k]!.h,
      })) ?? every.map((p) => ({ ...p, pieces: [p.h], uncut: p.h })),
    [every, cut]
  );
  const hs = useMemo(() => parts.map((p) => p.h), [parts]);
  // One change: a note on it names its lines
  const h = its.length === 1 ? f.hunks[its[0]!.i] : undefined;
  const keys = its.map((x) => u.change.get(x.key) ?? "");
  // Its own marks alone draw it again: a change read to its end has hundreds of cards
  const { value: done } = useMemo(
    () => computed(() => keys.every((k) => marks.value.has(k))),
    [keys.join(",")]
  );
  const ix = parts.map((p) => p.at);
  // Each the same while what it's read from is, so the lines drawn from them keep their rows (Lines.tsx)
  const all = doubtsOf(review);
  const doubted = useMemo(
    () =>
      all.filter((d) => d.file === f.path && its.some((x) => x.i === d.hunk)),
    [all, f.path, its]
  );
  // Each call once: the file's on its first card, one on lines at them
  const pre = prereviews.value.get(active.value ?? "");
  const placed = useMemo(
    () =>
      placeCalls(
        // Only what's worth a look: a place it calls fine to skim has no mark, on its lines either
        codeCalls(pre, f.path, hs).filter((c) => c.call !== "✓"),
        hs
      ),
    [pre, f.path, hs]
  );
  // One on lines left out here is said by its header
  const away = useMemo(
    () =>
      cut
        ? codeCalls(
            pre,
            f.path,
            every.map((p) => p.h)
          ).filter(
            (c) =>
              c.call !== "✓" &&
              !placed.top.includes(c) &&
              !placed.at.some((x) => x.includes(c))
          )
        : [],
    [cut, pre, every, placed]
  );
  const top = [...(lead ? placed.top : []), ...away];
  // What the card's minimap draws, and each part's Lines: its lines and your agent's marks on them
  const mapParts = useMemo(
    () =>
      parts.map((p, k) => ({
        h: p.h,
        calls: placed.at[k],
        // One on lines as you left them is on none of what's shown of its change
        doubts: doubted.filter(
          (d) =>
            d.hunk === p.it.i &&
            ((!since && !cut) ||
              (d.lines[0] < p.h.new + p.h.newLines && d.lines[1] >= p.h.new))
        ),
      })),
    [parts, placed, doubted, cut]
  );
  // Each piece's own: one on lines in two of them is marked on the first alone
  const pieces = useMemo(
    () =>
      parts.map((p, k) => {
        const firstOn = (lines?: readonly [number, number]) =>
          Math.max(
            0,
            p.pieces.findIndex(
              (h) =>
                !!lines && lines[0] < h.new + h.newLines && lines[1] >= h.new
            )
          );
        const { calls = [], doubts } = mapParts[k]!;
        return p.pieces.map((h, n) => ({
          calls: calls.filter((c) => firstOn(c.at.lines) === n),
          doubts: doubts.filter((d) => firstOn(d.lines) === n),
          h,
        }));
      }),
    [parts, mapParts]
  );
  const inner = useRef<HTMLDivElement>(null);
  // A picture is drawn as Files draws it; with no line of its own and no picture, the header says all there is
  const entry = shown.value;
  const picture = !!(f.binary && entry && imageType(f.path) && src.value.image);
  const some = parts.length > 0 || picture;
  const { check, dedent, fold, tabWidth } = settings.value;
  const shut = done && !stays && fold;
  const [kept, setOpen] = useState(!shut);
  const card = useRef<HTMLDivElement>(null);
  // Folded, it's gone in one frame and what's under it glides up to it (ADR-173): its height eased had all under it laid out and
  // painted again at each frame, right as you press on to the next. In the render that its check brings, before the page's camera sets off
  const folds = useRef<() => void>(undefined);
  const was = useRef(shut);
  const turns = was.current !== shut;
  if (turns) {
    was.current = shut;
    // oxlint-disable-next-line react/refs -- what's under it is measured as it stands before this render's fold, which an effect is too late for
    folds.current = shut && kept && some ? folding(card) : undefined;
    setOpen(!shut);
  }
  const unfolded = turns ? !shut : kept;
  const open = unfolded && some;
  // Opened again its body eases open; a long one at once: it draws only the lines in view, and an ease over its whole height would only
  // slide past them
  const big = hs.reduce((n, x) => n + x.lines.length, 0) > 300;
  const eased = useFold(open);
  useLayoutEffect(() => {
    if (!open) {
      folds.current?.();
    }
    folds.current = undefined;
  }, [open]);
  const [add, del] = useMemo(() => {
    const all = every.flatMap((p) => body(p.h.lines));
    const count = (k: string) => all.filter((l) => l[0] === k).length;
    return [count("+"), count("-")];
  }, [every]);
  const { dir, name: base } = splitPath(f.path);
  // An untracked file the review didn't read says why: over 1 MB, or past the first few hundred
  const kind = f.from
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
  // Its mode once, on the card whose check holds it (packages/core/src/marks.ts#changeMark)
  const status = [
    then ? `since your check, ${ago(then.at)}` : kind,
    its[0]!.i <= 0 && modeSaid(f),
    !then && endsSaid(every.map((p) => p.h)),
    cut &&
      (cut.above || cut.below) &&
      `only ${part?.lines ? `lines ${part.lines.join("–")}` : part?.symbol}`,
  ]
    .filter(Boolean)
    .join(", ");
  const at =
    its.length > 1 ? { file: f.path } : { file: f.path, lines: span(h) };
  // Old beside new for the whole card: any of its changes turned so, or rewritten in a wide pane
  const side = parts.some((p) =>
    // A function read whole is one column, unless turned by hand
    fns?.length ? sides.value.get(p.it.key) : sideOf(p.it.key, p.uncut)
  );
  const sides2 = parts.some((p) => twoSided(p.uncut));
  const gaps = useGaps(read?.f ?? f, ix, useNear(card), f, fns);
  // A new file's lines take their colors from it whole, though a part of it is drawn
  const [lead0] = parts;
  const sidesOf = useMemo(
    () =>
      cut && fresh && lead0
        ? {
            at: [0, lead0.h.new - 1] as [number, number],
            base: "",
            head: own ?? textOf(every[0]?.h) ?? "",
          }
        : gaps.sides,
    [cut, fresh, lead0, own, gaps.sides]
  );
  // The gaps drawn: none where the part begins or ends inside a change
  const runs = useMemo(
    () =>
      cut
        ? gaps.runs.filter(
            (_, n) =>
              !(cut.through[0] && gaps.before[n] === 0) &&
              !(cut.through[1] && gaps.before[n] === parts.length)
          )
        : gaps.runs,
    [cut, gaps.runs, gaps.before.join(","), parts.length]
  );
  // What's opened over the part moves the page with it, before a line is drawn: later, the part may be too far off to be drawn at all
  const partAt = useRef<{ part: Element; y: number } | null>(null);
  useLayoutEffect(() => {
    const at = partAt.current;
    const pane = scrollerOf(card.current);
    partAt.current = null;
    if (at && pane) {
      letGo(pane);
      pane.scrollTop += (at.part.getBoundingClientRect().top - at.y) / zoomOf();
      put(pane);
    }
  }, [openTo]);
  /** A row for what's left out over the part, or under it. */
  const rest = (up: boolean) => {
    const n = up ? cut?.above : cut?.below;
    return n ? (
      <div class="cgap">
        <button
          type="button"
          class={`cmore cpart ${up ? "up" : "down"}`}
          title={`Show the change's lines ${up ? "above" : "below"}`}
          onClick={(e) => {
            e.stopPropagation();
            if (up) {
              const part = card.current!.querySelector(".hpart > .vlist");
              partAt.current = part && {
                part,
                y: part.getBoundingClientRect().top,
              };
            }
            setOpenTo(([a, b]) => (up ? [true, b] : [a, true]));
          }}
        >
          <span class="cma">{up ? "↑" : "↓"}</span>
          {plural(n, "line")} of this change
        </button>
      </div>
    ) : null;
  };
  // The indentation every line it shows shares, its changes' and the lines opened around them, left out: deep code reads at the left
  const inset = useMemo(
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
  // those on lines folded away or not shown, behind the header's mark
  const headCalls = [...top, ...(open ? [] : placed.at.flat())];
  const headDoubts = doubted.filter(
    (d) => !(open && mapParts.some((p) => p.doubts.includes(d)))
  );
  const agent = (headCalls.length > 0 || headDoubts.length > 0) && (
    <CallPop calls={headCalls} doubts={headDoubts} />
  );
  const zone = (
    <span
      class={`chz ${check}`}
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
      <CheckButton
        state={done ? "done" : "todo"}
        label={its.length > 1 ? "this file's changes" : "this change"}
        onClick={onCheck}
      />
    </span>
  );
  return (
    <div
      ref={card}
      class={`chg ${done ? "done" : "todo"} ${sel ? "sel" : ""} ${open ? "open" : ""}`}
      data-hunk={as ?? its[0]!.key}
      // Folded, its changes aren't on the page: which of the file's they are, for find to come to the right card of several
      data-its={its.map((x) => x.i).join(" ")}
      data-at={JSON.stringify(at)}
      data-reading={gaps.reading || finding || undefined}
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
        title={open ? "Fold it to this line" : some ? "Unfold it" : undefined}
        // Two zones: its check's, at the right end, or the left where the Lab has it, marks it; the rest folds it, as a reviewed one folded shut opens to be read again,
        // its mark kept. Its buttons keep their own press. Presses in a row pick no words, as a double or triple click would
        onMouseDown={(e) => e.detail > 1 && e.preventDefault()}
        onClick={() => {
          // A press folds it where it is, and what's under a card read to its end stays before you
          if (onPick && !sel) {
            quietPick = true;
          }
          onPick?.();
          if (open) {
            folds.current = folding(card);
          }
          setOpen(!unfolded);
        }}
      >
        {check === "left" && zone}
        <PathIcon path={f.path} size={14} />
        <span class="fp" title={f.path}>
          <span class="dir">{dir}</span>
          <span>{base}</span>
        </span>
        {must && keys.some((k) => u.must.has(k)) && <MustMark />}
        {status && (
          <span class={`where ${then ? "" : f.status}`}>{status}</span>
        )}
        <span class="spacer" />
        {hs.length > 0 && (
          <span class="num counts">
            {add > 0 && <span class="plus">+{add}</span>}{" "}
            {del > 0 && <span class="minus">−{del}</span>}
          </span>
        )}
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
        {agent}
        {check === "right" && zone}
      </div>
      {open && finding && <p class="onehint creading">Reading…</p>}
      {open && !finding && (
        <div class={`cbody ${big ? "big" : eased}`}>
          <div
            ref={inner}
            class={`${pins ? "pins" : ""} ${inset ? "cut" : ""}`}
            style={inset ? { "--cut": String(inset) } : undefined}
          >
            {picture && (
              <ImageSides
                path={f.path}
                from={f.from}
                status={f.status}
                at={{ entry, side: "head" }}
              />
            )}
            {parts.length > 0 && settings.value.minimap !== "off" && (
              <Minimap
                of={inner}
                parts={mapParts}
                gaps={runs}
                every={settings.value.minimap === "on"}
              />
            )}
            {/* Its code scrolls sideways as one, every block as wide as its widest line (ADR-123) */}
            <div class={`cscroll ${side ? "split" : ""}`}>
              {rest(true)}
              {parts.map(({ it, at, h: x }, k) => {
                // The lines the node it's read under names: lit, their numbers saying what it names
                const link = under
                  ?.flatMap((p) => p.v.links.get(p.id) ?? [])
                  .find((l) => l.file === f.path && l.hunk === it.i && l.lines);
                const focus: Focus | undefined =
                  // By the lines before the change, none are named in what moved since
                  link?.lines &&
                  !(since && link.lines.side === "-") &&
                  reaches(x, link.lines)
                    ? {
                        ...link.lines,
                        title: `This node names these lines, by ${link.ref}`,
                      }
                    : undefined;
                return (
                  <Fragment key={at}>
                    {!(k === 0 && cut?.through[0]) &&
                      gaps.at(
                        k,
                        side,
                        // Where it sits, said only by one that starts inside something: at the left edge, its own lines say it, as a
                        // function read whole does
                        !fns?.length && /^.\s/.test(x.lines[0] ?? "")
                          ? x.context
                          : undefined,
                        between(ix, k).length > 0 && (
                          <LeftOut
                            f={f}
                            hs={between(ix, k).map(
                              (i) => (read?.f ?? f).hunks[i]!
                            )}
                            side={side}
                            sides={gaps.sides}
                          />
                        )
                      )}
                    {/* Its lines draw only near the view: a card can hold thousands, a change list tens of thousands */}
                    <div data-hunk={it.key} class="hpart">
                      {pieces[k]!.map(({ h: piece, calls, doubts }) => {
                        const Rows = side ? Split : Lines;
                        return (
                          <Rows
                            key={`${piece.old} ${piece.new}`}
                            path={f.path}
                            h={piece}
                            focus={focus}
                            doubted={doubts}
                            calls={calls}
                            file={sidesOf}
                          />
                        );
                      })}
                    </div>
                  </Fragment>
                );
              })}
              {!cut?.through[1] && gaps.at(parts.length, side)}
              {rest(false)}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
