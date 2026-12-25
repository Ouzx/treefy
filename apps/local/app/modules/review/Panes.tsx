import { signal } from "@preact/signals";
import type { Review } from "@treefy/core";
import type { ComponentChildren } from "preact";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "preact/hooks";

import { Empty } from "../../shared/bits";
import type { DocView } from "../../shared/derive";
import { hk } from "../../shared/derive";
import { sideOf, sides, twoSided, useWidth } from "../../shared/Hunk";
import { ArrowLeft, Check, FileIcon } from "../../shared/icons";
import {
  controlOf,
  stillDown,
  inField,
  keyName,
  stepTo,
  twice,
  which,
} from "../../shared/keys";
import { span } from "../../shared/marks";
import type { Units } from "../../shared/marks";
import { covered } from "../../shared/Modal";
import { flip, hidden, hides } from "../../shared/NoiseMenu";
import { excusedIn } from "../../shared/prs";
import { flash, reveal, revealCard, unreveal } from "../../shared/scroll";
import { SideLine } from "../../shared/SideLine";
import { pressKey, tip } from "../../shared/Tip";
import { plural, zoomOf } from "../../shared/util";
import {
  fill,
  here,
  marks,
  name,
  patch,
  prereviews,
  project,
  route,
  sessionOpen,
  toast,
  writeNote,
} from "../../store";
import type { Route } from "../../store";
import { findOpen } from "../find/FindBar";
import { MISSING } from "../wizard/walk";
import { cardsOf, changesFor } from "./cards";
import type { Item } from "./cards";
import { ChangeCard, pressed } from "./ChangeCard";
import { NodeWords } from "./NodeCard";
import {
  covers,
  itemsOf,
  marksOf,
  oneTree,
  partsOf,
  placeOf,
  rowsOf,
  sameIn,
  shows,
} from "./one";
import type { One, OneTree } from "./one";
import {
  allRead,
  check,
  flipSince,
  hunkIn,
  openMore,
  said,
  titlesOf,
} from "./Review";
import { folded, Tree } from "./Tree";
import { useAltWheel, wheelStop } from "./wheel";

/** Every change of the review beside the tree, file by file, in place of the picked node's; the filter's menu turns it, for that visit. */
export const wide = signal(false);

/** A node beside the tree as it's read: itself, or one of those a pick shows together, with its changes the filter lets through. */
interface Read {
  o: One;
  items: Item[];
  /** What the filter hides of them. */
  off: number;
}

/**
 * The one tree beside the node picked in it (ADR-153): what the change touches unfolded, the rest folded; and beside it the node's name,
 * its words, the changed ones marked in place, and its code. W and S walk the nodes with something to review, D goes among a node's
 * changes and A back to the tree, or, in the tree, to the node above.
 */
