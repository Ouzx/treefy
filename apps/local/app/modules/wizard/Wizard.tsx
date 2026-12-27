import { signal } from "@preact/signals";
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
import { Empty, Loading, useSlide, Words } from "../../shared/bits";
import { CallMark } from "../../shared/calls";
import { follow } from "../../shared/camera";
import { docView, needlessOf } from "../../shared/derive";
import type { DocView } from "../../shared/derive";
import { nodeCalls } from "../../shared/first";
import { FlowTree } from "../../shared/FlowTree";
import type { Decor } from "../../shared/FlowTree";
import { Grow } from "../../shared/grow";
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
  stillDown,
  keyName,
  stepTo,
  twice,
  inField,
  which,
} from "../../shared/keys";
import { stateOf } from "../../shared/marks";
import type { Units } from "../../shared/marks";
import { render as md } from "../../shared/md";
import { covered } from "../../shared/Modal";
import { openDoc } from "../../shared/named";
import { entryIn, excusedIn, prsHere } from "../../shared/prs";
import { flash, reveal, revealCard } from "../../shared/scroll";
import { SideLine } from "../../shared/SideLine";
import { tip } from "../../shared/Tip";
import { ancestors } from "../../shared/tree";
import { store as kept } from "../../shared/util";
import {
  errors,
  fill,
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
  toast,
  tours,
  writeNote,
} from "../../store";
import type { Entry, Tour } from "../../types";
import { findOpen, walked } from "../find/FindBar";
import { Chain } from "../prs/Chain";
import { Algo, landCase } from "../review/Algo";
import { cardsOf } from "../review/cards";
import type { Item } from "../review/cards";
import { ChangeCard, pressed } from "../review/ChangeCard";
import { Count } from "../review/Head";
import { useUnits } from "../review/news";
import { NamedCode, NodeCard, NodeName } from "../review/NodeCard";
import { casesOf, codeOf, oneTree, partsOf } from "../review/one";
import type { One } from "../review/one";
import {
  Message as Letter,
  textInView,
  textRead,
  useMessage,
} from "../review/PrText";
import {
  allRead,
  cardInView,
  check,
  everyMark,
  docRows,
  doubtsOf,
  hunkIn,
  openMore,
  said,
  startedOver,
  titlesOf,
} from "../review/Review";
import {
  afresh,
  flipSince,
  startAt,
  TURN,
  useSince,
  useStill,
} from "../review/since";
import { ReadUnder } from "../review/Title";
import { judgeKey, useLooked, useViewed, VerdictBar } from "../review/Verdict";
import { useAltWheel, wheelStop } from "../review/wheel";
import { AskButton } from "../session/Ask";
import { LinkAsk } from "../settings/LinkedRepos";
import { firstEntry } from "../shell/Shell";
import { Folds, FOLD, foldKey } from "./Folds";
import {
  autoTour,
  fromTour,
  HEAD,
  labelsOf,
  marksOf,
  placesOf,
  readUnder,
  readWith,
  stayedOn,
  stepId,
  stepsSince,
  turnOf,
  wasOf,
} from "./steps";
import type { ReadAt, Step } from "./steps";
import { walkOf } from "./walk";
import type { Fold } from "./walk";
import { WholeTree, wholeTree } from "./WholeTree";

/** What the keys stop at in a step: a card of its changes, a case of its algorithm, or a group of the closing step. */
interface Stop {
  key: string;
  its: Item[];
  fold?: Fold;
  one?: One;
}
/** The pick that stands for a case; no change's key looks so. */
const caseKey = (o: One) => `@case:${o.key}`;

/** What it asks your agent for where a walk has none. */
const ASK =
  "Write a review tour for this change with `treefy tour --write <tour.md>`, as the treefy skill says: one step per node or change worth reading, in flow order, each saying why it is there and what to check.";
const PRE_ASK =
  "Have a fresh agent, one that didn't write this change, pre-review it as the treefy skill says: it reads the change and writes `treefy prereview --write <prereview.md>`, each step's title headed ✓ (skim it), ? (look at it) or ✗ (wrong), with `at:` or `code:` naming its place and why.";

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
    <Walk key={id} id={id} review={review} tour={tour} entry={entryIn(p, id)} />
  );
}

