import { computed, signal } from "@preact/signals";
import {
  heldAt,
  lastReviewed,
  movedSince,
  revOf,
  sameLines,
} from "@treefy/core";
import type { FileChange, Hunk, Review } from "@treefy/core";
import type { RefObject } from "preact";
import { useEffect, useLayoutEffect, useMemo, useRef } from "preact/hooks";

import { letGo, placed } from "../../shared/camera";
import type { Units } from "../../shared/marks";
import { zoomOf } from "../../shared/util";
import {
  active,
  marked,
  marks,
  marksFrom,
  name,
  reviewed,
  route,
  toast,
} from "../../store";
import type { Marked, Verdict } from "../../types";
import { useGone } from "./gone";
import { pairAt } from "./one";
import { wordsNow } from "./prose";

/** What a change holds that's new to you since you last checked some of it: what its pages show while the header's switch is on. */
export interface News {
  /** What you had checked as you came, and nobody has touched since: out of the pages. What you check there stays where it is. */
  old: ReadonlySet<string>;
  /** What you had checked and has moved since, by its mark now: as it was then. */
  was: ReadonlyMap<string, Marked>;
}

/**
 * What a mark remembers of what it marks, for a later check to show what moved since: a hunk's lines, a node's words; and, with the marks
 * there are once it's made, `now`, whether its file is read whole.
 */
export function remember(u: Units, now: ReadonlySet<string>) {
  const whole = new Map(
    [...u.files.values()].flatMap((keys) =>
      keys.every((k) => now.has(k))
        ? keys.map((k) => [k, keys.length] as const)
        : []
    )
  );
  return (k: string) => {
    const at = u.lines.get(k);
    const from = u.from.get(k);
    const node = at ? undefined : u.words.get(k);
    const pair = node && pairAt(node.v, node.id);
    const held = whole.get(k);
    return {
      ...(at ?? (pair && { lines: wordsNow(pair) })),
      ...from,
      ...(held !== undefined && { whole: held }),
    };
  };
}

/** A mark of a node's words by the node alone: what it hashes, their text, left out. */
const nodeOf = (mark: string) => mark.slice(0, mark.lastIndexOf(":"));

/**
 * What you checked and has moved since, by its mark now: a hunk by the lines it shares with one you checked, a node's words by its name,
 * else by the one it had before the change, as it may have got its own since.
 * `had` is what you had checked, `of` what each mark remembers. What no mark remembers is new to you, and never here; and each mark says
 * what one thing was, as lines you read are new to you where they're pasted: one you've checked again since is that one's.
 */
export function movedIn(
  u: Units,
  had: ReadonlySet<string>,
  of: Readonly<Record<string, Marked>>
): Map<string, Marked> {
  const live = new Set(u.all);
  const files = new Map<string, Set<Marked & { lines: string[] }>>();
  const words = new Map<string, Marked>();
  for (const [k, m] of Object.entries(of)) {
    // Another hunk of the same hash as one you checked is one that moved (packages/core/src/marks.ts#marksFor)
    const now = u.lines.get(k);
    const forged = m.lines && now && !sameLines(m.lines, now.lines);
    if ((live.has(k) && !forged) || !m.lines) {
      continue;
    }
    if (m.file === undefined) {
      const at = nodeOf(k);
      if ((words.get(at)?.at ?? "") < m.at) {
        words.set(at, m);
      }
    } else {
      const its = files.get(m.file) ?? new Set();
      its.add(m as Marked & { lines: string[] });
      files.set(m.file, its);
    }
  }
  for (const k of u.all) {
    const again = had.has(k) ? of[k] : undefined;
    const now = u.lines.get(k);
    if (again && now) {
      const its = files.get(now.file);
      its?.delete(
        lastReviewed(
          now.lines,
          [...its].filter((m) => m.at < again.at)
        ) as Marked & { lines: string[] }
      );
    } else if (again && (words.get(nodeOf(k))?.at ?? "~") < again.at) {
      words.delete(nodeOf(k));
    }
  }
  /** The node a mark of words is remembered by. */
  const calledIn = (k: string) => {
    const at = u.words.get(k);
    const was = at && !words.has(nodeOf(k)) && pairAt(at.v, at.id)?.was;
    const before =
      was &&
      u.node.get(`${was.v.doc.path}#${was.id}`)?.find((x) => u.words.has(x));
    return nodeOf(before || k);
  };
  const out = new Map<string, Marked>();
  for (const k of u.all) {
    if (had.has(k)) {
      continue;
    }
    const now = u.lines.get(k);
    const its = now && files.get(now.file);
    const m = now
      ? lastReviewed(now.lines, [...(its ?? [])])
      : words.get(calledIn(k));
    if (m && now) {
      its!.delete(m as Marked & { lines: string[] });
    } else if (m) {
      words.delete(calledIn(k));
    }
    // The same lines still, as of a file only made executable since: nothing moved in them
    if (m && now?.lines.join("\n") !== m.lines!.join("\n")) {
      out.set(k, m);
    }
  }
  return out;
}