export function Panes({
  review,
  views,
  u,
  gen,
  end,
}: {
  review: Review;
  views: DocView[];
  u: Units;
  /** Whether a path is a generated file's, for the filter. */
  gen: (path: string) => boolean;
  /** What's next once all of it is read: the verdict. */
  end: ComponentChildren;
}) {
  const at = route.value;
  const p = project.value!;
  const m = marks.value;
  const excused = excusedIn(at.entry ?? "", review);
  const pre = prereviews.value.get(at.entry ?? "");
  // What it calls fine to skim has no mark
  const calls = useMemo(
    () => pre?.steps.filter((s) => s.call && s.call !== "✓") ?? [],
    [pre]
  );
  const tree = useMemo(
    () => oneTree(p.catalog, review, views, u, excused, name.value, calls),
    [p.catalog, review, views, u, excused, calls]
  );
  const titles = useMemo(() => titlesOf(p.catalog, review), [p, review]);
  const { walk } = tree;
  // The change read again, as its agent commits, may have put a node or a change before the ones you're on: those stay the ones you're on
  const stood = useRef<{ at: Route; tree: OneTree; pick: One; mark?: string }>(
    undefined
  );
  const r = useMemo(
    () => stayedAt(at, tree, review, u, stood.current),
    [at, tree, review, u]
  );
  const left = (o: One) => o.own.some((k) => !marks.value.has(k));

  // What's folded and unfolded by hand; all of it unfolded at once, and back
  const [folds, setFolds] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [all, setAll] = useState(false);
  const rows = useMemo(() => rowsOf(tree.root, folds, all), [tree, folds, all]);
  const uncover = (o: One) =>
    setFolds((f) => {
      const shut = shows(o).filter(
        (k) =>
          !rows.some((x) => x.key === k && "one" in x && x.open) &&
          f.get(k) !== true
      );
      return shut.length
        ? new Map([...f, ...shut.map((k) => [k, true] as const)])
        : f;
    });

  // The node picked: the route's, else the one its change is read under; opened with neither, the first with something left to review
  const change =
    r.file !== undefined && r.hunk !== undefined
      ? hk(r.file, r.hunk)
      : undefined;
  const asked = r.doc === undefined ? undefined : tree.at(r.doc, r.node);
  const rowOf = (o: One) => rows.find((x) => x.key === o.key);
  const shut = (o: One) => {
    const row = rowOf(o);
    return !!row && folded(row);
  };
  const holds = (o: One, key: string) =>
    covers(o, shut(o)).some((x) =>
      itemsOf(x, review).some((it) => it.key === key)
    );
  const pick =
    (change && !(asked && holds(asked, change)) && tree.home(change)) ||
    asked ||
    walk.find(left) ||
    walk[0] ||
    tree.root;
  useEffect(() => {
    if (!asked) {
      fill(placeOf(pick));
    }
  }, [asked, pick]);
  useLayoutEffect(() => {
    stood.current = { at, tree, pick, mark: u.change.get(change ?? "") };
    if (r !== at) {
      fill(r);
    }
  });

  // What's read beside it, node by node, and every change in it once, as the keys walk them
  const reads = useMemo<Read[]>(() => {
    const through = (list: Item[]) =>
      list.filter(
        (it) =>
          it.key === change ||
          !hides(it.f, m.has(u.change.get(it.key) ?? ""), gen, it.i)
      );
    const read = (o: One, list: Item[]): Read => {
      const items = through(list);
      return { o, items, off: list.length - items.length };
    };
    if (wide.value) {
      return [
        read(pick, changesFor("all", review, undefined, undefined, undefined)),
      ];
    }
    const seen = new Set<string>();
    return covers(pick, shut(pick)).map((o) =>
      read(
        o,
        itemsOf(o, review).filter((x) => !seen.has(x.key) && seen.add(x.key))
      )
    );
  }, [pick, rows, review, wide.value, hidden.value, gen, change, m]);
  const cards = reads.flatMap((x) => cardsOf(x.items).map((c) => c.its));
  const items = cards.flat();
  const item = items.find((x) => x.key === change);
  const cardOf = (it: Item) => cards.find((c) => c.includes(it)) ?? [it];

  useEffect(() => () => void (wide.value = false), []);

  const panes = useRef<HTMLDivElement>(null);
  const treeBox = useRef<HTMLDivElement>(null);
  const read = useRef<HTMLElement>(null);
  useWidth(read);
  // On a phone, one of the two at a time
  const [phone, setPhone] = useState<"tree" | "read">(
    r.file === undefined ? "tree" : "read"
  );
  // Where the keys are; after a key, that side says so (the stylesheet, .keyed)
  const side = useRef<"node" | "change">("node");
  const toSide = (v: "node" | "change") => {
    side.current = v;
    panes.current?.setAttribute("data-keys", v);
  };
  // The change each node was left at, for D to go back to; the card a check just marked, to keep in sight; and, going on from among the
  // changes, the next node opened at its first change left
  const were = useRef(new Map<string, string>());
  const acted = useRef<string>(undefined);
  const into = useRef(false);
  // A press that waits for its second, and the word that a lone one didn't do it
  const last = useRef<{ what: string; at: number }>(undefined);
  const lone = useRef<ReturnType<typeof setTimeout>>(undefined);

  const treeRow = () =>
    treeBox.current?.querySelector(`[data-key="${CSS.escape(pick.key)}"]`);
  // A pick comes into view once, as its row is there: folding and unfolding after it moves nothing
  const coming = useRef(true);
  useLayoutEffect(() => {
    coming.current = true;
    uncover(pick);
  }, [pick.key]);
  // All of the tree unfolded or folded back, the row picked, else the first in view, stays where it was on screen
  const held = useRef<{ key: string; top: number }>(undefined);
  useLayoutEffect(() => {
    const at = held.current;
    held.current = undefined;
    const row =
      at &&
      treeBox.current?.querySelector(`[data-key="${CSS.escape(at.key)}"]`);
    if (row) {
      treeBox.current!.parentElement!.scrollTop +=
        (row.getBoundingClientRect().top - at.top) / zoomOf();
    }
    if (coming.current && treeRow()) {
      coming.current = false;
      reveal(treeRow(), false);
    }
  }, [pick.key, rows]);
  const unfoldAll = () => {
    const pane = treeBox.current?.parentElement?.getBoundingClientRect();
    const seen = [
      ...(treeBox.current?.querySelectorAll<HTMLElement>(
        ".onerow:not(.top, .same)"
      ) ?? []),
    ].filter((x) => {
      const r = x.getBoundingClientRect();
      return pane && r.top >= pane.top + 40 && r.bottom <= pane.bottom;
    });
    const row = seen.find((x) => x.dataset.key === pick.key) ?? seen[0];
    held.current = row && {
      key: row.dataset.key!,
      top: row.getBoundingClientRect().top,
    };
    setAll(!all);
    setFolds(all ? new Map(shows(pick).map((k) => [k, true])) : new Map());
  };
  useLayoutEffect(() => {
    if (read.current) {
      unreveal(read.current);
      read.current.scrollTop = 0;
    }
  }, [pick.key, wide.value]);
  const cardEl = (key?: string) =>
    key === undefined ? undefined : hunkIn(read.current, key)?.closest(".chg");
  useLayoutEffect(() => {
    if (change) {
      toSide("change");
    }
    const marked = cardEl(acted.current);
    const quiet = pressed();
    acted.current = undefined;
    if (!quiet && change && r === at) {
      revealCard(cardEl(change), marked, change);
    }
  }, [change]);

  const pickNode = (o: One) => {
    toSide("node");
    wide.value = false;
    patch({ ...placeOf(o), file: undefined, hunk: undefined });
  };
  const pickChange = (it: Item) => {
    toSide("change");
    patch({ ...placeOf(pick), file: it.f.path, hunk: it.i });
  };
  const inside = (list: readonly Item[]) =>
    list.find((x) => !marks.value.has(u.change.get(x.key) ?? "")) ?? list[0];
  useLayoutEffect(() => {
    if (into.current) {
      into.current = false;
      const to = inside(items);
      if (to) {
        pickChange(to);
      }
    }
  }, [pick]);
  /** The next node with something left to review, from one on and around; none once all is. */
  const onward = (from: One, but: readonly string[] = []) => {
    const i = walk.indexOf(from);
    return [...walk.slice(i + 1), ...walk.slice(0, Math.max(0, i))].find((o) =>
      o.own.some((k) => !marks.value.has(k) && !but.includes(k))
    );
  };
  const goOn = (from: One) => {
    const to = onward(from);
    if (to) {
      pickNode(to);
    }
  };
  // A check marks what's shown beside the tree with its row picked: the node, or, folded or a heading alone, all under it. Space only marks
  // and Ctrl and Space only unmarks (`to`), so no key unmarks by a slip
  const checkNode = (o: One, to?: boolean, whole = shut(o)) => {
    const keys = marksOf(covers(o, whole));
    if (!keys.length) {
      return;
    }
    const done = keys.every((k) => marks.value.has(k));
    const on = to ?? !done;
    if (on ? done : !keys.some((k) => marks.value.has(k))) {
      return said(on);
    }
    check(keys, on, u, titles, o.group ? "code" : "tree", true);
    return on;
  };
  /**
   * The words of the nodes shown whose code is all read once `keys` are: they're read over it, so its last card marks them too, or a node
   * read whole a card at a time would stay open for words no card checks.
   */
  const wordsWith = (keys: readonly string[]) =>
    wide.value
      ? []
      : covers(pick, shut(pick)).flatMap((o) => {
          const code = itemsOf(o, review).flatMap(
            (x) => u.change.get(x.key) ?? []
          );
          return code.length &&
            code.every((k) => keys.includes(k) || marks.value.has(k))
            ? o.own.filter((k) => !code.includes(k))
            : [];
        });
  const checkCard = (it: Item, to?: boolean) => {
    const card = cardOf(it);
    const keys = card.flatMap((x) => u.change.get(x.key) ?? []);
    const has = (k: string) => marks.value.has(k);
    const on = to ?? !keys.every(has);
    if (on ? keys.every(has) : !keys.some(has)) {
      return said(on);
    }
    check(
      [...keys, ...(on ? wordsWith(keys) : [])],
      on,
      u,
      titles,
      "code",
      true
    );
    if (!on) {
      return;
    }
    const i = items.indexOf(card.at(-1)!);
    const to2 = [...items.slice(i + 1), ...items.slice(0, i)].find(
      (x) => !card.includes(x) && !has(u.change.get(x.key) ?? "")
    );
    if (to2) {
      // The card it marked stays in sight above the next, unless the next is back up the list
      if (items.indexOf(to2) > i) {
        acted.current = it.key;
      }
      pickChange(to2);
    } else if (!wide.value) {
      if (walk.some(left)) {
        toast(
          `All of this node is reviewed: ${keyName("act")} again goes on`,
          "edge"
        );
      } else {
        allRead();
      }
    }
  };

  // F, anywhere, adds what's picked to the review session; the arrows scroll what's read, whichever side the keys are on
  // With the draw, not after it: a key right behind another acts on what that one picked
  useLayoutEffect(() => {
    here.note = () => {
      const part = partsOf(pick)[0];
      const h = item && item.i >= 0 ? item.f.hunks[item.i] : undefined;
      if (side.current === "change" && item) {
        // A card of several changes is its file
        writeNote(
          cardOf(item).length > 1
            ? { file: item.f.path }
            : { file: item.f.path, lines: span(h) }
        );
      } else {
        // Code no node explains is its file, where it's one
        const files = [...new Set(items.map((x) => x.f.path))];
        writeNote(
          part
            ? {
                doc: part.v.doc.path,
                node: part.v.m.names.get(part.id) ?? part.id,
              }
            : files.length === 1
              ? { file: files[0]! }
              : undefined
        );
      }
    };
    // The message open over the code, by its key, before it
    here.read = () => document.querySelector(".rmsg:focus") ?? read.current;
    return () => void ((here.note = undefined), (here.read = undefined));
  });
  // The card heading the pane: the change the keys start from when none is picked
  const inView = () => {
    const box = read.current;
    if (!box) {
      return;
    }
    const top = box.getBoundingClientRect().top;
    const card = [...box.querySelectorAll<HTMLElement>(".chg[data-hunk]")].find(
      (c) => c.getBoundingClientRect().bottom > top + 1
    );
    return card && items.find((x) => x.key === card.dataset.hunk);
  };
  // At the first change or the last: what's picked blinks, and it says where to go from there; before the first, the node's words again
  const atEnd = (down: boolean, el: Element | null | undefined) => {
    flash(el, "edge");
    if (!down) {
      read.current?.scrollTo({ top: 0 });
    }
    toast(
      down
        ? `The last change here: ${keyName("nextNode")} goes to the next node`
        : `The first change here: ${keyName("out")} goes back to the tree`,
      "edge"
    );
  };
  // Alt and the wheel, or Alt and W or S: the next change or the one before, into the next card or the one before as a file runs out
  const jump = (down: boolean) => {
    if (!read.current) {
      return;
    }
    pressed();
    acted.current = undefined;
    const to = wheelStop(read.current, cards, change, down);
    if (!to) {
      atEnd(down, cardEl(change));
    } else if (to.key === change) {
      revealCard(cardEl(change), undefined, change);
    } else {
      pickChange(to);
    }
  };
  useAltWheel(read, jump);
  /** The node after one in the walk or before it, from one it leaves out too: a heading, a node the change leaves alone. */
  const beside = (from: One, down: boolean) => {
    const i = walk.indexOf(from);
    if (i !== -1) {
      return walk[i + (down ? 1 : -1)];
    }
    const way = (o: One): number[] =>
      o.up ? [...way(o.up), o.up.kids.indexOf(o)] : [];
    const at = way(from);
    const after = (o: One) => {
      const to = way(o);
      const k = to.findIndex((x, j) => x !== at[j]);
      return k !== -1 && (at[k] === undefined || to[k]! > at[k]);
    };
    return down ? walk.find(after) : walk.findLast((o) => !after(o));
  };
  const step = (down: boolean, keep: boolean) => {
    const to = beside(pick, down);
    if (to) {
      into.current = keep;
      return pickNode(to);
    }
    flash(treeRow(), "edge");
    toast(
      down ? "The last node of the change" : "The change's first node",
      "edge"
    );
  };
  useLayoutEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (inField(e) || covered()) {
        return;
      }
      // Space and Enter on a control the keys focused are the control's; after a click they're the pick's
      const control = controlOf(e.target, document.documentElement);
      const k = which(e, [
        "up",
        "down",
        "out",
        "in",
        "prevFlow",
        "nextFlow",
        "split",
        "space",
        "close",
        "filter",
        "uncheck",
        "fold",
        "sinceWhole",
        "moreUp",
        "moreDown",
        "jumpUp",
        "jumpDown",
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
      // What a key picks comes into view, whatever a press picked before it; a press only counts twice with no key between
      pressed();
      acted.current = undefined;
      const was = last.current;
      last.current = undefined;
      clearTimeout(lone.current);
      const at =
        side.current === "change" || wide.value
          ? (item ?? inView())
          : undefined;
      const card = () => at && cardEl(at.key);
      if (k === "up" || k === "down") {
        const down = k === "down";
        if (at) {
          // A card at a time, a folded one too, never past the ends: the keys never take you out of the node you're in
          const i = cards.findIndex((c) => c.includes(at));
          const j = item ? stepTo(cards.length, i, down) : i;
          const to = j === undefined ? undefined : cards[j]?.[0];
          if (to) {
            pickChange(to);
          } else {
            atEnd(down, card());
          }
        } else {
          step(down, false);
        }
      } else if (k === "in") {
        const to =
          items.find((x) => x.key === were.current.get(pick.key)) ??
          inside(items);
        if (to && !item) {
          pickChange(to);
        }
      } else if (k === "out" || k === "close") {
        // Out of the changes to the tree, where D goes back in; in the tree, to the node above
        if (at || item) {
          if (item) {
            were.current.set(pick.key, item.key);
          }
          pickNode(pick);
          reveal(treeRow(), false);
        } else if (k === "out" && pick.up) {
          pickNode(pick.up);
        } else {
          return;
        }
      } else if (k === "act" || k === "uncheck") {
        // What it marks comes into view first, lit when it was out of sight
        const el = at ? card() : treeRow();
        if (reveal(el, false)) {
          flash(el);
        }
        // On, among its changes when you were among these; all of it read, what's left is the verdict
        const on = () => {
          if (walk.some(left)) {
            into.current = !!at;
            goOn(pick);
          } else {
            allRead();
          }
        };
        const keys = at
          ? items.map((x) => u.change.get(x.key) ?? "")
          : marksOf(covers(pick, shut(pick)));
        // All of it reviewed already, Space goes on to the next with something left
        if (
          k === "act" &&
          !wide.value &&
          keys.every((x) => marks.value.has(x))
        ) {
          on();
        } else if (at) {
          if (!item) {
            pickChange(at);
          }
          checkCard(at, k === "act");
        } else if (checkNode(pick, k === "act")) {
          on();
        }
      } else if (k === "markNode" || k === "unmarkNode") {
        // Twice, the node and all under it, from the tree or among its changes. Once, it says so
        const on = k === "markNode";
        const what = `${k}:${pick.key}`;
        if (e.repeat || !twice(was, what, e.timeStamp)) {
          last.current = { what, at: e.timeStamp };
          lone.current = setTimeout(
            () =>
              toast(
                `${keyName(k)} twice marks the node and all under it ${on ? "reviewed" : "not reviewed"}`
              ),
            450
          );
        } else {
          checkNode(pick, on, true);
          flash(treeRow());
        }
      } else if (k === "nextNode" || k === "prevNode") {
        step(k === "nextNode", !!at);
      } else if (k === "prevFlow" || k === "nextFlow") {
        const docOf = (o: One) => placeOf(o).doc;
        const flows = walk.filter(
          (o, i) => !i || docOf(walk[i - 1]!) !== docOf(o)
        );
        const i = flows.findIndex((o) => docOf(o) === docOf(pick));
        const n = flows.length;
        const to =
          flows[(i + (k === "nextFlow" ? 1 : i === -1 ? n : n - 1)) % n];
        if (to) {
          pickNode(to);
        }
      } else if (k === "fold") {
        const el = card();
        if (el) {
          el.querySelector<HTMLElement>(":scope > .ch")?.click();
          requestAnimationFrame(() => reveal(el, false, true));
        } else if (pick.kids.length) {
          const row = rowOf(pick);
          acts.fold(pick.key, !(row && "one" in row && row.open));
        }
      } else if (k === "sinceWhole") {
        flipSince(card());
      } else if (k === "moreUp" || k === "moreDown") {
        openMore(card() ?? cardEl(inView()?.key), read.current, k === "moreUp");
      } else if (k === "jumpUp" || k === "jumpDown") {
        jump(k === "jumpDown");
      } else if (k === "filter") {
        pressKey(k, document);
      } else if (k === "split") {
        // As the card's button: only a card with old and new lines both turns
        const parts = item ? cardOf(item).filter((x) => x.i >= 0) : [];
        const hs = parts.map((x) => x.f.hunks[x.i]!);
        if (hs.some(twoSided)) {
          const on = !parts.some((x, j) => sideOf(x.key, hs[j]!));
          sides.value = new Map([
            ...sides.value,
            ...parts.map((x) => [x.key, on] as const),
          ]);
        }
      } else {
        flip("space");
        toast(
          hidden.value.includes("space")
            ? "Whitespace-only changes hidden"
            : "Whitespace changes shown"
        );
      }
      e.preventDefault();
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  });

  const acts = {
    pick: (o: One) => {
      pickNode(o);
      setPhone("read");
    },
    fold: (key: string, open: boolean) =>
      setFolds((f) => new Map(f).set(key, open)),
    check: (o: One) => void checkNode(o),
  };
  const mine = marksOf(covers(pick, shut(pick)));
  const done = mine.length > 0 && mine.every((k) => m.has(k));
  // Where its button leads: the next with something left once this one is read
  const next = onward(pick, mine);
  const lit = partsOf(pick);
  const alone = reads.length === 1 && (reads[0]!.o === pick || wide.value);
  const cardsIn = ({ o, items: list, off }: Read) => (
    <>
      {list.length > 0 && (
        <div class="chglist">
          {cardsOf(list).map(({ its, lead }) => (
            <ChangeCard
              key={its[0]!.key}
              its={its}
              review={review}
              u={u}
              sel={its.some((x) => x.key === change)}
              lead={lead}
              parts={wide.value ? undefined : partsOf(o)}
              onPick={() =>
                pickChange(its.find((x) => x.key === change) ?? its[0]!)
              }
              onCheck={() => checkCard(its[0]!)}
            />
          ))}
        </div>
      )}
      {off > 0 && (
        <p class="hid">
          {plural(off, "change")} hidden by the filter.{" "}
          <button
            type="button"
            class="linkish"
            onClick={() => (hidden.value = [])}
          >
            Show
          </button>
        </p>
      )}
    </>
  );
  const wordsOf = (o: One, has: boolean) =>
    o.group ? (
      <div class="says prose">
        {o.group.title !== MISSING && <p>{o.group.why}</p>}
        {o.group.files.some((x) => x.why) && (
          <ul>
            {o.group.files.map((x) => (
              <li key={x.path}>
                {x.path.split("/").pop()}: {x.why}
              </li>
            ))}
          </ul>
        )}
      </div>
    ) : (
      <NodeWords says={o} has={has} />
    );
  return (
    <div
      ref={panes}
      class="onepanes"
      data-phone={phone}
      data-keys={side.current}
    >
      <section class="pane flowpane" aria-label="The tree">
        <Tree
          rows={rows}
          sel={wide.value ? undefined : pick}
          review={review}
          calls={calls}
          acts={acts}
          all={all}
          onAll={unfoldAll}
          box={treeBox}
        />
      </section>
      <SideLine name="one" keys />
      <section
        class="pane chgpane"
        ref={read}
        aria-label="The node picked"
        // Pressed or scrolled, what you read is where you are: W and S walk its changes, never the nodes
        onPointerDown={() => void toSide("change")}
        onWheel={() => void toSide("change")}
      >
        <button type="button" class="totree" onClick={() => setPhone("tree")}>
          <ArrowLeft size={14} /> Tree
        </button>
        <article
          class="oneread"
          key={wide.value ? "all" : pick.key}
          data-at={
            lit[0] &&
            JSON.stringify({
              doc: lit[0].v.doc.path,
              node: lit[0].v.m.names.get(lit[0].id) ?? lit[0].id,
            })
          }
        >
          <h2 class={!wide.value && pick.kind === "del" ? "k-del" : ""}>
            {wide.value ? "Every change, file by file" : pick.name}
            {!wide.value && <How o={pick} />}
          </h2>
          {!wide.value &&
            wordsOf(pick, alone && itemsOf(pick, review).length > 0)}
          {alone
            ? cardsIn(reads[0]!)
            : reads.map((x) =>
                x.o === pick ? (
                  <div key={x.o.key}>{cardsIn(x)}</div>
                ) : (
                  <section class="onepart" key={x.o.key}>
                    <h3 class={x.o.kind === "del" ? "k-del" : ""}>
                      {x.o.name}
                      <How o={x.o} />
                    </h3>
                    {wordsOf(x.o, x.items.length + x.off > 0)}
                    {cardsIn(x)}
                  </section>
                )
              )}
          {!review.files.length && !views.length && (
            <Empty icon={<FileIcon />} title="Nothing changed here" />
          )}
          {!wide.value && mine.length > 0 && (next || !done) && (
            <div class="onenext">
              <button
                type="button"
                class={`btn ${done ? "ghost" : "primary"}`}
                {...tip(
                  done
                    ? "On to the next with something left"
                    : "Mark this reviewed and go on",
                  "act"
                )}
                onClick={() => {
                  if (!done) {
                    checkNode(pick, true);
                  }
                  goOn(pick);
                }}
              >
                {!done && <Check size={14} />}
                {done ? "Next" : next ? "Reviewed, next" : "Reviewed"}
              </button>
              {next && <span class="faint">{next.name}</span>}
            </div>
          )}
          {/* After words of its own, so a second press where the button was judges nothing */}
          {end && (
            <div class="onenext">
              <span class="faint">All of it is reviewed</span>
              {end}
            </div>
          )}
        </article>
      </section>
    </div>
  );
}

