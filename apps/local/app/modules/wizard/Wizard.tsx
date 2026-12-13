import type { Review } from "@treefy/core";
import { revOf } from "@treefy/core";
import { Fragment } from "preact";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "preact/hooks";

import { CallPop } from "../../shared/AgentCall";
import {
  CallMark,
  covered,
  Empty,
  EntryIcon,
  flash,
  Loading,
  reveal,
  roomy,
  Ring,
  tip,
  useSlide,
} from "../../shared/bits";
import { docView, hk } from "../../shared/derive";
import type { DocView } from "../../shared/derive";
import {
  byReading,
  codeCalls,
  leftOut,
  nodeCalls,
  worst,
} from "../../shared/first";
import { FlowTree } from "../../shared/FlowTree";
import type { Decor } from "../../shared/FlowTree";
import { useWidth } from "../../shared/Hunk";
import {
  Alert,
  Arrow,
  ArrowLeft,
  Check,
  Message,
  Wand,
} from "../../shared/icons";
import {
  controlOf,
  keyName,
  spaceDoes,
  stepTo,
  twice,
  which,
} from "../../shared/keys";
import { stateOf, units } from "../../shared/marks";
import type { Units } from "../../shared/marks";
import { render as md } from "../../shared/md";
import { ancestors } from "../../shared/tree";
import { store as kept } from "../../shared/util";
import { weigh } from "../../shared/weigh";
import type { Weight } from "../../shared/weigh";
import {
  askAgent,
  errors,
  fill,
  go,
  here,
  loadPrereview,
  loadReview,
  loadTour,
  marks,
  name,
  patch,
  prereviews,
  project,
  revNow,
  reviews,
  route,
  sessionOpen,
  settings,
  toast,
  tours,
  writeNote,
} from "../../store";
import type { Anchor, Call, Doubted, Entry, Tour } from "../../types";
import { findOpen, walked } from "../find/FindBar";
import {
  askPrereview,
  ChangeCard,
  changesFor,
  check,
  cardsOf,
  docRows,
  doubtsOf,
  flipSince,
  hunkIn,
  NamedCode,
  NodeCard,
  openMore,
  pressed,
  said,
  short,
  titlesOf,
  typing,
  what,
} from "../review/Review";
import type { Item } from "../review/Review";
import { LinkAsk } from "../settings/LinkedRepos";
import { firstEntry } from "../shell/Shell";

/** One stop of a walk through a change: the words for it, the node it is about, the changes to read, and the marks that review it. */
interface Step {
  title: string;
  text: string;
  at: Anchor;
  v?: DocView;
  node?: string;
  items: Item[];
  keys: string[];
  /** Code the step names that the change leaves alone. */
  place?: { path: string; line?: number; symbol?: string };
  /** The chapter it reads under, when it's not its flow's: in a walk by weight, the core, docs alone, wiring or tests. */
  group?: string;
  /** The pre-review's call on it: on its node, else the worst on its changes. */
  call?: Call;
}

/** A step's read-first marks: the pre-review's call on its node or its changes, a doubt in them, a must-read change among them. */
function firstOf(
  items: Item[],
  keys: string[],
  u: Units,
  pre: Tour | null | undefined,
  doubted: Doubted[],
  node?: { doc: string; label: string }
) {
  const own = node ? nodeCalls(pre, node.doc, node.label) : [];
  return {
    call: worst(
      (own.length
        ? own
        : items.flatMap((x) =>
            codeCalls(pre, x.f.path, x.i >= 0 ? [x.f.hunks[x.i]!] : undefined)
          )
      ).map((c) => c.call)
    ),
    doubt: items.some((x) =>
      doubted.some((d) => d.file === x.f.path && d.hunk === x.i)
    ),
    must: keys.some((k) => u.must.has(k)),
  };
}

