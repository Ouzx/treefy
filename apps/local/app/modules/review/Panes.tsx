import { revOf } from "@treefy/core";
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
import { follow } from "../../shared/camera";
import type { DocView } from "../../shared/derive";
import { hk } from "../../shared/derive";
import { sideOf, sides, twoSided, useWidth } from "../../shared/Hunk";
import { ArrowLeft, FileIcon } from "../../shared/icons";
import {
  controlOf,
  doubled,
  stillDown,
  inField,
  keyName,
  twice,
  which,
} from "../../shared/keys";
import { span } from "../../shared/marks";
import type { Units } from "../../shared/marks";
import { covered } from "../../shared/Modal";
import { flip, hidden, hides } from "../../shared/NoiseMenu";
import { around, onward, useLeft } from "../../shared/onward";
import { excusedIn } from "../../shared/prs";
import { flash, reveal, revealCard } from "../../shared/scroll";
import { SideLine } from "../../shared/SideLine";
import { pressKey } from "../../shared/Tip";
import { store as places, zoomOf } from "../../shared/util";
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
  settings,
  toast,
  writeNote,
} from "../../store";
import type { Route } from "../../store";
import { findOpen } from "../find/FindBar";
import { byTab } from "../shell/pages";
import { cardsOf, changesFor } from "./cards";
import type { Item } from "./cards";
import { pressed } from "./ChangeCard";
import {
  beside,
  covers,
  folded,
  itemsOf,
  marksOf,
  oneTree,
  pageOf,
  partsOf,
  placeOf,
  rowsOf,
  sameIn,
  shows,
  wayRead,
} from "./one";
import type { One, OneTree } from "./one";
import { Page } from "./Page";
import type { PageApi, Spot } from "./Page";
import { textRead } from "./PrText";
import { allRead, check, hunkIn, openMore, said, titlesOf } from "./Review";
import { flipSince } from "./since";
import type { News, SinceSwitch } from "./since";
import { Tree } from "./Tree";
import { useAltWheel, wheelStop } from "./wheel";

/** How long a scroll rests before the address says what's read, in milliseconds: a step a scroll would be more than the browser takes. */
const REST = 160;

/** Where a change's page was left: what was picked, by its address and by its name, the revision read, and the place on the page. */
interface Left {
  pick: Pick<Route, "doc" | "node" | "file" | "hunk">;
  key: string;
  rev: string;
  spot: Spot;
}
const LEFT = "treefy:read";
/** How many changes' places are kept, the ones left last. */
const KEPT = 80;
/** Where each change's page was left, in this browser: there again as you come back to it, in an hour or in a week. */
const left = {
  all: () => places.get<[string, Left][]>(LEFT, []),
  get: (change: string) => left.all().find(([c]) => c === change)?.[1],
  set: (change: string, at: Left) =>
    places.set(
      LEFT,
      [...left.all().filter(([c]) => c !== change), [change, at]].slice(-KEPT)
    ),
};
const pickIn = ({ doc, node, file, hunk }: Route) => ({
  doc,
  node,
  file,
  hunk,
});
const samePick = (a: Left["pick"], b: Route) =>
  JSON.stringify(a) === JSON.stringify(pickIn(b));
/** Whether an address names a place in the change, not the change alone. */
const asks = (r: Route) => r.doc !== undefined || r.file !== undefined;

/**
 * The one tree and the page beside it (ADR-153, ADR-158): the tree is the page's map. A node picked, by a press, a key or an address, is
 * brought to the page's top; the page scrolled by hand picks the node read. One pick, whichever side made it: what Space marks, F notes
 * and the address names. W and S walk the nodes with something to review; D goes among the page's cards, where they walk the page, a
 * title or a card at a time, and A goes back to the tree, or, in the tree, to the node above.
 */