/** The steps read with nothing to mark, by project and change: here, not in the page, as an undo after you left it changes them too. */
const seenBy = signal<Readonly<Record<string, ReadonlySet<string>>>>({});
const seenAt = (key: string) =>
  seenBy.value[key] ?? new Set(kept.get<string[]>(key, []));
function keepSeen(key: string, steps: ReadonlySet<string>) {
  kept.set(key, [...steps]);
  seenBy.value = { ...seenBy.value, [key]: steps };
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
  const u = useUnits(review, views);
  // A PR's files checked whole here marked Viewed on GitHub; read here, it's looked at, as in Review
  useViewed(entry?.id, u.files);
  useLooked(id, review);
  const titles = useMemo(() => titlesOf(p.catalog, review), [p, review]);
  const rank = useMemo(
    () => new Map(docRows(p.catalog, review).map((x, i) => [x.path, i])),
    [p, review]
  );
  const pre = prereviews.value.get(id);
  const doubted = doubtsOf(review);
  const excused = excusedIn(id, review);
  // The Wizard done is the whole change reviewed: what no step shows is folded in its last one
  const every = useMemo(
    () =>
      walkOf({
        own: tour ? fromTour(tour, review, views, u, pre, doubted) : undefined,
        auto: autoTour(review, views, u, rank, pre, doubted),
        needless: needlessOf(review),
        excused,
        chips: u.chips,
        keyOf: (x) => u.change.get(x.key),
      }),
    [tour, review, views, u, rank, pre, doubted, excused]
  );
  const seenKey = `treefy:seen:${name.value}:${id}`;
  const seen = seenAt(seenKey);
  // Since your last check, or all of the change: the steps you had read as it turned stay out, not those you read now
  const { since, news } = useSince(id, u, review);
  const steps = useMemo(() => {
    const had = seenAt(seenKey);
    return news ? stepsSince(every, news, u, (s) => had.has(stepId(s))) : every;
  }, [every, news]);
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
  // The walk made again, as its agent commits or writes a tour, may have put a step before the one you read: that one stays the one
  const { step: asked } = route.value;
  const read = useRef<{ asked?: number; steps: Step[]; step: Step }>(undefined);
  const i = useMemo(() => {
    const at = Math.max(0, Math.min(steps.length - 1, asked ?? 0));
    const was = read.current;
    return was && was.steps !== steps && was.asked === asked
      ? stayedOn(steps, was.step, at, was.steps)
      : at;
  }, [steps, asked]);
  const step = steps[i];
  const me = step && turnOf(steps, i);
  useLayoutEffect(() => {
    read.current = step && { asked, steps, step };
    if (i !== (asked ?? 0)) {
      fill({ step: i });
    }
  });
  const calls =
    step?.v && step.node !== undefined
      ? labelsOf(step.v, step.node).flatMap((x) =>
          nodeCalls(pre, step.v!.doc.path, x)
        )
      : [];
  // As the marks are now, not as they were drawn: a step just marked is done
  const isDone = (s: Step) =>
    s.keys.length
      ? s.keys.every((x) => marks.value.has(x))
      : seenAt(seenKey).has(stepId(s));
  const doneAt = (k: number) => isDone(steps[k]!);
  const done = every.filter(isDone).length;
  /** At its last step with all of it reviewed. */
  const over = i === steps.length - 1 && done === every.length;
  // All it may do at once done: a step with only must-read changes left waits for their own checks
  const allDone =
    done > 0 &&
    every.every(
      (s) =>
        isDone(s) ||
        (s.keys.length > 0 && s.keys.every((x) => m.has(x) || u.must.has(x)))
    );
  const to = (k: number) =>
    patch({ step: Math.max(0, Math.min(steps.length - 1, k)) });
  // A step with nothing to mark is done once read, and not done again when you say so
  const seeing = (k: number, on: boolean) => {
    const n = new Set(seenAt(seenKey));
    if (on) {
      n.add(stepId(steps[k]!));
    } else {
      n.delete(stepId(steps[k]!));
    }
    keepSeen(seenKey, n);
  };
  /**
   * A step done, or not again: everything in it marked, its must-read changes too, as you read it whole; one with nothing to mark, read
   * or not. False where it was so already, or can't be, as it just changed (Review.tsx#check).
   */
  const markStep = (k: number, on: boolean) => {
    const s = steps[k]!;
    if (!s.keys.length) {
      seeing(k, on);
      return true;
    }
    const has = (x: string) => marks.value.has(x);
    if (on ? s.keys.every(has) : !s.keys.some(has)) {
      return false;
    }
    return check(s.keys, on, u, titles, s.v ? "tree" : "code", true);
  };
  // Every step done, or, once all are, none, at once, as one step undo takes back: their changes, and the steps with nothing to mark
  const checkSteps = (on: boolean) => {
    const was = seen;
    const over = on ? undefined : afresh();
    const now = new Set(
      on
        ? [...seen, ...steps.filter((s) => !s.keys.length).map(stepId)]
        : undefined
    );
    const did = check(
      on ? [...new Set(steps.flatMap((s) => s.keys))] : everyMark(u),
      on,
      u,
      titles,
      "code",
      false,
      (did) => {
        keepSeen(seenKey, did ? now : was);
        over?.(did);
      }
    );
    if (did && !on) {
      startedOver();
    }
  };
  const next = () => {
    if (step && !step.keys.length) {
      seeing(i, true);
    }
    if (i < steps.length - 1) {
      to(i + 1);
    }
  };
  // At the last step, one skipped before it comes next; with none, the verdict beside its button is what's next, its keys said to a
  // press that had nothing left to mark
  const finish = () => {
    if (!step) {
      return;
    }
    const was = over;
    if (!markStep(i, true) && !doneAt(i)) {
      return;
    }
    const skipped = steps.findIndex((_, k) => !doneAt(k));
    if (i < steps.length - 1) {
      next();
    } else if (skipped !== -1) {
      to(skipped);
      toast(`Back to step ${skipped + 1}, which you skipped`, "edge");
    } else if (was) {
      allRead();
    }
  };
  // Its PR's message, in the page's corner, as Review has it
  const message = useMessage(prsHere().get(id) ?? []);
  const letter = <Letter {...message} entry={id} />;
  // F, anywhere, adds the step to the review session, or its PR's message while that's open
  useLayoutEffect(() => {
    here.note = step && (() => writeNote(textInView() ?? step.at));
    // The arrows scroll the step's cards, whichever side the keys are on
    here.read = () => textRead() ?? document.querySelector(".wmain");
    return () => void ((here.note = undefined), (here.read = undefined));
  });
  useLayoutEffect(
    () => document.querySelector(".wmain")?.scrollTo({ top: 0 }),
    [me]
  );
  // A rewritten change opens old beside new where the step's pane is wide enough
  const main = useRef<HTMLElement>(null);
  useWidth(main);
  const { inSight } = useStill(news, main);
  // A card picked among the step's changes: the keys are among them, as in Review once D went in; none picked, on the steps. Each
  // step's card left by A, for D to go back to; the card a check just marked, to keep in sight above the next
  // A card picked, or HEAD: the step's own words above its cards, the first stop D lands on
  const [pick, setPick] = useState<string>();
  const left = useRef(new Map<number, string>());
  const into = useRef(false);
  const landOn = useRef<string>(undefined);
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
  // The nodes of its algorithms as Review has them, read with their function (review/Algo.tsx)
  const whole = steps.some((s) => s.cases || s.parts?.some((x) => x.cases));
  const tree = useMemo(
    () =>
      whole
        ? oneTree(p.catalog, review, views, u, excused, "", [], news)
        : undefined,
    [whole, p.catalog, review, views, u, excused, news]
  );
  const algoAt = (node?: string, cases?: readonly string[]) =>
    cases && node !== undefined
      ? tree?.at(step?.v?.doc.path ?? "", node)
      : undefined;
  /** An algorithm's code, whole though a step before this one reads some of it: but for what's old to you. */
  const codeIn = (o: One) =>
    codeOf(o, review).filter((x) => !news?.old.has(u.change.get(x.key) ?? ""));
  // What the keys stop at in the step, in the order it draws them: its cases, its cards, each node's own in a flow's step; the groups
  // of the closing one, an open group's cards after it
  const stops = useMemo<Stop[]>(() => {
    // A change two nodes of a flow's step show is picked in the first
    const had = new Set<string>();
    const of = (items: Item[], one?: One): Stop[] => [
      ...(one ? casesOf(one) : []).flatMap(({ o }) =>
        o.own.length ? [{ key: caseKey(o), its: [], one: o }] : []
      ),
      ...cardsOf(one ? codeIn(one) : items).flatMap(({ its }) => {
        const key = its.find((x) => !had.has(x.key))?.key;
        for (const x of its) {
          had.add(x.key);
        }
        return key === undefined ? [] : [{ key, its }];
      }),
    ];
    return step?.folds
      ? step.folds.flatMap((fold) => [
          { key: foldKey(fold), its: [], fold },
          ...(open.has(fold.title) ? of(fold.items) : []),
        ])
      : step?.parts
        ? step.parts.flatMap((x) => of(x.items, algoAt(x.node, x.cases)))
        : of(step?.items ?? [], algoAt(step?.node, step?.cases));
  }, [step, open, tree]);
  const card = stops.find(
    (c) => c.key === pick || c.its.some((x) => x.key === pick)
  );
  /** The case picked, one the change leaves alone too, which the keys don't stop at. */
  const picked = pick?.startsWith("@case:")
    ? [
        algoAt(step?.node, step?.cases),
        ...(step?.parts ?? []).map((x) => algoAt(x.node, x.cases)),
      ]
        .flatMap((o) => (o ? casesOf(o) : []))
        .find((c) => caseKey(c.o) === pick)?.o
    : undefined;
  const keysOf = (c: Stop) =>
    c.fold?.keys ??
    c.one?.own ??
    c.its.flatMap((x) => u.change.get(x.key) ?? []);
  const cardEl = (key?: string) =>
    key === undefined
      ? undefined
      : key.startsWith(FOLD)
        ? main.current?.querySelector<HTMLElement>(
            `[data-fold="${CSS.escape(key)}"]`
          )
        : key.startsWith("@case:")
          ? main.current?.querySelector<HTMLElement>(
              `.case[data-key="${CSS.escape(key.slice(6))}"]`
            )
          : hunkIn(main.current, key)?.closest(".chg");
  // A new step opens on the steps; gone on from among the changes, at its first change left
  useLayoutEffect(() => {
    const go = into.current;
    into.current = false;
    setPick(landOn.current ?? (go ? HEAD : undefined));
    landOn.current = undefined;
  }, [me]);
  // What the keys pick heads the pane; the card a check marked stays above it, shut. A press on a card moves nothing
  useLayoutEffect(() => {
    const marked = cardEl(acted.current);
    acted.current = undefined;
    if (!pressed() && pick) {
      if (pick === HEAD) {
        reveal(main.current?.querySelector(".wcard"), true, !!marked);
      } else if (picked) {
        landCase(main.current, picked);
      } else {
        revealCard(cardEl(pick), marked, pick);
      }
    }
  }, [pick]);
  /** The words of a step's node are read over its code, so the check of its last card marks them too, as Review's does. */
  const wordsWith = (keys: readonly string[]) => {
    const code = stops.flatMap(keysOf);
    return code.every((k) => keys.includes(k) || marks.value.has(k))
      ? (step?.keys ?? []).filter((k) => !code.includes(k))
      : [];
  };
  // A card's check, as Review's: on to the step's next one left; at the step's last, it says so
  const checkCard = (c: Stop, on: boolean) => {
    const keys = keysOf(c);
    const has = (x: string) => marks.value.has(x);
    if (!keys.length) {
      return;
    }
    if (on ? keys.every(has) : !keys.some(has)) {
      return said(on);
    }
    const all = [...keys, ...(on ? wordsWith(keys) : [])];
    if (!check(all, on, u, titles, "code", true) || !on) {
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
        `All of this step is reviewed: ${keyName("act")} again goes on`,
        "edge"
      );
    }
  };
  // Alt and the wheel, or Alt and W or S: the step's next change or the one before, as in Review and Diff
  const jump = (down: boolean) => {
    if (!main.current) {
      return;
    }
    pressed();
    acted.current = undefined;
    const cards = stops.flatMap((c) => (c.its.length ? [c.its] : []));
    // From the step's top, down is into its first change; scrolled past it, on from what's in view
    const to =
      down && !card && main.current.scrollTop < 1
        ? cards[0]?.[0]
        : wheelStop(main.current, cards, pick, down);
    if (!to) {
      flash(cardEl(pick), "edge");
      toast(`This step's ${down ? "last" : "first"} change`, "edge");
    } else if (to.key === pick) {
      revealCard(cardEl(pick), undefined, pick);
    } else {
      setPick(to.key);
    }
  };
  useAltWheel(main, jump);
  // The keys walk the tour as Review walks a flow: W and S the steps, D into the step's changes where you left them, W and S there a
  // card at a time, never past the step's ends, A back out. Space marks what's picked: a step, and on to the next; a card, and on to
  // the step's next one left; Ctrl and Space unmarks it, Shift and Space folds a card. Enter twice marks the whole step, Backspace twice
  // unmarks it; Shift and Enter goes on to the next step, Shift and Backspace back, in its changes when you were in them
  const first = useRef<{ what: string; at: number }>(undefined);
  const lone = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Attached before the paint: a key right behind another acts on the step that one went to
  useLayoutEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (inField(e) || covered()) {
        return;
      }
      const control = controlOf(e.target, document.documentElement);
      // The verdict, as in Review and Diff: the walk's end needs no other page
      const v = !e.repeat && which(e, ["approve", "changes"]);
      if (v) {
        e.preventDefault();
        judgeKey(v, id, review);
        return;
      }
      const k = which(e, [
        "up",
        "down",
        "out",
        "in",
        ...(pick === undefined ? [] : (["close"] as const)),
        "uncheck",
        "fold",
        "sinceWhole",
        "moreUp",
        "moreDown",
        "jumpUp",
        "jumpDown",
        "description",
        ...(control ? [] : (["act"] as const)),
        // Never while a field is open beside it: the review session's, the find's
        ...(control || sessionOpen.value || findOpen.value
          ? []
          : (["markNode", "unmarkNode", "nextNode", "prevNode"] as const)),
      ]);
      if (!k) {
        return;
      }
      if (stillDown(e, k)) {
        return e.preventDefault();
      }
      const last = first.current;
      first.current = undefined;
      clearTimeout(lone.current);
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
      } else if (k === "out" || k === "close") {
        if (pick !== undefined) {
          left.current.set(i, pick);
          setPick(undefined);
        }
        follow(row());
      } else if (k === "nextNode" || k === "prevNode") {
        const down = k === "nextNode";
        const j = stepTo(steps.length, i, down);
        if (j === undefined) {
          flash(card ? cardEl(pick) : row(), "edge");
          ends(down);
        } else {
          // As the Skip button: a step with nothing to mark counts as read
          if (down && step && !step.keys.length) {
            seeing(i, true);
          }
          into.current = !!card || atHead;
          to(j);
        }
      } else if (k === "markNode" || k === "unmarkNode") {
        const on = k === "markNode";
        const what = `${k}:${i}`;
        if (e.repeat || !twice(last, what, e.timeStamp)) {
          first.current = { what, at: e.timeStamp };
          lone.current = setTimeout(
            () =>
              toast(
                `${keyName(k)} twice marks the whole step ${on ? "reviewed" : "not reviewed"}`
              ),
            450
          );
        } else {
          if (step && !markStep(i, on) && doneAt(i) === on) {
            said(on);
          }
          flash(row());
        }
      } else if (k === "sinceWhole") {
        flipSince(since);
      } else if (k === "description") {
        message.flip();
      } else if (k === "moreUp" || k === "moreDown") {
        openMore(
          cardEl(pick) ?? cardInView(main.current),
          main.current,
          k === "moreUp"
        );
      } else if (k === "jumpUp" || k === "jumpDown") {
        jump(k === "jumpDown");
      } else if (k === "fold") {
        const el = cardEl(pick);
        if (card?.fold) {
          unfold(card.fold.title);
        } else if (el) {
          el.querySelector<HTMLElement>(":scope > .ch")?.click();
          requestAnimationFrame(() => reveal(el, false, true));
        }
      } else {
        // Space, or Ctrl and Space, on the card picked, else on the step: Space alone only marks
        const on = k !== "uncheck";
        // All of the step reviewed already, Space goes on into the next
        if (card && on && step?.keys.length && doneAt(i)) {
          into.current = true;
          finish();
        } else if (card) {
          checkCard(card, on);
        } else if (on) {
          finish();
        } else if (step) {
          markStep(i, false);
        }
      }
      e.preventDefault();
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  });
  // The step open lit by a pill that slides from the one before, placed again when the steps change; in view in the list as the keys go
  const list = useSlide<HTMLOListElement>(steps[i], ".wi.on");
  /** The step open's row in the side. */
  const sideRow = () => document.querySelector<HTMLElement>(".wside .wi.on");
  useLayoutEffect(() => follow(sideRow()), [i]);
  // Marks made here remember this revision
  useEffect(() => void (revNow.value = revOf(review)), [review]);
  // Where a step is, as a chapter: its flow's title, or its file
  const chapter = (s: Step) =>
    s.group ??
    (s.at.doc
      ? (titles.get(s.at.doc) ?? s.at.doc)
      : s.at.file
        ? (s.at.file.split("/").pop() ?? s.at.file)
        : "The whole change");
  // Said over the steps it holds, two or more in a row: over one alone it would only say where that is, which the step does. A flow's own
  // step is named by its flow, and breaks no row
  const chapters = steps.map((s) => (chapter(s) === s.title ? "" : chapter(s)));
  const heads = chapters.map(
    (x, k) =>
      x &&
      x !== chapters.slice(0, k).findLast(Boolean) &&
      x === chapters.slice(k + 1).find(Boolean) &&
      x
  );
  // What a long step holds, its nodes or its cards, drawn from what's read outward as the switch turns
  const long = useMemo(
    (): string[][] =>
      step?.parts?.map((x) => x.items.map((y) => y.f.path)) ??
      cardsOf(step?.items ?? []).map((c) => [c.its[0]!.f.path]),
    [step]
  );
  const grow = {
    count: long.length,
    at: startAt(
      card?.its[0] ? [card.its[0].f.path] : inSight,
      inSight ? long : []
    ),
    of: inSight && `${!news} ${me}`,
    ...TURN,
  };
  /** A card's own check: its changes, and with the step's last of them, its node's words. */
  const checkIts = (its: readonly Item[]) => {
    const keys = its.flatMap((x) => u.change.get(x.key) ?? []);
    const on = !keys.every((k) => marks.value.has(k));
    check(
      [...keys, ...(on ? wordsWith(keys) : [])],
      on,
      u,
      titles,
      "code",
      true
    );
  };
  /** A file's changes as a card, `node` the one they're read under. */
  const cardOn = (
    { its, lead }: ReturnType<typeof cardsOf>[number],
    node?: string
  ) => (
    <ChangeCard
      key={its[0]!.key}
      its={its}
      review={review}
      u={u}
      news={news}
      sel={its.some((x) => x.key === pick)}
      lead={lead}
      // Another node's sign: this change is read here, not in its step, and no tree here shows it
      must={!(node !== undefined && step?.v?.must.has(node))}
      parts={
        step?.v && node !== undefined
          ? [node, wasOf(step.v).get(node) ?? node].map((x) => ({
              v: step.v!,
              id: x,
            }))
          : undefined
      }
      onPick={() => setPick(its[0]!.key)}
      onCheck={() => checkIts(its)}
    />
  );
  /** Whether a node's title here is its name: one of several in a step, or the step's own where its agent gave it no other. */
  const titled = (node?: string) =>
    node !== undefined &&
    (node !== step?.node || step.title === step.v?.m.names.get(node));
  /** An algorithm's words, its cases and its function in one card, as Review reads them. */
  const algo = (o: One, node: string, items: Item[]) => {
    const code = codeIn(o);
    return (
      <Algo
        o={o}
        cases={casesOf(o)}
        items={items}
        code={code}
        review={review}
        u={u}
        news={news}
        pick={picked}
        change={picked ? undefined : pick}
        acts={{
          pick: (c, it) => setPick(it?.key ?? (c === o ? HEAD : caseKey(c))),
          check: (c) =>
            check(
              c.own,
              !c.own.every((k) => marks.value.has(k)),
              u,
              titles,
              "tree",
              true
            ),
          checkCard: (it) =>
            checkIts(code.filter((x) => x.f.path === it.f.path)),
        }}
      >
        <NodeCard
          v={step!.v!}
          id={node}
          u={u}
          news={news}
          has
          sel={pick === HEAD}
          titled={titled(node)}
        />
      </Algo>
    );
  };
  const listed = (items: Item[], node?: string) =>
    items.length > 0 && (
      <div class="chglist">{cardsOf(items).map((c) => cardOn(c, node))}</div>
    );
  // A change is read in one step: another that explains it says which, as Review does
  const places = useMemo(() => placesOf(steps), [steps]);
  const goRead = ({ key, step: k, fold }: ReadAt) => {
    if (fold !== undefined) {
      unfold(fold, true);
    }
    if (k === i) {
      setPick(key);
    } else {
      landOn.current = key;
      to(k);
    }
  };
  /** A node's words by themselves, where the changes it has elsewhere are said under them. */
  const words = (node: string, items: Item[], sel?: boolean) => {
    const under = readUnder(review, step!.v!, node, items, places);
    return (
      <>
        <NodeCard
          v={step!.v!}
          id={node}
          u={u}
          news={news}
          has={items.length + under.length > 0}
          sel={sel}
          titled={titled(node)}
        />
        <ReadUnder at={under} goTo={goRead} />
      </>
    );
  };
  /** The step's algorithm, where its node names one's function. */
  const mine = algoAt(step?.node, step?.cases);
  return (
    <div class="wizard" data-keys={pick === undefined ? "node" : "change"}>
      <aside class="wside">
        <div class="whead">
          <div class={tour ? "wk agt" : "wk"}>
            <Wand size={14} />{" "}
            {tour ? "Your agent's tour" : "The changed nodes, in turn"}
          </div>
          <Chain entry={entry} review={review} tight />
          {tour?.title && <h2>{tour.title}</h2>}
          {tour?.intro && (
            <div
              class="prose small"
              dangerouslySetInnerHTML={{ __html: md(tour.intro) }}
            />
          )}
          {(!tour || pre === null) && (
            <div class="wasks">
              {!tour && (
                <AskButton
                  ask={ASK}
                  cls="btn small ghost"
                  says="Your agent picks what to read, in which order, and says why"
                >
                  Ask for a tour
                </AskButton>
              )}
              {pre === null && (
                <AskButton
                  ask={PRE_ASK}
                  cls="btn small ghost"
                  says="A fresh agent calls each place: ✗ wrong, ? worth a look, ✓ fine to skim"
                >
                  Ask for a pre-review
                </AskButton>
              )}
            </div>
          )}
          <Count
            done={done}
            total={every.length}
            of="Steps done"
            all={allDone}
            since={since}
            onAll={() => checkSteps(!allDone)}
          />
        </div>
        <ol class="wlist" ref={list}>
          {steps.map((s, k) => {
            const head = heads[k];
            return (
              <Fragment key={k}>
                {head && <li class="wgrp">{head}</li>}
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
                    onClick={() => markStep(k, !doneAt(k))}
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
                    <span class="wt">
                      <Words text={s.title} />
                    </span>
                    {s.call && s.call !== "✓" && <CallMark call={s.call} />}
                  </button>
                </li>
              </Fragment>
            );
          })}
        </ol>
      </aside>
      <SideLine name="steps" keys />
      <section class="wmain" ref={main} aria-label="The step">
        {step ? (
          <div class="wcard" key={me} data-at={JSON.stringify(step.at)}>
            <h2>
              {titled(step.node) ? (
                <NodeName v={step.v!} id={step.node!} u={u} news={news} />
              ) : (
                <Words text={step.title} />
              )}
              {/* The pre-review's calls on its node, behind your agent's mark; those on its code, on its cards' */}
              {calls.length > 0 && <CallPop calls={calls} cls="wcall" />}
            </h2>
            {step.text && (
              <div
                class="prose"
                dangerouslySetInnerHTML={{ __html: md(step.text) }}
              />
            )}
            {step.more?.map((x) => (
              <section key={x.title} class="wmore">
                <h3>{x.title}</h3>
                <div
                  class="prose"
                  dangerouslySetInnerHTML={{ __html: md(x.text) }}
                />
              </section>
            ))}
            {step.at.doc && step.node === undefined && step.at.node && (
              <div class="callout">
                <span>
                  This step names {step.at.node} in {step.at.doc}, which this
                  change doesn't have. <LinkAsk path={step.at.doc} />
                </span>
              </div>
            )}
            {step.v && (step.node !== undefined || step.parts) && (
              // A flow of a thousand nodes comes whole a frame after the switch turned
              <Grow {...grow} step={Infinity}>
                {(a, b) => (
                  <Context
                    v={step.v!}
                    ids={
                      step.parts?.slice(a, b).map((x) => x.node) ?? [step.node!]
                    }
                    cases={step.cases}
                    u={u}
                  />
                )}
              </Grow>
            )}
            {mine && algo(mine, step.node!, codeIn(mine))}
            {step.v &&
              step.node !== undefined &&
              !mine &&
              words(step.node, step.items, pick === HEAD)}
            {step.parts && (
              <Grow {...grow}>
                {(a, b) =>
                  step.parts!.slice(a, b).map((x) => (
                    <section class="wpart" key={x.node}>
                      <h3>
                        <NodeName v={step.v!} id={x.node} u={u} news={news} />
                      </h3>
                      {algoAt(x.node, x.cases) ? (
                        algo(algoAt(x.node, x.cases)!, x.node, x.items)
                      ) : (
                        <>
                          {words(x.node, x.items)}
                          {listed(x.items, x.node)}
                        </>
                      )}
                    </section>
                  ))
                }
              </Grow>
            )}
            {!step.parts && !step.folds && !mine && step.items.length > 0 && (
              <div class="chglist">
                <Grow {...grow}>
                  {(a, b) =>
                    cardsOf(step.items)
                      .slice(a, b)
                      .map((c) => cardOn(c, step.node))
                  }
                </Grow>
              </div>
            )}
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
                onNode={({ v, id: node }) =>
                  openDoc(
                    { doc: v.doc.path, node: v.m.names.get(node) },
                    { entry: id, side: "head" }
                  )
                }
                draw={(items) => listed(items)}
              />
            )}
            {step.place && (
              <NamedCode place={step.place} named={step.node !== undefined} />
            )}
          </div>
        ) : news && every.length ? (
          <Empty icon={<Check size={20} />} title="Nothing new to you">
            You've read all of it since your last check.{" "}
            <button type="button" class="linkish" onClick={since?.flip}>
              Show all of the change
            </button>
          </Empty>
        ) : (
          <Empty icon={<Check size={20} />} title="Nothing to walk through">
            This change has no node and no code to review.
          </Empty>
        )}
        {step ? (
          <div class="wnav">
            {letter}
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
            {/* All of it reviewed, the verdict is next: beside the button that got you here, never under the pointer in its place */}
            {over && <VerdictBar entry={id} r={review} words />}
            <button
              type="button"
              class={`btn ${over ? "ghost" : "primary"}`}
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
        ) : (
          letter
        )}
      </section>
      <WholeTree
        review={review}
        views={views}
        u={u}
        news={news}
        steps={steps}
        step={step}
        to={(k, o) => {
          // An algorithm's case is picked in its step
          const [p] = partsOf(o);
          const key =
            p && readWith(p.v, p.id) !== undefined ? caseKey(o) : undefined;
          if (k === i) {
            setPick(key);
          } else {
            landOn.current = key;
            to(k);
          }
        }}
      />
    </div>
  );
}