/** A tour's steps against the review: each one's node and changes, found by the node's label and the file's lines. */
function fromTour(
  t: Tour,
  r: Review,
  views: DocView[],
  u: Units,
  pre: Tour | null | undefined
): Step[] {
  return t.steps.map((s) => {
    const v = s.at.doc ? views.find((x) => x.doc.path === s.at.doc) : undefined;
    const node =
      v && s.at.node !== undefined
        ? [...v.m.names].find(([, n]) => n === s.at.node)?.[0]
        : undefined;
    let items: Item[] = [];
    if (v && node !== undefined) {
      items = changesFor("node", r, v, node, undefined, true);
    } else if (s.at.file) {
      const [a, b] = s.at.lines ?? [0, Number.POSITIVE_INFINITY];
      items = changesFor("file", r, undefined, undefined, s.at.file).filter(
        (x) => {
          const h = x.i >= 0 ? x.f.hunks[x.i] : undefined;
          return !h || (h.new <= b && h.new + Math.max(h.newLines, 1) - 1 >= a);
        }
      );
    }
    const keys =
      v && node !== undefined
        ? (u.node.get(`${v.doc.path}#${node}`) ?? [])
        : items.flatMap((x) => u.change.get(x.key) ?? []);
    const place =
      s.at.file && !items.length
        ? { path: s.at.file, line: s.at.lines?.[0], symbol: s.at.symbol }
        : undefined;
    return {
      title: s.title,
      text: s.text,
      at: s.at,
      v,
      node,
      items,
      keys,
      place,
      call: firstOf(
        items,
        keys,
        u,
        pre,
        [],
        v && s.at.node !== undefined
          ? { doc: v.doc.path, label: s.at.node }
          : undefined
      ).call,
    };
  });
}

/** The chapter after a written tour: what none of its steps marks. */
/** The pick that stands for a step's own words above its cards; no change's key looks so. */
const HEAD = "@head";
const LEFT_OUT = "Not in your agent's tour";
const GROUPS: Record<Weight, string> = {
  core: "The core, most changed first",
  doc: "Docs alone",
  wiring: "Wiring and whitespace",
  tests: "Tests",
};
/** The chapters that come before the weights, and after them: what the pre-review, a doubt or a must-read node sends first. */
const FIRST = {
  "✗": "Wrong, says the pre-review",
  "?": "Worth a look, says the pre-review",
  must: "Doubts and must-read",
  "✓": "Fine to skim, says the pre-review",
};
const chapterOf = (
  s: { call?: Call; doubt: boolean; must: boolean },
  w: Weight
) =>
  s.call === "✗" || s.call === "?"
    ? FIRST[s.call]
    : s.doubt || s.must
      ? FIRST.must
      : s.call === "✓"
        ? FIRST["✓"]
        : GROUPS[w];
/** The hunks a step's changes hold, each with its file's path. */
const hunksOf = (items: Item[]) =>
  items.flatMap((x) =>
    x.i >= 0 ? [{ path: x.f.path, lines: x.f.hunks[x.i]!.lines }] : []
  );

/**
 * With no tour written (R11): every node with something to review, and the code no node explains by file. The pre-review's ✗ first,
 * then its ?, then the steps with a doubt or a must-read change, then the rest by weight (the core, the step whose code changed most
 * first among it, then nodes changed in their docs alone, wiring and tests), its ✓ last (lib/first.ts#byReading); each step says why
 * it sits where it does. Ties keep the flows' order, as the root tree draws them.
 */
function autoTour(
  r: Review,
  views: DocView[],
  u: Units,
  rank: Map<string, number>,
  pre: Tour | null | undefined,
  doubted: Doubted[]
): Step[] {
  const out: (Step & {
    kind: Weight;
    weight: number;
    doubt: boolean;
    must: boolean;
  })[] = [];
  for (const v of [...views].sort(
    (a, b) => (rank.get(a.doc.path) ?? 1e9) - (rank.get(b.doc.path) ?? 1e9)
  )) {
    for (const id of v.m.order) {
      const keys = u.node.get(`${v.doc.path}#${id}`);
      if (!keys) {
        continue;
      }
      const label = v.m.names.get(id) ?? id;
      const items = changesFor("node", r, v, id, undefined, true);
      const w = weigh(hunksOf(items), !items.length);
      const first = firstOf(items, keys, u, pre, doubted, {
        doc: v.doc.path,
        label,
      });
      out.push({
        title: short(label),
        text: w.why,
        at: { doc: v.doc.path, node: label },
        v,
        node: id,
        items,
        keys,
        group: chapterOf(first, w.kind),
        ...w,
        ...first,
      });
    }
  }
  for (const [path, items] of Map.groupBy(
    changesFor("loose", r, undefined, undefined, undefined),
    (x) => x.f.path
  )) {
    const w = weigh(hunksOf(items), false);
    const keys = items.flatMap((x) => u.change.get(x.key) ?? []);
    const first = firstOf(items, keys, u, pre, doubted);
    out.push({
      title: `${path.split("/").pop()}: code no node explains`,
      text: `${w.why} No tree doc names this code: decide whether a node should, or answer its flag in the review.`,
      at: { file: path },
      items,
      keys,
      group: chapterOf(first, w.kind === "doc" ? "wiring" : w.kind),
      ...w,
      ...first,
    });
  }
  return out.sort(byReading);
}