export function Panes({
  review,
  views,
  u,
  since,
  news,
  gen,
  end,
  children,
}: {
  review: Review;
  views: DocView[];
  u: Units;
  /** The header's switch, and what the page holds while it's on. */
  since?: SinceSwitch;
  news?: News;
  /** Whether a path is a generated file's, for the filter. */
  gen: (path: string) => boolean;
  /** Where the reading ends: the verdict. */
  end: ComponentChildren;
  /** What's held in the page's corner. */
  children: ComponentChildren;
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
    () =>
      oneTree(p.catalog, review, views, u, excused, name.value, calls, news),
    [p.catalog, review, views, u, excused, calls, news]
  );
  const titles = useMemo(() => titlesOf(p.catalog, review), [p, review]);
  const { order: walk } = tree;
  const api = useRef<PageApi>(null);

  // The change read again, as its agent commits, may have put a node or a change before the ones you're on: those stay the ones you're on
  const stood = useRef<Stood>(undefined);
  const again = stood.current !== undefined && stood.current.tree !== tree;
  // The header's switch turned: what's in sight, for the page to stay on it, asked while it's still as it was
  const turned = useRef<Spot[]>(undefined);
  if (again && Boolean(stood.current?.news) !== Boolean(news)) {
    turned.current ??= api.current?.sight();
  }
  // It opens where you left it, unless the address names another place; the first time, at its top
  const kept = `${name.value} ${at.entry} ${at.commits ?? ""}`;
  const rev = useMemo(() => revOf(review), [review]);
  const [open] = useState((): Partial<Left> | undefined => {
    const was = left.get(kept);
    if (!was || (asks(at) && !samePick(was.pick, at))) {
      return undefined;
    }
    // Moved by its agent since, the node by its name, wherever that is now
    const o =
      was.rev === rev
        ? tree.at(was.pick.doc ?? "", was.pick.node)
        : sameIn(tree, was.key);
    if (!o) {
      return undefined;
    }
    const { file, hunk } = was.pick;
    const card = file === undefined ? undefined : u.change.get(hk(file, hunk!));
    // Where you read is old to you by now: the nearest that isn't, or its node without that card
    const to = news && isOld(o) ? nearest(tree, o) : o;
    return to !== o || was.rev !== rev || news?.old.has(card ?? "")
      ? { pick: { ...pickIn({} as Route), ...(to && placeOf(to)) } }
      : was;
  });
  const r = useMemo(() => {
    const was = stood.current;
    if (was && !asks(at)) {
      return { ...at, ...placeOf(was.pick) };
    }
    return !was && open?.pick
      ? { ...at, ...open.pick }
      : stayedAt(at, tree, review, u, news, was);
  }, [at, tree, review, u]);
  const unread = (o: One) => o.own.some((k) => !marks.value.has(k));

  // The node picked: the one a scroll of yours reads, till the address has it; else the address's, or the one its change is read under;
  // opened with neither, the first
  const [eye, setEye] = useState<{
    at: Route;
    tree: OneTree;
    pick: One;
    it?: Item;
  }>();
  const reads = eye?.at === at && eye.tree === tree ? eye : undefined;
  const change = reads
    ? reads.it?.key
    : r.file !== undefined && r.hunk !== undefined
      ? hk(r.file, r.hunk)
      : undefined;
  const asked = r.doc === undefined ? undefined : tree.at(r.doc, r.node);
  const pick =
    reads?.pick ??
    ((change && tree.home(change)) || asked || walk[0] || tree.root);
  useEffect(() => {
    if (!asked && !again) {
      fill(placeOf(pick));
    }
  }, [asked, pick]);
  useLayoutEffect(() => {
    stood.current = { at, tree, news, pick, mark: u.change.get(change ?? "") };
    if (r !== at) {
      fill(r);
    }
  });
  // Cleared as the next node read is drawn, not after its paint: in a slow frame the last one's came first, and the pick stepped back
  useLayoutEffect(() => {
    if (!reads) {
      return;
    }
    const { it } = reads;
    const t = setTimeout(
      () => fill({ ...placeOf(reads.pick), file: it?.f.path, hunk: it?.i }),
      REST
    );
    return () => clearTimeout(t);
  }, [reads]);

  // What's folded and unfolded by hand; all of it unfolded at once, and back. The page folds with the tree
  const [folds, setFolds] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [all, setAll] = useState(false);
  const rows = useMemo(() => rowsOf(tree.root, folds, all), [tree, folds, all]);
  const rowOf = (o: One) => rows.find((x) => x.key === o.key);
  const shut = (o: One) => {
    const row = rowOf(o);
    return !!row && folded(row);
  };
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

  // The page: what the change leaves alone is on it from when it's picked, for the visit
  const [looked, setLooked] = useState<ReadonlySet<string>>(new Set());
  const askedFor = useMemo(
    () =>
      pick.own.length || looked.has(pick.key) || !walk.length
        ? looked
        : new Set([...looked, pick.key]),
    [looked, pick]
  );
  useEffect(() => setLooked(askedFor), [askedFor]);
  const hiding = hidden.value;
  const page = useMemo(
    () =>
      pageOf(
        rows,
        review,
        askedFor,
        (it) =>
          it.key === change ||
          !hides(it.f, marks.value.has(u.change.get(it.key) ?? ""), gen, it.i),
        (it) => !!news?.old.has(u.change.get(it.key) ?? "")
      ),
    // With nothing hidden, neither a mark nor the pick changes what's on it
    [
      rows,
      review,
      askedFor,
      gen,
      hiding,
      ...(hiding.length ? [m, change] : [undefined, undefined]),
    ]
  );
  /** The piece of the page the pick is read in: a case's is its algorithm's. */
  const mine = page.find(
    (x) => x.o === pick || x.cases.some((c) => c.o === pick)
  );
  const item = mine?.items.find((x) => x.key === change);
  // By its key: a card drawn before the page last changed holds its own copies
  const cardOf = (it: Item, of = mine?.code ?? []) =>
    cardsOf(of).find((c) => c.its.some((x) => x.key === it.key))?.its ?? [it];
  const marked = useMemo(() => covers(pick, shut(pick)), [pick, rows]);

  const panes = useRef<HTMLDivElement>(null);
  const treeBox = useRef<HTMLDivElement>(null);
  const read = useRef<HTMLElement>(null);
  useWidth(read);
  // On a phone, one of the two at a time
  const [phone, setPhone] = useState<"tree" | "read">(
    r.file === undefined ? "tree" : "read"
  );
  // Where the keys are; after a key, that side says so (the stylesheet, .keyed)
  const side = useRef<"node" | "change">(
    change === undefined ? "node" : "change"
  );
  const toSide = (v: "node" | "change") => {
    side.current = v;
    panes.current?.setAttribute("data-keys", v);
  };
  // The change each node was left at, for D to go back to, and the card a check just marked, to keep in sight over the next
  const were = useRef(new Map<string, string>());
  const acted = useRef<string>(undefined);
  // A press that waits for its second, and the word that a lone one didn't do it
  const last = useRef<{ what: string; at: number }>(undefined);
  const lone = useRef<ReturnType<typeof setTimeout>>(undefined);

  // The tree goes with the pick, whichever side made it, once its row is there: folding and unfolding after it moves nothing
  const treeRow = () =>
    treeBox.current?.querySelector<HTMLElement>(
      `[data-key="${CSS.escape(pick.key)}"]`
    );
  const coming = useRef(true);
  useLayoutEffect(() => {
    coming.current = true;
    uncover(pick);
  }, [pick.key, phone]);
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
      follow(treeRow());
    }
  }, [pick.key, rows, phone]);
  const unfoldAll = () => {
    const pane = treeBox.current!.parentElement!.getBoundingClientRect();
    const inView = (x?: HTMLElement | null) => {
      const r = x?.getBoundingClientRect();
      return x && r && r.top >= pane.top + 40 && r.bottom <= pane.bottom
        ? x
        : undefined;
    };
    let row = inView(treeRow());
    // Looked for where it would be: asking every row where it is lays out all those out of sight (one.ts#stretches)
    for (let y = pane.top + 48; !row && y < pane.bottom; y += 16) {
      row = inView(
        document
          .elementFromPoint(pane.left + pane.width / 2, y)
          ?.closest<HTMLElement>(".flowpane .onerow:not(.top, .same)")
      );
    }
    held.current = row && {
      key: row.dataset.key!,
      top: row.getBoundingClientRect().top,
    };
    setAll(!all);
    setFolds(all ? new Map(shows(pick).map((k) => [k, true])) : new Map());
  };

  // The page goes to the pick, wherever it was made: but not to one made on the page itself, by a scroll or a press, which is where it
  // is; nor as your agent's commit is read, which leaves you where you read
  const [go, setGo] = useState(0);
  const quiet = useRef(false);
  const due = useRef<"open" | "cut" | "go" | undefined>("open");
  useLayoutEffect(() => {
    const still = [quiet.current, pressed()].some(Boolean);
    quiet.current = false;
    if (due.current !== "open") {
      due.current = still || again ? undefined : "go";
    }
    if (again && !asked) {
      // What was read is gone: what stands there now is read
      api.current?.look();
    }
  }, [pick.key, change, go]);
  // A phone's page is there again as it's shown
  useLayoutEffect(() => {
    if (due.current !== "open") {
      due.current = "cut";
    }
  }, [phone]);
  // Asked for by a note's place, the find or an address, a change that's out of the page has all of it back
  const away =
    !!news && !reads && !item && news.old.has(u.change.get(change ?? "") ?? "");
  /** The change it had as its tab brought it back, not one asked for. */
  const [byIt] = useState(() => (byTab(route.peek()) ? change : undefined));
  const back = useRef(false);
  useEffect(() => {
    // Come back to by its tab, the place it had gives way to what's new
    if (away && change === byIt) {
      fill({
        doc: undefined,
        node: undefined,
        file: undefined,
        hunk: undefined,
      });
    } else if (away) {
      back.current = true;
      since?.flip();
    }
  }, [away]);
  useLayoutEffect(() => {
    const spots = turned.current;
    turned.current = undefined;
    if (!spots) {
      return;
    }
    if (back.current || !api.current?.keep(spots)) {
      due.current = "cut";
    }
    back.current = false;
  });
  const cardEl = (key?: string) =>
    key === undefined ? undefined : hunkIn(read.current, key)?.closest(".chg");
  useLayoutEffect(() => {
    if (change !== undefined) {
      toSide("change");
    }
  }, [change]);
  useLayoutEffect(() => {
    const how = due.current;
    if (!(how && api.current && read.current?.clientHeight)) {
      return;
    }
    const marked = cardEl(acted.current);
    if (how === "open" && open?.spot && api.current.back(open.spot)) {
      due.current = undefined;
    } else if (change !== undefined && item) {
      due.current = undefined;
      acted.current = undefined;
      const card = cardEl(change);
      const title = card?.closest(".blk")?.previousElementSibling;
      // A node's first card is read with its title over it, where both have the room
      if (
        !marked &&
        !card?.hasAttribute("data-reading") &&
        title?.matches(".blk:not(.code)") &&
        card!.getBoundingClientRect().bottom -
          title.getBoundingClientRect().top <=
          read.current.getBoundingClientRect().height
      ) {
        api.current.land(pick, how !== "go");
      } else {
        revealCard(card, marked, change, false, how !== "go");
      }
    } else if (api.current.land(pick, how !== "go")) {
      due.current = undefined;
    }
  });
  // Where it's left, once a scroll rests and as it goes
  const keep = useRef(() => {});
  keep.current = () => {
    const spot = api.current?.spot();
    if (spot) {
      left.set(kept, { pick: pickIn(r), key: pick.key, rev, spot });
    }
  };
  useLayoutEffect(() => {
    const pane = read.current!;
    let t: ReturnType<typeof setTimeout>;
    const on = () => {
      clearTimeout(t);
      t = setTimeout(() => keep.current(), REST * 2);
    };
    pane.addEventListener("scroll", on, { passive: true });
    return () => {
      clearTimeout(t);
      pane.removeEventListener("scroll", on);
    };
  }, []);

  /** Picks a node: the page goes to it, or, `there`, stays where it is. */
  const pickNode = (o: One, there = false) => {
    quiet.current = there;
    acted.current = undefined;
    patch({ ...placeOf(o), file: undefined, hunk: undefined });
    setGo((n) => n + 1);
  };
  const pickChange = (o: One, it: Item) => {
    toSide("change");
    patch({ ...placeOf(o), file: it.f.path, hunk: it.i });
    setGo((n) => n + 1);
  };
  const inside = (list: readonly Item[]) =>
    list.find((x) => !marks.value.has(u.change.get(x.key) ?? "")) ?? list[0];
  // The way you read, as the keys last went: a check goes on that way, and never back (ADR-171)
  const down = useRef(true);
  /** The nodes with something left around one, itself with what's behind you in it: a card of it you skipped. */
  const leftBy = (from: One) => {
    const i = walk.indexOf(from);
    const before = beside(walk, from, false, wayRead);
    const { above, below } = around(
      walk,
      i === -1 ? (before ? walk.indexOf(before) : -1) + 0.5 : i,
      unread
    );
    const its = unread(from) ? [from] : [];
    return down.current
      ? { above: [...above, ...its], below }
      : { above, below: [...its, ...below] };
  };
  /** To a node, at the first of its changes left when some of it is read. */
  const goLeft = (o: One) => {
    down.current = true;
    const its = page.find((x) => x.o === o)?.items ?? [];
    const it = its.find((x) => !marks.value.has(u.change.get(x.key) ?? ""));
    if (it && its[0] !== it) {
      pickChange(o, it);
    } else {
      pickNode(o);
    }
  };
  const behind = useLeft(`${pick.key} ${change ?? ""}`, leftBy, goLeft);
  /** On to what's left the way you read; with none there, it stays; with nothing left at all, to the verdict at the page's end. */
  const goOn = (from: One) => {
    const at = leftBy(from);
    const to = onward(at, down.current);
    if (to) {
      pickNode(to);
    } else if (at.above.length + at.below.length) {
      behind(from, down.current);
    } else {
      api.current?.end();
      allRead();
    }
  };
  /** A press's check: the page stays, and says what's left above once nothing is below. */
  const stays = (o: One, on: boolean | undefined) => {
    down.current = true;
    if (on && !leftBy(o).below.length) {
      behind(o);
    }
  };
  // A check marks the node, or, with its row folded or a heading, all under it. Space only marks and Ctrl and Space only unmarks (`to`),
  // so no key unmarks by a slip
  const checkNode = (o: One, to?: boolean, whole = shut(o)) => {
    const keys = marksOf(covers(o, whole));
    const done = keys.every((k) => marks.value.has(k));
    const on = to ?? !done;
    if (keys.length && (on ? done : !keys.some((k) => marks.value.has(k)))) {
      return void said(on);
    }
    return (
      keys.length > 0 &&
      check(keys, on, u, titles, o.group ? "code" : "tree", true) &&
      on
    );
  };
  /**
   * A node's words once all its code is read, `keys` with it: they're read over it, so its last card marks them too, or a node read whole a
   * card at a time would stay open for words no card checks.
   */
  const wordsWith = (o: One, keys: readonly string[]) => {
    const code = itemsOf(o, review).flatMap((x) => u.change.get(x.key) ?? []);
    return code.length &&
      code.every((k) => keys.includes(k) || marks.value.has(k))
      ? o.own.filter((k) => !code.includes(k))
      : [];
  };
  /** Marks a card, or not; whether it did mark it. */
  const checkCard = (o: One, card: readonly Item[], to?: boolean) => {
    const keys = card.flatMap((x) => u.change.get(x.key) ?? []);
    const has = (k: string) => marks.value.has(k);
    const on = to ?? !keys.every(has);
    if (on ? keys.every(has) : !keys.some(has)) {
      return void said(on);
    }
    const all = [...keys, ...(on ? wordsWith(o, keys) : [])];
    return check(all, on, u, titles, "code", true) && on;
  };

  /** What the keys walk among the cards: each node's title, then its cards. */
  const stops = () =>
    page.flatMap((x) =>
      x.bare
        ? []
        : [
            { o: x.o },
            ...x.cases.flatMap((c) => (c.o.touched ? [{ o: c.o }] : [])),
            ...cardsOf(x.items).map(({ its }) => ({ o: x.o, its })),
          ]
    ) as { o: One; its?: Item[] }[];
  // F, anywhere, adds what's picked to the review session; the arrows scroll what's read, whichever side the keys are on
  // With the draw, not after it: a key right behind another acts on what that one picked
  useLayoutEffect(() => {
    here.note = () => {
      const part = partsOf(pick)[0];
      const h = item && item.i >= 0 ? item.f.hunks[item.i] : undefined;
      if (item) {
        // A card of several changes is its file
        writeNote(
          cardOf(item).length > 1
            ? { file: item.f.path }
            : { file: item.f.path, lines: span(h) }
        );
      } else {
        // Code no node explains is its file, where it's one
        const files = [...new Set(mine?.items.map((x) => x.f.path))];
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
    here.read = () => textRead() ?? read.current;
    return () => void ((here.note = undefined), (here.read = undefined));
  });
  /** The page's end: its verdict brought into sight, or, there already, said. */
  const atEnd = (el: Element | null | undefined) => {
    if (!api.current?.end()) {
      flash(el, "edge");
      toast("The end of the change", "edge");
    }
  };
  // Alt and the wheel, or Alt and W or S: the next change or the one before, across the page's nodes
  const jump = (down: boolean) => {
    if (!(read.current && api.current)) {
      return;
    }
    const near = api.current.near();
    const to = wheelStop(
      read.current,
      near.map((x) => x.its),
      change,
      down,
      (k) => near[k]!.top
    );
    if (!to) {
      if (down) {
        atEnd(cardEl(change));
      } else {
        api.current.land(page[0]?.o ?? pick, false);
      }
    } else if (to.key === change) {
      revealCard(cardEl(change), undefined, change);
    } else {
      pickChange(page.find((x) => x.items.includes(to))!.o, to);
    }
  };
  useAltWheel(read, jump);
  const step = (down: boolean) => {
    const to = beside(walk, pick, down, wayRead);
    if (to) {
      pickNode(to);
    } else if (down) {
      atEnd(treeRow());
    } else {
      flash(treeRow(), "edge");
      toast("The change's first node", "edge");
    }
  };
  useLayoutEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (inField(e) || covered()) {
        return;
      }
      // Space and Enter on a control the keys focused are the control's; after a click they're the pick's
      const control = controlOf(e.target, document.documentElement);
      let k = which(e, [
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
      const among = side.current === "change";
      const card = () => (item ? cardEl(item.key) : undefined);
      if (k === "act" && settings.value.doubleSpace) {
        e.preventDefault();
        if (doubled(item?.key ?? pick.key, e, toast) === "wait") {
          return;
        }
        const all = item
          ? cardOf(item).flatMap((x) => u.change.get(x.key) ?? [])
          : marksOf(marked);
        if (all.length && all.every((x) => marks.value.has(x))) {
          k = "uncheck";
        }
      }
      const goes: Partial<Record<typeof k, boolean>> = {
        up: false,
        jumpUp: false,
        prevNode: false,
        prevFlow: false,
        down: true,
        jumpDown: true,
        nextNode: true,
        nextFlow: true,
      };
      down.current = goes[k] ?? down.current;
      if (k === "up" || k === "down") {
        const down = k === "down";
        if (among) {
          // Through the page, a title or a card at a time
          const all = stops();
          const i = all.findIndex(
            (x) =>
              x.o === pick &&
              (item ? x.its?.includes(item) : x.its === undefined)
          );
          const to = i === -1 ? undefined : all[i + (down ? 1 : -1)];
          if (to?.its) {
            pickChange(to.o, to.its[0]!);
          } else if (to) {
            pickNode(to.o);
          } else if (i === -1) {
            step(down);
          } else if (down) {
            atEnd(card() ?? treeRow());
          } else {
            step(false);
          }
        } else {
          step(down);
        }
      } else if (k === "in") {
        const its = mine?.items ?? [];
        const to =
          its.find((x) => x.key === were.current.get(pick.key)) ?? inside(its);
        if (item) {
          return;
        }
        toSide("change");
        if (to) {
          pickChange(pick, to);
        }
      } else if (k === "out" || k === "close") {
        // Out of the cards to the tree, where D goes back in, the page as it is; in the tree, to the node above
        if (among) {
          if (item) {
            were.current.set(pick.key, item.key);
          }
          toSide("node");
          pickNode(pick, true);
          follow(treeRow());
        } else if (k === "out" && pick.up) {
          pickNode(pick.up);
        } else {
          return;
        }
      } else if (k === "act" || k === "uncheck") {
        const on = k === "act";
        const its = item && cardOf(item);
        const mark = (its ?? []).flatMap((x) => u.change.get(x.key) ?? []);
        const all = its ? mark : marksOf(marked);
        if (on && all.every((x) => marks.value.has(x))) {
          // All of it reviewed already, on to the next with something left
          goOn(pick);
        } else if (its) {
          // What it marks comes into view first, lit when it was out of sight
          if (reveal(card(), false)) {
            flash(card());
          }
          if (checkCard(pick, its, on) && settings.value.advance) {
            const { items } = mine!;
            const next = onward(
              around(
                items,
                items.indexOf(down.current ? its.at(-1)! : its[0]!),
                (x) => !marks.value.has(u.change.get(x.key) ?? "")
              ),
              down.current
            );
            if (next) {
              pickChange(pick, next);
              // The card it marked stays in sight over the next, unless the next is back up the page
              acted.current = down.current ? item.key : undefined;
            } else {
              goOn(pick);
            }
          }
        } else if (checkNode(pick, on) && settings.value.advance) {
          goOn(pick);
        }
      } else if (k === "markNode" || k === "unmarkNode") {
        // Twice, the node and all under it, from the tree or among its cards. Once, it says so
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
        step(k === "nextNode");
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
        flipSince(since);
      } else if (k === "moreUp" || k === "moreDown") {
        // The card picked, else the first of the node read that's in sight
        const top = read.current?.getBoundingClientRect().top ?? 0;
        openMore(
          card() ??
            mine?.items
              .map((x) => cardEl(x.key))
              .find((c) => c && c.getBoundingClientRect().bottom > top + 1),
          read.current,
          k === "moreUp"
        );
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
      toSide("node");
      down.current = true;
      pickNode(o);
      setPhone("read");
    },
    fold: (key: string, open: boolean) => {
      setFolds((f) => new Map(f).set(key, open));
      // What's read, folded away with its row, is read no more: the node it's folded in is
      if (!open) {
        for (let o = pick.up; o; o = o.up) {
          if (o.key === key) {
            pickNode(o);
          }
        }
      }
    },
    check: (o: One) => stays(o, checkNode(o)),
  };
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
          sel={pick}
          review={review}
          calls={calls}
          acts={acts}
          all={all}
          onAll={unfoldAll}
          box={treeBox}
        />
      </section>
      <SideLine name="one" keys />
      <section class="pane chgpane" ref={read} aria-label="The change">
        <button type="button" class="totree" onClick={() => setPhone("tree")}>
          <ArrowLeft size={14} /> <span>{pick.name}</span>
        </button>
        <Page
          page={page}
          review={review}
          u={u}
          news={news}
          pick={pick}
          change={item && change}
          covered={marked}
          asked={askedFor}
          among={() => side.current === "change"}
          start={open?.spot}
          box={read}
          api={api}
          acts={{
            pick: (o, it) => {
              down.current = true;
              if (it) {
                pickChange(o, it);
              } else {
                toSide("node");
                pickNode(o, true);
              }
            },
            goTo: (o) => {
              const one = "v" in o ? tree.at(o.v.doc.path, o.id) : o;
              if (one) {
                pickNode(one);
              }
            },
            check: acts.check,
            checkCard: (o, it) =>
              stays(
                o,
                checkCard(o, cardOf(it, page.find((x) => x.o === o)?.code))
              ),
            unfold: (o) => acts.fold(o.key, true),
          }}
          onRead={(o, it) => {
            if (o !== pick || it?.key !== change) {
              quiet.current = true;
              setEye({ at: route.value, tree, pick: o, it });
            }
          }}
        >
          {!review.files.length && !views.length && (
            <Empty icon={<FileIcon />} title="Nothing changed here" />
          )}
          {news && !walk.length && (
            <p class="faint">
              Nothing you haven't read since your last check.{" "}
              <button type="button" class="linkish" onClick={since?.flip}>
                Show all of the change
              </button>
            </p>
          )}
          {walk.some(unread) && (
            <button
              type="button"
              class="btn ghost"
              onClick={() => goLeft(walk.find(unread)!)}
            >
              To what's left
            </button>
          )}
          {end}
        </Page>
      </section>
      {children}
    </div>
  );
}

/** What the panes stood on before the change was read again, or its switch turned. */
interface Stood {
  at: Route;
  tree: OneTree;
  news?: News;
  pick: One;
  /** The mark of the change picked. */
  mark?: string;
}

/** The node nearest to one that's old to you now, for it to give way to: the next that isn't, else the one before. */
const nearest = ({ order }: OneTree, from: One) =>
  beside(order, from, true, wayRead) ?? beside(order, from, false, wayRead);
/** Whether a node is out of what's new to you: nothing of its own to read, and nothing said of it. */
const isOld = (o: One) => !o.own.length && !o.said.length;

/**
 * The route, in the change read again since `was`: the node and the change picked where they are now, each the one it was; the change
 * gone, another of its file that the node explains, else none. A node that's old to you now gives way to the nearest that isn't.
 */
function stayedAt(
  at: Route,
  tree: OneTree,
  review: Review,
  u: Units,
  news: News | undefined,
  was: Stood | undefined
): Route {
  if (!was || was.at !== at || was.tree === tree || at.doc === undefined) {
    return at;
  }
  // Reworded, it's no longer that name: the one in its place is it
  const same = sameIn(tree, was.pick.key) ?? tree.at(at.doc, at.node);
  if (!same) {
    return at;
  }
  if (news && !isOld(was.pick) && isOld(same)) {
    const to = nearest(tree, same);
    return { ...at, file: undefined, hunk: undefined, ...(to && placeOf(to)) };
  }
  const { doc, node } = placeOf(same);
  const { file } = at;
  const its = changesFor("file", review, file).filter(
    (x) => u.change.get(x.key) === was.mark && !news?.old.has(was.mark ?? "")
  );
  const to =
    at.hunk === undefined
      ? undefined
      : (its.find((x) => x.i === at.hunk) ??
        its[0] ??
        covers(same, true)
          .flatMap((o) => itemsOf(o, review))
          .find(
            (x) =>
              x.f.path === file && !news?.old.has(u.change.get(x.key) ?? "")
          ));
  return doc === at.doc && node === at.node && to?.i === at.hunk
    ? at
    : { ...at, doc, node, hunk: to?.i, file: to && file };
}