/**
 * The route, in the change read again since `was`: the node and the change picked where they are now, each the one it was; the change
 * gone, another of its file that the node explains, else none.
 */
function stayedAt(
  at: Route,
  tree: OneTree,
  review: Review,
  u: Units,
  was: { at: Route; tree: OneTree; pick: One; mark?: string } | undefined
): Route {
  if (!was || was.at !== at || was.tree === tree || at.doc === undefined) {
    return at;
  }
  // Reworded, it's no longer that name: the one in its place is it
  const same = sameIn(tree, was.pick) ?? tree.at(at.doc, at.node);
  if (!same) {
    return at;
  }
  const { doc, node } = placeOf(same);
  const { file } = at;
  const its = changesFor("file", review, undefined, undefined, file).filter(
    (x) => u.change.get(x.key) === was.mark
  );
  const to =
    at.hunk === undefined
      ? undefined
      : (its.find((x) => x.i === at.hunk) ??
        its[0] ??
        covers(same, true)
          .flatMap((o) => itemsOf(o, review))
          .find((x) => x.f.path === file));
  return doc === at.doc && node === at.node && to?.i === at.hunk
    ? at
    : { ...at, doc, node, hunk: to?.i, file: to && file };
}

/** What the change did to a node, in a word, where its marked words don't say it: new, removed, or moved. */
const How = ({ o }: { o: One }) =>
  o.kind === "add" ? (
    <span class="onesaid add">new</span>
  ) : o.kind === "del" ? (
    <span class="onesaid del">removed</span>
  ) : o.from ? (
    <span class="onesaid">moved from {o.from}</span>
  ) : null;