/**
 * A step's nodes in their flow: one with the nodes above it and its children, several with the nodes above them, as the flow draws them.
 * A press on it opens the whole tree over the page (WholeTree.tsx), where the step is in it.
 */
function Context({
  v,
  ids: shown,
  cases,
  u,
}: {
  v: DocView;
  ids: string[];
  /** Read under it, with the code: not here too. */
  cases?: readonly string[];
  u: Units;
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
    // A reworded node is one row, as the change leaves it: its line before is read in its words
    for (const was of wasOf(v).values()) {
      ids.delete(was);
    }
    for (const x of cases ?? []) {
      ids.delete(x);
    }
    return ids;
  }, [v, shown.join(","), cases]);
  const pre = prereviews.value.get(route.value.entry ?? "");
  const decor = (x: string): Decor => ({
    // The one node of a step has its call by the step's title
    calls:
      shown.length === 1 && x === shown[0]
        ? []
        : labelsOf(v, x).flatMap((l) => nodeCalls(pre, v.doc.path, l)),
    state: stateOf(marksOf(v, x, u), m),
    changed: v.changed.has(x),
    was: wasOf(v).has(x),
    codes: v.links.get(x)?.length,
    // Said whole under the tree
    read: shown.includes(x),
  });
  // A flow's first node is most often its title; where it isn't, the doc's is over it
  const [root = ""] = v.m.names.values();
  const { path, title } = v.doc;
  return (
    <div class="wctx">
      {!root.toLowerCase().startsWith(title.toLowerCase()) && (
        <div class="wch" title={path}>
          {title}
        </div>
      )}
      <FlowTree
        tree={v.m.tree}
        doc={v.doc.path}
        keep={(x) => keep.has(x)}
        sel={shown.length === 1 ? shown[0] : undefined}
        decor={decor}
        onPress={() => (wholeTree.value = true)}
        dense
      />
    </div>
  );
}