const ASK =
  "Write a review tour for this change with `treefy tour --write <tour.md>`, as the treefy skill says: one step per node or change worth reading, in flow order, each saying why it is there and what to check.";

export function Wizard() {
  const p = project.value!;
  const r = route.value;
  const id = r.entry ?? firstEntry(p.entries)?.id;
  useEffect(() => {
    if (!r.entry && id) {
      fill({ entry: id });
    }
  }, [r.entry, id]);
  useEffect(() => {
    if (!id) {
      return;
    }
    loadReview(id).catch(() => {});
    void loadTour(id);
    void loadPrereview(id);
  }, [id]);
  if (!id) {
    return (
      <Empty icon={<Wand />} title="Nothing to walk through">
        This repo has no branch, worktree or commit to review yet.
      </Empty>
    );
  }
  const review = reviews.value.get(id);
  const err = errors.value.get(id);
  const tour = tours.value.get(id);
  // The walk waits for the pre-review too, so its calls don't reorder it once open
  const pre = prereviews.value.get(id);
  if (!review && err) {
    return (
      <Empty icon={<Alert />} title="This change can't be read">
        {err}
      </Empty>
    );
  }
  if (!review || tour === undefined || pre === undefined) {
    return <Loading text="Reading the tour…" />;
  }
  return (
    <Walk
      key={id}
      id={id}
      review={review}
      tour={tour}
      entry={p.entries.find((e) => e.id === id)}
    />
  );
}

