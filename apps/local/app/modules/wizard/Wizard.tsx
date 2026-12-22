import type { Review } from "@treefy/core";
import { revOf } from "@treefy/core";
import { Fragment } from "preact";
import type { ComponentChildren } from "preact";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "preact/hooks";

import { CallPop } from "../../shared/AgentCall";
import { Empty, EntryIcon, Loading, Ring, useSlide } from "../../shared/bits";
import { CallMark } from "../../shared/calls";
import { docView, hk, needlessOf } from "../../shared/derive";
import type { DocView } from "../../shared/derive";
import { nodeCalls } from "../../shared/first";
import { FlowTree } from "../../shared/FlowTree";
import type { Decor } from "../../shared/FlowTree";
import { useWidth } from "../../shared/Hunk";
import {
  Alert,
  Arrow,
  ArrowLeft,
  Check,
  Inbox,
  Message,
  Wand,
} from "../../shared/icons";
import {
  controlOf,
  keyName,
  spaceDoes,
  stepTo,
  twice,
  inField,
  which,
} from "../../shared/keys";
import { stateOf, units } from "../../shared/marks";
import type { Units } from "../../shared/marks";
import { render as md } from "../../shared/md";
import { covered } from "../../shared/Modal";
import { needsOf } from "../../shared/needs";
import { entryIn, excusedIn } from "../../shared/prs";
import { flash, reveal, revealCard, roomy } from "../../shared/scroll";
import { tip } from "../../shared/Tip";
import { ancestors } from "../../shared/tree";
import { store as kept } from "../../shared/util";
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
  reviews,
  revNow,
  route,
  sessionOpen,
  settings,
  toast,
  tours,
  writeNote,
} from "../../store";
import type { Route } from "../../store";
import type { Entry, Tour } from "../../types";
import { findOpen, walked } from "../find/FindBar";
import {
  CardStop,
  judgeHere,
  PlusHead,
  standsAt,
  VerdictStop,
} from "../plus/parts";
import { plusSteps, stepAt } from "../plus/steps";
import type { Place } from "../plus/steps";
import { callKey, TaskTree } from "../plus/TaskTree";
import { cardsOf } from "../review/cards";
import type { Item } from "../review/cards";
import { ChangeCard, pressed } from "../review/ChangeCard";
import { NamedCode, NodeCard } from "../review/NodeCard";
import { askPrereview } from "../review/ReadFirst";
import {
  check,
  docRows,
  doubtsOf,
  flipSince,
  hunkIn,
  openMore,
  said,
  titlesOf,
  what,
} from "../review/Review";
import { useViewed } from "../review/Verdict";
import { LinkAsk } from "../settings/LinkedRepos";
import { firstEntry } from "../shell/Shell";
import { Folds, FOLD, foldKey } from "./Folds";
import { autoTour, fromTour, HEAD, stepId } from "./steps";
import type { Step } from "./steps";
import { walkOf } from "./walk";
import type { Fold } from "./walk";

/** What the keys stop at in a step: a card of its changes, or a group of the closing step. */
interface Stop {
  key: string;
  its: Item[];
  fold?: Fold;
}

const ASK =
  "Write a review tour for this change with `treefy tour --write <tour.md>`, as the treefy skill says: one step per node or change worth reading, in flow order, each saying why it is there and what to check.";

/** The Wizard; `plus`, Review+: the same walk under the task (modules/plus/). */
export function Wizard({ plus = false }: { plus?: boolean }) {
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
      entry={entryIn(p, id)}
      plus={plus}
    />
  );
}