/**
 * Whether something you checked has moved since, at the revision `rev`: what you checked reads otherwise now; or, as you last checked its
 * file, a node's words its doc, something of it is gone or the file, read whole then, holds more. What you hadn't read then says nothing,
 * till you've `said` something of the change: that was your review of it, so whatever came after counts, a new file alone too.
 */
export function movedOn(
  u: Units,
  had: ReadonlySet<string>,
  of: Readonly<Record<string, Marked>>,
  moved: ReadonlyMap<string, Marked>,
  rev: string | undefined,
  said?: Verdict
) {
  if (moved.size) {
    return true;
  }
  if (said?.rev && rev && !heldAt(said.rev, rev)) {
    return !u.all.every((k) => had.has(k)) && u.all.some((k) => had.has(k));
  }
  const live = new Set(u.all);
  const by = Map.groupBy(
    Object.entries(of),
    ([k, m]) => m.file ?? k.slice(2, k.indexOf("#"))
  );
  return [...u.files].some(([path, keys]) => {
    const its = by.get(path);
    if (!its || !rev || keys.every((k) => had.has(k))) {
      return false;
    }
    const last = its.reduce((a, b) => (b[1].at > a[1].at ? b : a))[1].rev;
    return (
      !!last &&
      !heldAt(last, rev) &&
      its.some(
        ([k, m]) =>
          m.rev === last &&
          (!live.has(k) || keys.length > (m.whole ?? Infinity))
      )
    );
  });
}

/** How many lines around what moved are shown with it, as git shows them. */
const AROUND = 3;
/** A run of lines, the first at `at` after the change, as hunks: what's added and removed in it, each with a few lines around. */
function cut(lines: readonly string[], at: number): Omit<Hunk, "old">[] {
  const out: Omit<Hunk, "old">[] = [];
  const own = lines.flatMap((l, i) => (l[0] === " " ? [] : [i]));
  for (let k = 0; k < own.length;) {
    let j = k;
    while (j + 1 < own.length && own[j + 1]! - own[j]! <= 2 * AROUND + 1) {
      j += 1;
    }
    const from = Math.max(0, own[k]! - AROUND);
    const its = lines.slice(from, own[j]! + AROUND + 1);
    const newLines = its.filter((l) => l[0] !== "-").length;
    const start = at + lines.slice(0, from).filter((l) => l[0] !== "-").length;
    out.push({
      // One with no line left names the line before it
      new: newLines ? start : start - 1,
      newLines,
      oldLines: its.filter((l) => l[0] !== "+").length,
      context: "",
      lines: its,
    });
    k = j + 1;
  }
  return out;
}

/**
 * A changed file as a diff from what it was when you checked it: a hunk you checked is the file's own now, one that moved since is what
 * moved in it, and one you never checked is whole. With where each of its hunks went (`at`, by its place), those of `keep` whole
 * whatever you did. The file itself where all of it is new to you.
 */