/** The tour, a step at a time: the steps down the side, the step's words, its node in its flow, and the changes to review. */
function Walk({
  id,
  review,
  tour,
  entry,
}: {
  id: string;
  review: Review;
  tour: Tour | null;
  entry?: Entry;
}) {
  const p = project.value!;
  const m = marks.value;
  const views = useMemo(
    () => review.docs.map((d) => docView(review, d)),
    [review]
  );
  const u = useMemo(() => units(review, views), [review, views]);
  const titles = useMemo(() => titlesOf(p.catalog, review), [p, review]);
  const rank = useMemo(
    () => new Map(docRows(p.catalog, review).map((x, i) => [x.path, i])),
    [p, review]
  );
  const pre = prereviews.value.get(id);
  const doubted = doubtsOf(review);
  const walk = () => autoTour(review, views, u, rank, pre, doubted);
  // A tour the agent wrote, then what it left out: the Wizard done is the whole change reviewed
  const withRest = (own: Step[]) => [
    ...own,
    ...leftOut(own, walk(), (x) => u.change.get(x.key)).map((s) => ({
      ...s,
      group: LEFT_OUT,
    })),
  ];
  const steps = useMemo(
    () => (tour ? withRest(fromTour(tour, review, views, u, pre)) : walk()),
    [tour, review, views, u, rank, pre, doubted]
  );
  // The page's find reads the steps as they are (ui/Find.tsx)
  useEffect(() => {
    walked.value = { review, steps };
    return () => void (walked.value = undefined);
  }, [review, steps]);
  const seenKey = `treefy:seen:${name.value}:${id}`;
  const [seen, setSeen] = useState<ReadonlySet<number>>(
    () => new Set(kept.get<number[]>(seenKey, []))
  );
  const i = Math.max(0, Math.min(steps.length - 1, route.value.step ?? 0));
  const step = steps[i];
  const calls =
    step?.v && step.node !== undefined
      ? nodeCalls(
          pre,
          step.v.doc.path,
          step.v.m.names.get(step.node) ?? step.node
        )
      : [];
  const doneAt = (k: number) => {
    const s = steps[k]!;
    return s.keys.length ? s.keys.every((x) => m.has(x)) : seen.has(k);
  };
  const done = steps.filter((_, k) => doneAt(k)).length;
  const to = (k: number) =>
    patch({ step: Math.max(0, Math.min(steps.length - 1, k)) });
  // A step with nothing to mark is done once read, and not done again when you say so
  const seeing = (k: number, on: boolean) =>
    setSeen((s) => {
      const n = new Set(s);
      if (on) {
        n.add(k);
      } else {
        n.delete(k);
      }
      kept.set(seenKey, [...n]);
      return n;
    });
  const see = (k: number) => seeing(k, true);
  /** A step's check, pressed or keyed: done or not, its changes marked or unmarked; one with none, read or not. */
  const flipStep = (k: number, on = !doneAt(k)) => {
    const s = steps[k]!;
    if (!s.keys.length) {
      return seeing(k, on);
    }
    const has = (x: string) => marks.value.has(x);
    if (on ? !s.keys.every(has) : s.keys.some(has)) {
      check(s.keys, on, u, titles, s.v ? "tree" : "code");
    }
  };
  // Every step not done again at once: their changes unmarked as one step undo takes back, and the steps read, unread
  const uncheckAll = () => {
    const keys = [...new Set(steps.flatMap((s) => s.keys))].filter((x) =>
      marks.value.has(x)
    );
    if (keys.length) {
      check(keys, false, u, titles, "code", true);
    }
    setSeen(new Set());
    kept.set(seenKey, []);
    toast("Every step of the tour is not done again");
  };
  const next = () => {
    if (step && !step.keys.length) {
      see(i);
    }
    if (i < steps.length - 1) {
      to(i + 1);
    }
  };
  const finish = () => {
    if (!step) {
      return;
    }
    if (step.keys.length && !step.keys.every((x) => marks.value.has(x))) {
      check(step.keys, true, u, titles, step.v ? "tree" : "code");
    }
    next();
  };
  // F, anywhere, adds the step to the review session
  useEffect(() => {
    here.note = step && (() => writeNote(step.at));
    // The arrows scroll the side the keys are on: the steps, else the step's cards
    here.pane = () =>
      roomy(pick === undefined && document.querySelector(".wside")) ??
      document.querySelector(".wmain");
    return () => void ((here.note = undefined), (here.pane = undefined));
  });
  useEffect(() => document.querySelector(".wmain")?.scrollTo({ top: 0 }), [i]);
  // A rewritten change opens old beside new where the step's pane is wide enough
  const main = useRef<HTMLElement>(null);
  useWidth(main);
  // A card picked among the step's changes: the keys are among them, as in Review once D went in; none picked, on the steps. Each
  // step's card left by A, for D to go back to; the card a check just marked, to keep in sight above the next
  // A card picked, or HEAD: the step's own words above its cards, the first stop D lands on
  const [pick, setPick] = useState<string>();
  const left = useRef(new Map<number, string>());
  const into = useRef(false);
  const acted = useRef<string>(undefined);
  const cards = useMemo(
    () => (step ? cardsOf(step.items).map((c) => c.its) : []),
    [step]
  );
  const item = step?.items.find((x) => x.key === pick);
  const unread = (x: Item) => !marks.value.has(u.change.get(x.key) ?? "");
  const cardEl = (key?: string) =>
    key === undefined ? undefined : hunkIn(main.current, key)?.closest(".chg");
  // A new step opens on the steps; gone on from among the changes, at its first change left
  useEffect(() => {
    const go = into.current;
    into.current = false;
    setPick(go ? HEAD : undefined);
  }, [i]);
  // What the keys pick heads the pane; the card a check marked stays above it, shut. A press on a card moves nothing
  useLayoutEffect(() => {
    const marked = cardEl(acted.current);
    acted.current = undefined;
    if (!pressed() && pick) {
      reveal(
        pick === HEAD
          ? main.current?.querySelector(".wcard")
          : (marked ?? cardEl(pick)),
        true,
        !!marked
      );
    }
  }, [pick]);
  // A card's check, as Review's: on to the step's next one left; at the step's last, it says so
  const checkCard = (its: Item[], to?: boolean) => {
    const keys = its.flatMap((x) => u.change.get(x.key) ?? []);
    const has = (x: string) => marks.value.has(x);
    if (!keys.length) {
      return;
    }
    const on = to ?? !keys.every(has);
    if (on ? keys.every(has) : !keys.some(has)) {
      return said(on);
    }
    check(keys, on, u, titles, "code", true);
    if (!on || !settings.value.advance) {
      return;
    }
    const at = cards.indexOf(its);
    const next = [...cards.slice(at + 1), ...cards.slice(0, at)].find((c) =>
      c.some(unread)
    );
    if (next) {
      if (cards.indexOf(next) > at) {
        acted.current = its[0]!.key;
      }
      setPick(next[0]!.key);
    } else {
      toast(
        `Every change of this step is reviewed: ${keyName("nextNode")} goes to the next step`,
        "edge"
      );
    }
  };
  // The keys walk the tour as Review walks a flow: W and S the steps, D into the step's changes where you left them, W and S there a
  // card at a time, never past the step's ends, A back out. Space marks what's picked: a step, and on to the next; a card, and on to
  // the step's next one left; Ctrl and Space unmarks it, Shift and Space folds a card. Enter twice marks the whole step, Backspace twice
  // unmarks it; Shift and Enter goes on to the next step, Shift and Backspace back, in its changes when you were in them. With Double
  // Space on, one Space only waits: a second soon after marks, or unmarks, and alone it says so
  const space = useRef<{ what: string; at: number }>(undefined);
  const lone = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (typing(e) || covered()) {
        return;
      }
      const control = controlOf(e.target, document.documentElement);
      const k = which(e, [
        "up",
        "down",
        "out",
        "in",
        "uncheck",
        "fold",
        "sinceWhole",
        "moreUp",
        "moreDown",
        ...(control ? [] : (["act"] as const)),
        // Never while a field is open beside it: the review session's, the find's
        ...(control || sessionOpen.value || findOpen.value
          ? []
          : (["markNode", "unmarkNode", "nextNode", "prevNode"] as const)),
      ]);
      if (!k) {
        return;
      }
      const last = space.current;
      space.current = undefined;
      clearTimeout(lone.current);
      const card = item && cards.find((c) => c.includes(item));
      const atHead = pick === HEAD;
      const row = () => list.current?.querySelector(".wi.on");
      const ends = (down: boolean) =>
        toast(down ? "The tour's last step" : "The tour's first step", "edge");
      if ((k === "up" || k === "down") && atHead) {
        // At the step's own words: S on to its first card; W can't go higher, and says where to
        if (k === "down" && cards[0]) {
          setPick(cards[0][0]!.key);
        } else {
          flash(main.current?.querySelector(".wcard > h2"), "edge");
          toast(
            `This step's description: ${keyName("out")} goes back to the steps`,
            "edge"
          );
        }
      } else if (k === "up" || k === "down") {
        const down = k === "down";
        const j = card
          ? stepTo(cards.length, cards.indexOf(card), down)
          : stepTo(steps.length, i, down);
        if (j !== undefined) {
          if (card) {
            setPick(cards[j]![0]!.key);
          } else {
            to(j);
          }
        } else if (card && !down) {
          // Above the first card, the step's own words
          setPick(HEAD);
        } else if (card) {
          // At an end: what's picked blinks, and it says where to go from there
          flash(cardEl(pick), "edge");
          toast(
            `This step's ${down ? "last" : "first"} change: ${down ? `${keyName("nextNode")} goes to the next step` : `${keyName("out")} goes back to the steps`}`,
            "edge"
          );
        } else {
          flash(row(), "edge");
          ends(down);
        }
      } else if (k === "in") {
        // Into the step's cards where you left them, else at its own words above them
        if (!(card || atHead)) {
          setPick(
            step?.items.find((x) => x.key === left.current.get(i))?.key ?? HEAD
          );
        }
      } else if (k === "out") {
        if (pick !== undefined) {
          left.current.set(i, pick);
          setPick(undefined);
        }
        reveal(row(), false);
      } else if (k === "nextNode" || k === "prevNode") {
        const down = k === "nextNode";
        const j = stepTo(steps.length, i, down);
        if (j === undefined) {
          flash(card ? cardEl(pick) : row(), "edge");
          ends(down);
        } else {
          // As the Skip button: a step with nothing to mark counts as read
          if (down && step && !step.keys.length) {
            see(i);
          }
          into.current = !!card || atHead;
          to(j);
        }
      } else if (k === "markNode" || k === "unmarkNode") {
        const on = k === "markNode";
        const what = `${k}:${i}`;
        if (e.repeat || !twice(last, what, e.timeStamp)) {
          space.current = { what, at: e.timeStamp };
          lone.current = setTimeout(
            () =>
              toast(
                `${keyName(k)} twice marks the whole step ${on ? "reviewed" : "not reviewed"}`
              ),
            450
          );
        } else if (step?.keys.length) {
          const has = (x: string) => marks.value.has(x);
          if (on ? step.keys.every(has) : !step.keys.some(has)) {
            said(on);
          } else {
            check(step.keys, on, u, titles, step.v ? "tree" : "code");
          }
          flash(row());
        } else {
          seeing(i, on);
          flash(row());
        }
      } else if (k === "sinceWhole") {
        flipSince(cardEl(pick));
      } else if (k === "moreUp" || k === "moreDown") {
        openMore(cardEl(pick), main.current, k === "moreUp");
      } else if (k === "fold") {
        const el = cardEl(pick);
        if (el) {
          el.querySelector<HTMLElement>(":scope > .ch")?.click();
          requestAnimationFrame(() => reveal(el, false, true));
        }
      } else {
        // Space, or Ctrl and Space, on the card picked, else on the step
        const what = card ? card[0]!.key : `${i}`;
        const does =
          k === "uncheck"
            ? "unmark"
            : spaceDoes(
                settings.value.doubleSpace,
                !e.repeat && twice(last, what, e.timeStamp)
              );
        if (does === "wait") {
          space.current = { what, at: e.timeStamp };
          lone.current = setTimeout(
            () =>
              toast(
                `Double Space is on: Space twice marks the ${card ? "change" : "step"} reviewed, or unmarks it`
              ),
            450
          );
        } else if (card) {
          checkCard(card, does === "turn" ? undefined : does === "mark");
        } else if (does === "unmark" || (does === "turn" && doneAt(i))) {
          // Ctrl and Space unmarks a step, as a second Space does one reviewed, one read with nothing to mark too; Space alone only marks
          flipStep(i, false);
        } else {
          finish();
        }
      }
      e.preventDefault();
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  });
  // The step open lit by a pill that slides from the one before, placed again when the steps change; in view in the list as the keys go
  const list = useSlide<HTMLOListElement>(steps[i], ".wi.on");
  useEffect(
    () => void reveal(list.current?.querySelector(".wi.on"), false),
    [i]
  );
  // Marks made here remember this revision
  useEffect(() => void (revNow.value = revOf(review)), [review]);
  const names = useMemo(
    () => new Map(views.map((v) => [v.doc.path, v.m.names])),
    [views]
  );
  // Where a step is, as a chapter: its flow's title, or its file
  const chapter = (s: Step) =>
    s.group ??
    (s.at.doc
      ? (titles.get(s.at.doc) ?? s.at.doc)
      : s.at.file
        ? (s.at.file.split("/").pop() ?? s.at.file)
        : "The whole change");
  const ask = () =>
    void askAgent(ASK).catch((e: unknown) =>
      toast(
        `The ask wasn't saved: ${e instanceof Error ? e.message : String(e)}`
      )
    );
  return (
    <div class="wizard" data-keys={pick === undefined ? "node" : "change"}>
      <aside class="wside">
        <div class="whead">
          <div class={tour ? "wk agt" : "wk"}>
            <Wand size={14} />{" "}
            {tour
              ? "A tour from your agent"
              : "A walk through the changed nodes"}
          </div>
          <h1>{tour?.title ?? entry?.label ?? what(review)}</h1>
          <div class="wfor">
            <EntryIcon entry={entry} size={13} />{" "}
            <span class="mono">{entry?.label ?? what(review)}</span>
          </div>
          {tour?.intro && (
            <div
              class="prose small"
              dangerouslySetInnerHTML={{ __html: md(tour.intro) }}
            />
          )}
          {!tour && (
            <div class="wnone">
              No agent wrote a tour for this change yet, so this one walks every
              node with something to review: the pre-review's ✗ and ? first,
              then doubts and must-read changes, then by weight (the core, the
              most changed first, then docs alone, wiring and tests), its ✓
              last.
              <button type="button" class="btn small" onClick={ask}>
                <Message size={13} /> Ask for a tour
              </button>
            </div>
          )}
          {pre === null && (
            <div class="wnone">
              No pre-review yet: a fresh agent's call on each place, ✗ wrong, ?
              worth a look, ✓ fine to skim, so the risky parts come first.
              <button type="button" class="btn small" onClick={askPrereview}>
                <Message size={13} /> Ask for a pre-review
              </button>
            </div>
          )}
          <div class="wprog">
            <Ring done={done} total={steps.length} />
            <span class="num">
              {done}/{steps.length} steps done
            </span>
            {done > 0 && (
              <button
                type="button"
                class="btn small wreset"
                onClick={uncheckAll}
                title="Mark every step not done: their changes unmarked, a step Ctrl+Z takes back"
              >
                Uncheck all
              </button>
            )}
          </div>
        </div>
        <ol class="wlist" ref={list}>
          {steps.map((s, k) => {
            const head = chapter(s);
            return (
              <Fragment key={k}>
                {head !== (k ? chapter(steps[k - 1]!) : "") && (
                  <li class="wgrp">{head}</li>
                )}
                <li class="wli">
                  {/* Its circle is its check: pressed, the step done or not again, wherever you are */}
                  <button
                    type="button"
                    class="wck"
                    aria-label={`${doneAt(k) ? "Mark not done" : "Mark done"}: ${s.title}`}
                    title={
                      doneAt(k)
                        ? "Done: press to mark it not done"
                        : "Mark it done"
                    }
                    onClick={() => flipStep(k)}
                  />
                  <button
                    type="button"
                    class={`wi ${k === i ? "on" : ""} ${doneAt(k) ? "done" : ""}`}
                    onClick={() => to(k)}
                    aria-current={k === i ? "step" : undefined}
                  >
                    <span class="wn">
                      {doneAt(k) ? <Check size={11} /> : k + 1}
                    </span>
                    <span class="wt">{s.title}</span>
                    {s.call && <CallMark call={s.call} />}
                  </button>
                </li>
              </Fragment>
            );
          })}
        </ol>
      </aside>
      <main class="wmain" ref={main}>
        {step ? (
          <div class="wcard" key={i} data-at={JSON.stringify(step.at)}>
            <div class="wmeta">
              Step {i + 1} of {steps.length} · {chapter(step)}
              {doneAt(i) && (
                <span class="wdone">
                  <Check size={12} /> done
                </span>
              )}
              {/* The steps at the top too, beside where you are */}
              <span class="wtop">
                <button
                  type="button"
                  class="iconbtn sm"
                  disabled={i === 0}
                  onClick={() => to(i - 1)}
                  {...tip("Previous step", "prevNode")}
                  aria-label="Previous step"
                >
                  <ArrowLeft size={14} />
                </button>
                <button
                  type="button"
                  class="iconbtn sm"
                  disabled={i === steps.length - 1}
                  onClick={() => to(i + 1)}
                  {...tip("Next step", "nextNode")}
                  aria-label="Next step"
                >
                  <Arrow size={14} />
                </button>
              </span>
            </div>
            <h2>
              {step.title}
              {/* The pre-review's calls on its node, behind your agent's mark; those on its code, on its cards' */}
              {calls.length > 0 && <CallPop calls={calls} cls="wcall" />}
            </h2>
            {step.text && (
              <div
                class="prose"
                dangerouslySetInnerHTML={{ __html: md(step.text) }}
              />
            )}
            {step.at.doc && step.node === undefined && step.at.node && (
              <div class="callout">
                <span>
                  This step names {step.at.node} in {step.at.doc}, which this
                  change doesn't have. <LinkAsk path={step.at.doc} />
                </span>
              </div>
            )}
            {step.v && step.node !== undefined && (
              <Context
                v={step.v}
                id={step.node}
                u={u}
                onOpen={(n) =>
                  go({
                    view: "review",
                    mode: "split",
                    entry: id,
                    doc: step.v!.doc.path,
                    node: n,
                  })
                }
              />
            )}
            {step.v && step.node !== undefined && (
              <NodeCard
                v={step.v}
                id={step.node}
                has={step.items.length > 0}
                sel={pick === HEAD}
                bare
              />
            )}
            {step.items.length > 0 && (
              <div class="chglist">
                {cardsOf(step.items).map(({ its, lead }) => (
                  <ChangeCard
                    key={its[0]!.key}
                    its={its}
                    review={review}
                    u={u}
                    names={names}
                    titles={titles}
                    cur={step.v}
                    sel={its.some((x) => x.key === pick)}
                    lead={lead}
                    skip={
                      step.v && step.node !== undefined
                        ? {
                            doc: step.v.doc.path,
                            node: step.v.m.names.get(step.node) ?? step.node,
                          }
                        : undefined
                    }
                    onPick={() => setPick(its[0]!.key)}
                    onCheck={() => {
                      const keys = its.flatMap(
                        (x) => u.change.get(x.key) ?? []
                      );
                      check(
                        keys,
                        !keys.every((k) => marks.value.has(k)),
                        u,
                        titles,
                        "code",
                        true
                      );
                    }}
                    onNode={(doc, n) =>
                      go({
                        view: "review",
                        mode: "split",
                        entry: id,
                        doc,
                        node: n,
                      })
                    }
                  />
                ))}
              </div>
            )}
            {step.place && <NamedCode place={step.place} />}
          </div>
        ) : (
          <Empty icon={<Check size={20} />} title="Nothing to walk through">
            This change has no node and no code to review.
          </Empty>
        )}
        {step && (
          <div class="wnav">
            <button
              type="button"
              class="btn"
              disabled={i === 0}
              onClick={() => to(i - 1)}
              {...tip("The step before", "prevNode")}
            >
              <ArrowLeft size={15} /> Back
            </button>
            <button
              type="button"
              class="btn ghost"
              onClick={() => writeNote(step.at)}
              {...tip("Add this step to the review session", "note")}
            >
              <Message size={15} /> Note
            </button>
            <span class="spacer" />
            {i < steps.length - 1 && (
              <button
                type="button"
                class="btn ghost"
                onClick={next}
                {...tip("Skip to the next step", "nextNode")}
              >
                Skip
              </button>
            )}
            <button
              type="button"
              class="btn primary"
              onClick={finish}
              {...tip(
                "Mark it reviewed and go on",
                ...(pick === undefined ? (["act"] as const) : [])
              )}
            >
              <Check size={14} />{" "}
              {step.keys.length
                ? doneAt(i)
                  ? "Reviewed"
                  : "Mark reviewed"
                : "Read"}
              {i < steps.length - 1 ? (
                <>
                  , next <Arrow size={14} />
                </>
              ) : null}
            </button>
          </div>
        )}
      </main>
    </div>
  );
}