/** The tour, a step at a time: the steps down the side, the step's words, its node in its flow, and the changes to review. */
function Walk({
  id,
  review,
  tour,
  entry,
  plus,
}: {
  id: string;
  review: Review;
  tour: Tour | null;
  entry?: Entry;
  plus: boolean;
}) {
  const p = project.value!;
  const m = marks.value;
  const views = useMemo(
    () => review.docs.map((d) => docView(review, d)),
    [review]
  );
  const u = useMemo(() => units(review, views), [review, views]);
  // Before any step is picked, the place a link names: a node of the trees, or a file (modules/plus/TaskTree.tsx)
  const asked = useRef(
    plus && route.value.step === undefined ? route.value : undefined
  );
  // A PR's files checked whole here marked Viewed on GitHub
  useViewed(entry?.id, u.files);
  const titles = useMemo(() => titlesOf(p.catalog, review), [p, review]);
  const rank = useMemo(
    () => new Map(docRows(p.catalog, review).map((x, i) => [x.path, i])),
    [p, review]
  );
  const pre = prereviews.value.get(id);
  const doubted = doubtsOf(review);
  const needs = useMemo(
    () => needsOf(review, views, pre, doubted),
    [review, views, pre, doubted]
  );
  const excused = excusedIn(id, review);
  // The Wizard done is the whole change reviewed: what no step shows is folded in its last one
  const task = plus && !!entry && entry.target.kind !== "commit";
  const steps = useMemo(() => {
    const walk = walkOf({
      own: tour ? fromTour(tour, review, views, u, pre, doubted) : undefined,
      auto: autoTour(review, views, u, rank, pre, doubted),
      needless: needlessOf(review),
      excused,
      keyOf: (x) => u.change.get(x.key),
    });
    const looks = pre?.steps.filter((s) => s.call === "✗" || s.call === "?");
    return plus
      ? plusSteps(
          walk,
          task,
          pre && looks
            ? fromTour({ ...pre, steps: looks }, review, views, u, pre, []).map(
                (s, k) => ({ ...s, call: looks[k]!.call })
              )
            : []
        )
      : walk;
  }, [tour, review, views, u, rank, pre, doubted, excused, task]);
  // The page's find reads the steps as they are (modules/find/FindBar.tsx)
  useEffect(() => {
    walked.value = {
      review,
      steps,
      open: (key) => {
        const f = steps
          .flatMap((x) => x.folds ?? [])
          .find((x) => x.items.some((y) => y.key === key));
        if (f) {
          setOpen((o) => new Set(o).add(f.title));
        }
      },
    };
    return () => void (walked.value = undefined);
  }, [review, steps]);
  const seenKey = `treefy:seen${plus ? "+" : ""}:${name.value}:${id}`;
  const [seen, setSeen] = useState<ReadonlySet<string>>(
    () => new Set(kept.get<string[]>(seenKey, []))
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
    if (s.stop === "verdict") {
      return !!standsAt(id, review);
    }
    return s.keys.length ? s.keys.every((x) => m.has(x)) : seen.has(stepId(s));
  };
  const done = steps.filter((_, k) => doneAt(k)).length;
  const to = (k: number) =>
    patch({ step: Math.max(0, Math.min(steps.length - 1, k)) });
  // A step with nothing to mark is done once read, and not done again when you say so
  const seeing = (k: number, on: boolean) =>
    setSeen((s) => {
      const n = new Set(s);
      if (on) {
        n.add(stepId(steps[k]!));
      } else {
        n.delete(stepId(steps[k]!));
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
    // Shift and W or S scroll the side the keys are on: the steps, else the step's cards
    here.pane = () =>
      roomy(pick === undefined && document.querySelector(".wside")) ??
      document.querySelector(".wmain");
    // The arrows, the step's cards whichever side the keys are on
    here.right = () => document.querySelector(".wmain");
    return () =>
      void (
        (here.note = undefined),
        (here.pane = undefined),
        (here.right = undefined)
      );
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
  // The closing step's groups open, by title: each a line until then
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const unfold = (title: string, on = !open.has(title)) =>
    setOpen((o) => {
      const n = new Set(o);
      if (on) {
        n.add(title);
      } else {
        n.delete(title);
      }
      return n;
    });
  // What the keys stop at in the step, in the order it draws them: its cards, each node's own in a flow's step; the groups of the
  // closing one, an open group's cards after it
  const stops = useMemo<Stop[]>(() => {
    const of = (items: Item[]) =>
      cardsOf(items).map(({ its }) => ({ key: its[0]!.key, its }));
    return step?.folds
      ? step.folds.flatMap((fold) => [
          { key: foldKey(fold), its: [], fold },
          ...(open.has(fold.title) ? of(fold.items) : []),
        ])
      : step?.parts
        ? step.parts.flatMap((x) => of(x.items))
        : of(step?.items ?? []);
  }, [step, open]);
  const card = stops.find(
    (c) => c.key === pick || c.its.some((x) => x.key === pick)
  );
  const keysOf = (c: Stop) =>
    c.fold?.keys ?? c.its.flatMap((x) => u.change.get(x.key) ?? []);
  const cardEl = (key?: string) =>
    key === undefined
      ? undefined
      : key.startsWith(FOLD)
        ? main.current?.querySelector<HTMLElement>(
            `[data-fold="${CSS.escape(key)}"]`
          )
        : hunkIn(main.current, key)?.closest(".chg");
  // A new step opens on the steps; gone on from among the changes, at its first change left; gone to from the trees, at the change there
  const land = useRef<{ step: number; pick?: string }>(undefined);
  useEffect(() => {
    const go = into.current;
    into.current = false;
    const there = land.current?.step === i ? land.current : undefined;
    if (there) {
      land.current = undefined;
    }
    setPick(there?.pick ?? (go ? HEAD : undefined));
  }, [i]);
  /** Goes to a place of the trees: the step that reads it, at its change there. */
  const goTo = (
    at: Place,
    keys: readonly string[],
    go: (r: Partial<Route>) => unknown = patch
  ) => {
    const found = stepAt(steps, (x) => u.change.get(x.key), at, keys);
    if (!found) {
      return toast("No step of the walk reads it", "edge");
    }
    if (found.fold) {
      unfold(found.fold, true);
    }
    setGone(at.file ?? `${at.doc}#${at.node}`);
    if (found.step === i) {
      setPick(found.pick);
    } else {
      land.current = found;
      go({ step: found.step });
    }
  };
  useLayoutEffect(() => {
    const { doc, node, file } = asked.current ?? {};
    if (node !== undefined || file) {
      goTo(
        { doc, node, file },
        (file ? u.files.get(file) : u.node.get(`${doc}#${node}`)) ?? [],
        // The step in the link's place, no step of its own to go back to
        (r) => fill({ ...r, doc: undefined, node: undefined, file: undefined })
      );
    }
  }, []);
  // What the trees light: every place the step's changes are read under, or the picked card's alone; and the one picked, the place
  // pressed while it's among them, else the step's own node
  const [gone, setGone] = useState<string>();
  const read = useMemo(() => {
    const folded = step?.folds?.flatMap((f) => f.items) ?? [];
    const its =
      card && !card.fold ? card.its : [...(step?.items ?? []), ...folded];
    const keys = new Set([
      ...(card ? [] : (step?.keys ?? [])),
      ...its.flatMap((x) => u.change.get(x.key) ?? []),
    ]);
    const lit = new Set([
      ...(step?.folds && !card
        ? []
        : [...u.node].flatMap(([at, ks]) =>
            ks.some((k) => keys.has(k)) ? [at] : []
          )),
      ...its.map((x) => x.f.path),
      // A call where nothing changed has a line of its own
      ...(step && !step.stop && !step.keys.length ? [callKey(step)] : []),
    ]);
    const node =
      card && step?.parts
        ? step.parts.find((x) => x.items.some((y) => its.includes(y)))?.node
        : step?.node;
    const own = node === undefined ? undefined : `${step!.v!.doc.path}#${node}`;
    return { lit, sel: gone && lit.has(gone) ? gone : own };
  }, [step, card, u, gone]);
  // What the keys pick heads the pane; the card a check marked stays above it, shut. A press on a card moves nothing
  useLayoutEffect(() => {
    const marked = cardEl(acted.current);
    acted.current = undefined;
    if (!pressed() && pick) {
      if (pick === HEAD) {
        reveal(main.current?.querySelector(".wcard"), true, !!marked);
      } else {
        revealCard(cardEl(pick), marked, pick);
      }
    }
  }, [pick]);
  // A card's check, as Review's: on to the step's next one left; at the step's last, it says so
  const checkCard = (c: Stop, to?: boolean) => {
    const keys = keysOf(c);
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
    const at = stops.indexOf(c);
    const next = [...stops.slice(at + 1), ...stops.slice(0, at)].find(
      (x) => !keysOf(x).every(has)
    );
    if (next) {
      if (stops.indexOf(next) > at) {
        acted.current = c.key;
      }
      setPick(next.key);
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
      if (inField(e) || covered()) {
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
        ...(task ? (["approve", "changes"] as const) : []),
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
      if (k === "approve" || k === "changes") {
        judgeHere(id, review, k === "approve" ? "approved" : "changes");
        return e.preventDefault();
      }
      // The card's next question before the next step
      const ask =
        k === "act" && main.current?.querySelector<HTMLElement>("[data-asks]");
      if (ask) {
        ask.click();
        return e.preventDefault();
      }
      const atHead = pick === HEAD;
      const row = () => sideRow();
      const ends = (down: boolean) =>
        toast(down ? "The tour's last step" : "The tour's first step", "edge");
      if ((k === "up" || k === "down") && atHead) {
        // At the step's own words: S on to its first card; W can't go higher, and says where to
        if (k === "down" && stops[0]) {
          setPick(stops[0].key);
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
          ? stepTo(stops.length, stops.indexOf(card), down)
          : stepTo(steps.length, i, down);
        if (j !== undefined) {
          if (card) {
            setPick(stops[j]!.key);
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
        // On a closing step's group, opens it
        if (card?.fold) {
          unfold(card.fold.title, true);
        } else if (!(card || atHead)) {
          setPick(
            stops.find((x) => x.key === left.current.get(i))?.key ?? HEAD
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
        if (card?.fold) {
          unfold(card.fold.title);
        } else if (el) {
          el.querySelector<HTMLElement>(":scope > .ch")?.click();
          requestAnimationFrame(() => reveal(el, false, true));
        }
      } else {
        // Space, or Ctrl and Space, on the card picked, else on the step
        const what = card ? card.key : `${i}`;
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
  /** Where the step open is in the side: its row, or its first node or file in the trees. */
  const sideRow = () =>
    document.querySelector<HTMLElement>(
      ".wside :is(.wi.on, .grp.sel, .tt-file.on)"
    ) ?? document.querySelector<HTMLElement>(".wside .grp.linked");
  useEffect(() => void reveal(sideRow(), false), [i]);
  // Marks made here remember this revision
  useEffect(() => void (revNow.value = revOf(review)), [review]);
  const names = useMemo(
    () => new Map(views.map((v) => [v.doc.path, v.m.names])),
    [views]
  );
  // Where a step is, as a chapter: its flow's title, or its file
  const chapter = (s: Step) =>
    s.part ??
    s.group ??
    (s.at.doc
      ? (titles.get(s.at.doc) ?? s.at.doc)
      : s.at.file
        ? (s.at.file.split("/").pop() ?? s.at.file)
        : "The whole change");
  /** Review+'s first stop or its last, over and under the trees. */
  const stopRow = (k: number, icon: ComponentChildren) => (
    <button
      key={k}
      type="button"
      class={`wi rp-stop ${k === i ? "on" : ""} ${doneAt(k) ? "done" : ""}`}
      aria-current={k === i ? "step" : undefined}
      onClick={() => to(k)}
    >
      <span class="wn">{doneAt(k) ? <Check size={11} /> : icon}</span>
      <span class="wt">{steps[k]!.title}</span>
    </button>
  );
  const ask = () =>
    void askAgent(ASK).catch((e: unknown) =>
      toast(
        `The ask wasn't saved: ${e instanceof Error ? e.message : String(e)}`
      )
    );
  // A list of changes as cards, `node` the one they're read under
  const listed = (items: Item[], node?: string) =>
    items.length > 0 && (
      <div class="chglist">
        {cardsOf(items).map(({ its, lead }) => (
          <ChangeCard
            key={its[0]!.key}
            its={its}
            review={review}
            u={u}
            names={names}
            titles={titles}
            cur={step?.v}
            sel={its.some((x) => x.key === pick)}
            lead={lead}
            skip={
              step?.v && node !== undefined
                ? {
                    doc: step.v.doc.path,
                    node: step.v.m.names.get(node) ?? node,
                  }
                : undefined
            }
            onPick={() => setPick(its[0]!.key)}
            onCheck={() => {
              const keys = its.flatMap((x) => u.change.get(x.key) ?? []);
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
              go({ view: "review", mode: "split", entry: id, doc, node: n })
            }
          />
        ))}
      </div>
    );
  const panes = (
    <div class="wizard" data-keys={pick === undefined ? "node" : "change"}>
      <aside class="wside">
        {!plus && (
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
                No agent wrote a tour for this change yet, so this one starts
                with what wants a look: the pre-review's ✗ and ?, doubts and
                must-read changes. Then a step for each flow, and one last step
                with everything that needs no reading of its own.
                <button type="button" class="btn small" onClick={ask}>
                  <Message size={13} /> Ask for a tour
                </button>
              </div>
            )}
            {pre === null && (
              <div class="wnone">
                No pre-review yet: a fresh agent's call on each place, ✗ wrong,
                ? worth a look, ✓ fine to skim, so the risky parts come first.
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
        )}
        {plus && (
          <div class="rp-side">
            {steps.map(
              (s, k) => s.stop === "card" && stopRow(k, <Inbox size={14} />)
            )}
            <TaskTree
              entry={id}
              review={review}
              views={views}
              u={u}
              needs={needs}
              lit={read.lit}
              sel={read.sel}
              onGo={goTo}
              onCheck={(keys, kind) =>
                check(
                  keys,
                  !keys.every((k) => marks.value.has(k)),
                  u,
                  titles,
                  kind
                )
              }
            />
            {steps.map(
              (s, k) => s.stop === "verdict" && stopRow(k, <Check size={14} />)
            )}
          </div>
        )}
        {!plus && (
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
        )}
      </aside>
      <main class="wmain" ref={main}>
        {step ? (
          <div
            class={`wcard ${step.stop === "card" ? "rp-card" : ""}`}
            key={i}
            data-at={JSON.stringify(step.at)}
          >
            {step.stop === "card" ? (
              <CardStop entry={id} />
            ) : (
              <>
                <div class="wmeta">
                  Step {i + 1} of {steps.length}
                  {chapter(step) && ` · ${chapter(step)}`}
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
                      This step names {step.at.node} in {step.at.doc}, which
                      this change doesn't have. <LinkAsk path={step.at.doc} />
                    </span>
                  </div>
                )}
                {/* In Review+ the flow is beside it, down the side */}
                {!plus && step.v && (step.node !== undefined || step.parts) && (
                  <Context
                    v={step.v}
                    ids={step.parts?.map((x) => x.node) ?? [step.node!]}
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
                {step.parts?.map((x) => (
                  <section class="wpart" key={x.node}>
                    <h3>{step.v!.m.names.get(x.node) ?? x.node}</h3>
                    <NodeCard
                      v={step.v!}
                      id={x.node}
                      has={x.items.length > 0}
                      bare
                    />
                    {listed(x.items, x.node)}
                  </section>
                ))}
                {!step.parts && !step.folds && listed(step.items, step.node)}
                {step.folds && (
                  <Folds
                    folds={step.folds}
                    open={open}
                    pick={pick}
                    onFold={(f) => {
                      setPick(foldKey(f));
                      unfold(f.title);
                    }}
                    onCheck={(f) =>
                      check(
                        f.keys,
                        !f.keys.every((k) => marks.value.has(k)),
                        u,
                        titles,
                        "code"
                      )
                    }
                    draw={(items) => listed(items)}
                  />
                )}
                {step.place && <NamedCode place={step.place} />}
                {step.stop === "verdict" && (
                  <VerdictStop
                    entry={id}
                    review={review}
                    steps={steps}
                    doneAt={doneAt}
                    onStep={to}
                  />
                )}
              </>
            )}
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
            {step.stop !== "verdict" && (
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
            )}
          </div>
        )}
      </main>
    </div>
  );
  return plus ? (
    <div class="rplus">
      <PlusHead review={review} entry={entry} u={u} where={step?.title} />
      {panes}
    </div>
  ) : (
    panes
  );
}

/** A step's nodes in their flow: one with the nodes above it and its children, several with the nodes above them, as the flow draws them. */
function Context({
  v,
  ids: shown,
  u,
  onOpen,
}: {
  v: DocView;
  ids: string[];
  u: Units;
  onOpen: (id: string) => void;
}) {
  const m = marks.value;
  const keep = useMemo(() => {
    const ids = new Set(shown.flatMap((id) => [...ancestors(id), id]));
    const id = shown.length === 1 ? shown[0] : undefined;
    for (const x of id === undefined ? [] : v.m.order) {
      if (x.startsWith(`${id}.`) && !x.slice(id!.length + 1).includes(".")) {
        ids.add(x);
      }
    }
    return ids;
  }, [v, shown.join(",")]);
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
        sel={shown.length === 1 ? shown[0] : undefined}
        decor={decor}
        onPress={onOpen}
        dense
      />
    </div>
  );
}