export function fileSince(
  f: FileChange,
  news: News,
  markOf: (i: number) => string | undefined,
  keep: readonly number[] = []
): { f: FileChange; at: ReadonlyMap<number, readonly number[]> } {
  const hunks: Hunk[] = [];
  const at = new Map<number, number[]>();
  let same = true;
  let more = 0;
  // The file's last line shown of the hunks before
  let above = 0;
  f.hunks.forEach((h, i) => {
    const first = h.newLines ? h.new : h.new + 1;
    const room = {
      above: first - 1 - above,
      below: (f.hunks[i + 1]?.new ?? Infinity) - first - h.newLines,
    };
    above = first + h.newLines - 1;
    const mark = markOf(i) ?? "";
    if (news.old.has(mark) && !keep.includes(i)) {
      same = false;
      return;
    }
    const then = news.was.get(mark)?.lines;
    const since = then && movedSince(then, h.lines, room);
    const moved = since ? cut(since.lines, first - since.above) : [];
    if (since) {
      const all = since.lines.filter((l) => l[0] !== "-").length;
      above = Math.max(above, first - since.above + all - 1);
    }
    same &&= !moved.length;
    at.set(i, []);
    for (const x of moved.length ? moved : [h]) {
      at.get(i)!.push(hunks.length);
      // Its lines before are the file's as you left it: as many fewer as came over it since
      const over = (x.newLines ? x.new - 1 : x.new) - more;
      hunks.push({ ...x, old: x.oldLines ? over + 1 : over });
      more += x.newLines - x.oldLines;
    }
  });
  return same
    ? { f, at: new Map(f.hunks.map((_, i) => [i, [i]])) }
    : {
        // A file added, once you've checked it, is one that's there
        f: {
          ...f,
          status: f.status === "added" ? "modified" : f.status,
          hunks,
        },
        at,
      };
}

/** A change as you came to it: what you had checked, and whether its pages show what's new to you alone. */
interface Came {
  of: string;
  marks: ReadonlySet<string>;
  /** As you said; else on, once something you checked has moved. */
  on?: boolean;
  /** Something had moved, so the switch is there till you leave the change, though you check it meanwhile. */
  there?: true;
  /** You've pressed or scrolled in it already: written in place, as a page drawn again in the middle of a key loses the key. */
  read?: boolean;
}
let came: Came | undefined;
/** Told as `came` is turned: a page that only writes down how it was come to has drawn it so already, and isn't drawn again. */
const turns = signal(0);
const turn = (to: Came) => {
  came = to;
  turns.value = turns.peek() + 1;
};
/** What the page shows holds now, while the switch is on. */
let shown: News | undefined;
/** All of the change back, where a change asked for by its mark isn't there whole: a line the find or a note's place goes to. */
export function wholeFor(mark: string) {
  if (came && (shown?.old.has(mark) || shown?.was.has(mark))) {
    turn({ ...came, on: false });
  }
}
/** For every mark taken off to start again (`did`): nothing is old or new to you any more. Taken back, it's all as you came to it. */
export function afresh() {
  const was = came;
  return (did: boolean) => {
    // Taken back on another change's pages, those stay as they are
    if (was && came?.of === was.of) {
      turn(did ? { of: was.of, marks: new Set(), on: false } : was);
    }
  };
}

const YOURS = ["keydown", "wheel", "pointerdown"] as const;

/** The header's switch: whether it's on, and what turns it. */
export interface SinceSwitch {
  on: boolean;
  flip: () => void;
}

/**
 * Since your last check, one switch for Review, the Wizard and Diff (ADR-158): there once something you checked in the change has moved
 * since, on as you come to it. `news` is what the pages hold while it's on. What moves while you read turns nothing: the switch comes,
 * off, as the page holds what it held.
 */