/** The node in its flow: the nodes above it and its children, as the flow draws them. */
function Context({
  v,
  id,
  u,
  onOpen,
}: {
  v: DocView;
  id: string;
  u: Units;
  onOpen: (id: string) => void;
}) {
  const m = marks.value;
  const keep = useMemo(() => {
    const ids = new Set([...ancestors(id), id]);
    for (const x of v.m.order) {
      if (x.startsWith(`${id}.`) && !x.slice(id.length + 1).includes(".")) {
        ids.add(x);
      }
    }
    return ids;
  }, [v, id]);
  const codes = useMemo(() => {
    const out = new Map<string, Set<string>>();
    for (const l of v.links) {
      out.set(l.node, (out.get(l.node) ?? new Set()).add(hk(l.file, l.hunk)));
    }
    return out;
  }, [v]);
  const pre = prereviews.value.get(route.value.entry ?? "");
  const decor = (x: string): Decor => ({
    must: v.must.has(x),
    calls: nodeCalls(pre, v.doc.path, v.m.names.get(x) ?? x),
    state: stateOf(u.node.get(`${v.doc.path}#${x}`), m),
    changed: v.changed.includes(x),
    codes: codes.get(x)?.size,
  });
  return (
    <div class="wctx">
      <div class="wch">
        <span>{v.doc.title}</span>
        <span class="mono faint">{v.doc.path}</span>
      </div>
      <FlowTree
        tree={v.m.tree}
        doc={v.doc.path}
        keep={(x) => keep.has(x)}
        sel={id}
        decor={decor}
        onPress={onOpen}
        dense
      />
    </div>
  );
}