export function useSince(
  id: string,
  u: Units,
  /** The whole change, whatever commits of it are picked: the revision your marks remember is its. */
  whole: Review | undefined
): { since?: SinceSwitch; news?: News } {
  const of = `${name.value} ${id} ${route.value.commits ?? ""}`;
  const ready = marksFrom.value === name.value && active.value === id;
  void turns.value;
  useGone(id, u, whole, ready);
  const kept = came;
  const at = useMemo<Came | undefined>(
    () =>
      kept?.of === of ? kept : ready ? { of, marks: marks.peek() } : undefined,
    [kept, of, ready]
  );
  const facts = useMemo(() => {
    if (!at) {
      return undefined;
    }
    const all = marked.peek();
    const was = movedIn(u, at.marks, all);
    return {
      was,
      there: movedOn(
        u,
        at.marks,
        all,
        was,
        whole && revOf(whole),
        reviewed.peek()[id]?.verdict
      ),
    };
  }, [at?.marks, u, whole]);
  const there = !!at && (!!at.there || !!facts?.there);
  const on = there && (at.on ?? !at.read);
  useLayoutEffect(() => {
    if (at && (at !== came || (there && !at.there))) {
      came = there ? { ...at, there: true, on } : at;
    }
  });
  // Read already as it was, it stays so
  useEffect(() => {
    if (!at || there || at.read) {
      return;
    }
    const end = new AbortController();
    const mine = () => {
      end.abort();
      at.read = true;
    };
    for (const e of YOURS) {
      document.addEventListener(e, mine, { signal: end.signal, passive: true });
    }
    return () => end.abort();
  }, [at, there]);
  // One you unmark is to read again, so it's no longer out of the pages
  const still = useMemo(
    () =>
      computed(() => {
        let n = 0;
        for (const k of at?.marks ?? []) {
          n += Number(marks.value.has(k));
        }
        return n;
      }),
    [at?.marks]
  ).value;
  const news = useMemo<News | undefined>(
    () =>
      on && facts
        ? {
            old: new Set([...at.marks].filter((k) => marks.peek().has(k))),
            was: facts.was,
          }
        : undefined,
    [on, facts, still]
  );
  useLayoutEffect(() => {
    shown = news;
    return () => void (shown = undefined);
  }, [news]);
  return {
    news,
    ...(there && {
      since: {
        on,
        flip: () => {
          turn({
            ...at,
            there: true,
            on: !on,
            // On again, it's since your last check: what you've checked meanwhile is out too
            ...(!on && { marks: marks.peek() }),
          });
        },
      },
    }),
  };
}

/** The path a card is of: what tells it from the others in a list, whatever of its file it holds. */
const pathOf = (card: Element) =>
  card.querySelector(":scope > .ch .fp")?.getAttribute("title");
/**
 * Keeps a list of cards where you read it as the switch turns: of the cards in sight, the one picked first, the first that's still there
 * stays where it was on screen. Gives whether it has just turned, and, from its first turn on, the paths of the cards then in sight.
 */
export function useStill(
  news: News | undefined,
  pane: RefObject<HTMLElement | null>
) {
  const was = useRef(news);
  const turned = Boolean(was.current) !== Boolean(news);
  const seen = useRef<{ path: string; y: number }[]>(undefined);
  const inSight = useRef<readonly string[]>(undefined);
  const cards = () => [
    ...(pane.current?.querySelectorAll<HTMLElement>(".chg[data-hunk]") ?? []),
  ];
  // Asked as it draws, while the page is still as it was
  if (turned && pane.current) {
    const view = pane.current.getBoundingClientRect();
    seen.current ??= cards()
      .flatMap((el) => {
        const r = el.getBoundingClientRect();
        const path = pathOf(el);
        return path && r.bottom > view.top && r.top < view.bottom
          ? [{ path, y: r.top, sel: el.matches(".sel") }]
          : [];
      })
      .sort((a, b) => Number(b.sel) - Number(a.sel));
    inSight.current = seen.current.map((x) => x.path);
  }
  useLayoutEffect(() => {
    was.current = news;
    const before = seen.current;
    seen.current = undefined;
    const box = pane.current;
    if (!before || !box) {
      return;
    }
    const now = new Map(cards().map((el) => [pathOf(el), el]));
    const to = before.find((x) => now.has(x.path));
    if (to) {
      const el = now.get(to.path)!.getBoundingClientRect();
      const view = box.getBoundingClientRect();
      // One far shorter now than where it was read to has its end in sight
      const y = Math.max(to.y, view.top + 160 - el.height);
      letGo(box);
      box.scrollTop += (el.top - y) / zoomOf();
      placed(box);
    }
  });
  return { turned, inSight: inSight.current };
}

/** Where a list of cards or of nodes starts to be drawn as the switch turns: at the first of what was in sight that it holds. */
export const startAt = (
  inSight: readonly string[] | undefined,
  paths: readonly (readonly string[])[]
) =>
  Math.max(
    0,
    inSight
      ?.map((x) => paths.findIndex((p) => p.includes(x)))
      .find((i) => i !== -1) ?? 0
  );
/** How much of a long list is drawn as the switch turns, and how much more a frame after that. */
export const TURN = { first: 24, step: 8 };

/** Shift and Q: the switch turned, or why there's none. */
export const flipSince = (since: SinceSwitch | undefined) =>
  since
    ? since.flip()
    : toast("Nothing you checked in this change has moved since");
