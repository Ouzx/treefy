import { docDiff, treeDoc } from "@treefy/core";
import type { DocChange, Review } from "@treefy/core";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "preact/hooks";

import { Badge, Empty, Seg } from "../../shared/bits";
import { docView, flagWords, hk, KINDS } from "../../shared/derive";
import type { DocView } from "../../shared/derive";
import { CheckButton, DetailsToggle } from "../../shared/FlowTree";
import { sideOf, sides, twoSided, useWidth } from "../../shared/Hunk";
import {
  Book,
  Check,
  ChevronsRight,
  External,
  Flag as FlagIcon,
  Message,
  PanelLeft,
} from "../../shared/icons";
import {
  controlOf,
  keyName,
  spaceDoes,
  stepFrom,
  stepTo,
  twice,
  inField,
  which,
} from "../../shared/keys";
import { count, shareOf, span, stateOf } from "../../shared/marks";
import type { Units } from "../../shared/marks";
import { covered } from "../../shared/Modal";
import { tally } from "../../shared/noise";
import { flip, hidden, hides, useGenerated } from "../../shared/NoiseMenu";
import { asked, explainAsk } from "../../shared/prs";
import {
  flash,
  landFirst,
  resizeDrag,
  reveal,
  revealCard,
  unreveal,
} from "../../shared/scroll";
import { SideLine } from "../../shared/SideLine";
import { pressKey, tip } from "../../shared/Tip";
import { ancestors, rootOf } from "../../shared/tree";
import { flowDrag, store as kept } from "../../shared/util";
import {
  askAgent,
  fill,
  go,
  here,
  marks,
  name,
  notes,
  patch,
  project,
  route,
  sessionOpen,
  settings,
  src,
  toast,
  writeNote,
} from "../../store";
import { findOpen } from "../find/FindBar";
import { cardsOf, changesFor } from "./cards";
import type { Item, Scope } from "./cards";
import { pressed } from "./ChangeCard";
import { ChangesPane } from "./ChangesPane";
import { FilesPane } from "./FilesPane";
import { FlowPane } from "./FlowPane";
import {
  check,
  docRows,
  flipSince,
  hunkIn,
  LOOSE,
  openMore,
  said,
  subtree,
  titlesOf,
} from "./Review";
import { RootPane } from "./RootPane";
import { SaidTrees } from "./SaidTrees";
import { useAltWheel, wheelStop } from "./wheel";

/**
 * The flow's tree's width: auto, as a review first opens, its widest row's and never past half of it and the code (styles.css,
 * .panes4); dragged, a share of the code's, kept.
 */
type FlowWidth = number | "auto";

/** A doc the change leaves alone, as the flow panel reads it: its tree from the catalog, its sections once its text is read. */
function useOther(
  path: string | undefined,
  views: DocView[],
  review: Review
): DocView | undefined {
  const p = project.value!;
  const flow =
    !path || path === LOOSE || views.some((v) => v.doc.path === path)
      ? undefined
      : p.catalog.flows.find((f) => f.path === path);
  const [text, setText] = useState<string | undefined>();
  useEffect(() => {
    setText(undefined);
    if (flow) {
      src.value.file(name.value, flow.path).then(setText, () => {});
    }
  }, [flow?.path]);
  return useMemo(() => {
    if (!flow) {
      return undefined;
    }
    const td = text ? treeDoc(text) : undefined;
    const d: DocChange = {
      path: flow.path,
      title: flow.title,
      status: "unchanged",
      attach: flow.attach,
      ...(td ? docDiff(td, td) : { tree: flow.tree, sections: [] }),
    };
    return docView(review, d);
  }, [flow, text, review]);
}

export const toggle = (set: ReadonlySet<string>, id: string) => {
  const s = new Set(set);
  if (s.has(id)) {
    s.delete(id);
  } else {
    s.add(id);
  }
  return s;
};

/** The four panels: the root tree, the flow, the changes for what is picked in it, and the files (off until asked for). */
export function Panels({
  review,
  views,
  u,
}: {
  review: Review;
  views: DocView[];
  u: Units;
}) {
  const r = route.value;
  const p = project.value!;
  const s = settings.value;
  const m = marks.value;
  const rows = useMemo(() => docRows(p.catalog, review), [p, review]);
  const sub = useMemo(() => subtree(rows, u), [rows, u]);
  const titles = useMemo(() => titlesOf(p.catalog, review), [p, review]);
  // The docs with something to review, in the root tree's order: where [ and ] and the next unreviewed thing go
  const order = useMemo(
    () => rows.map((x) => x.path).filter((x) => u.doc.get(x)?.length),
    [rows, u]
  );
  const start =
    order.find((x) => stateOf(u.doc.get(x), m) !== "done") ??
    order[0] ??
    views.find((v) => v.doc.status !== "unchanged")?.doc.path ??
    (u.loose.length ? LOOSE : (views[0]?.doc.path ?? p.catalog.root));
  const path = r.doc ?? start;
  // The flow it opens on stays put: a check that finishes it doesn't move the page to the next one
  useEffect(() => {
    if (!r.doc && start) {
      fill({ doc: start });
    }
  }, [r.doc, start]);
  const other = useOther(path, views, review);
  const cur =
    path === LOOSE
      ? undefined
      : (views.find((v) => v.doc.path === path) ?? other);

  // The root tree's panel is on at first, as an agent's change often touches several trees; the files' is off, there for the asking.
  // Each stays as you last left it, kept in this browser, every review and reload after
  const [showRoot, setShowRoot] = useState(() =>
    kept.get("treefy:root-panel", true)
  );
  const [showFiles, setShowFiles] = useState(() =>
    kept.get("treefy:files-pane", false)
  );
  useEffect(() => kept.set("treefy:root-panel", showRoot), [showRoot]);
  useEffect(() => kept.set("treefy:files-pane", showFiles), [showFiles]);
  const [wide, setWide] = useState(false);
  const [picked, setPicked] = useState<string | undefined>();
  // Going back or forward to a place without the file picked lets go of it
  useEffect(() => {
    if (picked !== undefined && r.file !== picked) {
      setPicked(undefined);
    }
  }, [r.file]);
  const [mobile, setMobile] = useState<"root" | "flow" | "changes">("flow");
  const [flowFr, setFlowFr] = useState(() =>
    kept.get<FlowWidth>("treefy:flow-w", "auto")
  );
  // The flow's tree folded to a strip, the code taking its width; kept, as the panes' widths are
  const [flowShut, setFlowShut] = useState(() =>
    kept.get("treefy:flow-shut", false)
  );
  const flipFlow = () => {
    kept.set("treefy:flow-shut", !flowShut);
    setFlowShut(!flowShut);
  };
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => setClosed(new Set()), [cur?.doc.path]);
  const lastPick = useRef<"node" | "change">("node");
  // Where the keys are, on the panes too: after a key, a line along that side's top says it (the stylesheet, .keyed)
  // Among the changes, at the node card above them, the node's description: the first stop D lands on and W walks back to
  const atHead = useRef(false);
  const toSide = (v: "node" | "change") => {
    lastPick.current = v;
    atHead.current &&= v === "change";
    panes.current?.setAttribute("data-keys", v);
  };
  // The change each node was left at, by A, for D to go back to; and the card a check just marked, to keep in sight
  const left = useRef(new Map<string, string>());
  const acted = useRef<string | undefined>(undefined);
  // A press that waits for its second (Space with Double Space on, Enter, Backspace); and the word that a lone one didn't do it
  const space = useRef<{ what: string; at: number }>(undefined);
  const lone = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Shift and Enter, or Backspace, from among the changes: the next node opens at its first change left
  const into = useRef(false);
  const flowRef = useRef<HTMLElement>(null);
  const chgRef = useRef<HTMLElement>(null);
  const panes = useRef<HTMLDivElement>(null);
  useWidth(chgRef);

  const selNode =
    r.node !== undefined && cur?.m.byId.has(r.node) ? r.node : undefined;
  const selChange =
    r.file !== undefined && r.hunk !== undefined
      ? hk(r.file, r.hunk)
      : undefined;
  const placeOf = () => `${path ?? ""}#${selNode ?? ""}`;
  // The scope follows what was picked; a change picked elsewhere (a flag, the map, a link) that the scope doesn't hold shows with its file
  const base: Scope =
    path === LOOSE
      ? "loose"
      : wide
        ? "all"
        : picked
          ? "file"
          : selNode === undefined
            ? "flow"
            : "node";
  // All of them: the must-read ones first, then by file
  const baseItems = useMemo(() => {
    const got = changesFor(base, review, cur, selNode, picked);
    const must = (x: Item) => +u.must.has(u.change.get(x.key) ?? "");
    return base === "all" ? got.sort((a, b) => must(b) - must(a)) : got;
  }, [base, review, cur, selNode, picked, u]);
  const stray =
    selChange !== undefined &&
    (base === "node" || base === "flow") &&
    !baseItems.some((x) => x.key === selChange);
  const scope: Scope = stray ? "file" : base;
  const listed = useMemo(
    () =>
      stray ? changesFor("file", review, cur, undefined, r.file) : baseItems,
    [stray, baseItems, review, cur, r.file]
  );
  // What the filter hides, apart from the change picked: n, p and the check for all walk only what's left
  const gen = useGenerated(review);
  const noisy = (it: Item) =>
    hides(it.f, m.has(u.change.get(it.key) ?? ""), gen, it.i);
  const items = listed.filter((it) => it.key === selChange || !noisy(it));
  const selItem = items.find((x) => x.key === selChange);
  // The card a change reads on: a check or a turn old beside new is the whole card's
  const cardOf = (it: Item) =>
    cardsOf(items).find((c) => c.its.includes(it))?.its ?? [it];

  const linked = useMemo(() => {
    if (!cur) {
      return new Set<string>();
    }
    if (selChange) {
      return new Set(
        cur.links
          .filter((l) => hk(l.file, l.hunk) === selChange)
          .map((l) => l.node)
      );
    }
    if (scope === "file") {
      return new Set(
        cur.links
          .filter((l) => l.file === (picked ?? r.file))
          .map((l) => l.node)
      );
    }
    return new Set<string>();
  }, [cur, selChange, scope, picked, r.file]);

  // What the keys or a link picked comes into view, under its pane's header: a node when it's out of sight, a card at the top
  useLayoutEffect(() => {
    if (selNode !== undefined) {
      reveal(
        flowRef.current?.querySelector(`[data-node="${CSS.escape(selNode)}"]`),
        false
      );
    }
  }, [selNode, path]);
  useLayoutEffect(() => {
    if (chgRef.current) {
      unreveal(chgRef.current);
      chgRef.current.scrollTop = 0;
      // With no change picked, the first card's first change in view, not its file's first line
      if (!selChange) {
        landFirst(chgRef.current);
      }
    }
  }, [scope, selNode, path, picked]);
  useLayoutEffect(() => {
    // After a check moved on, the card it marked heads the pane at once, shut, the next one under it; one the filter took away, the
    // next itself. A card picked by a press on it stays where it is
    const card = (key?: string) =>
      key === undefined
        ? undefined
        : hunkIn(chgRef.current, key)?.closest(".chg");
    // A change picked from anywhere (N, Read first, the map, the find, a link) is what the keys are on, as one pressed among the changes
    if (selChange) {
      toSide("change");
    }
    const marked = card(acted.current);
    const quiet = pressed();
    acted.current = undefined;
    if (!quiet && selChange) {
      revealCard(card(selChange), marked, selChange);
    }
  }, [selChange]);

  useLayoutEffect(() => {
    if (into.current) {
      into.current = false;
      if (headCard()) {
        return toHead();
      }
      const next =
        items.find((x) => !marks.value.has(u.change.get(x.key) ?? "")) ??
        items[0];
      if (next) {
        pickChange(next);
      }
    }
  }, [selNode, path]);

  const openDoc = (doc: string) => {
    setPicked(undefined);
    setWide(false);
    patch({ doc, node: undefined, file: undefined, hunk: undefined });
    setMobile("flow");
  };
  const pressNode = (id: string) => {
    toSide("node");
    setClosed((c) => {
      const up = ancestors(id).filter((a) => c.has(a));
      if (!up.length) {
        return c;
      }
      const n = new Set(c);
      for (const a of up) {
        n.delete(a);
      }
      return n;
    });
    setPicked(undefined);
    setWide(false);
    patch({ doc: path, node: id, file: undefined, hunk: undefined });
    setMobile("changes");
  };
  const pickChange = (it: Item) => {
    toSide("change");
    atHead.current = false;
    patch({ file: it.f.path, hunk: it.i });
  };
  const pickFile = (file: string) => {
    toSide("change");
    atHead.current = false;
    const it = changesFor("file", review, cur, undefined, file)[0];
    setPicked(file);
    setWide(false);
    patch({ node: undefined, file: it?.f.path, hunk: it?.i });
    setMobile("changes");
  };
  // The node card heading the changes, and the keys put on it: the changes' side, no change picked, the card in view
  const headCard = () =>
    chgRef.current?.querySelector<HTMLElement>(".nodecard") ?? undefined;
  const toHead = () => {
    toSide("change");
    atHead.current = true;
    patch({ file: undefined, hunk: undefined });
    requestAnimationFrame(() => reveal(headCard(), true));
  };
  // The nodes W and S walk in a flow: the ones with something to review, else every one
  const walkOf = (v: DocView) => {
    const w = v.m.order.filter((x) => u.node.has(`${v.doc.path}#${x}`));
    return w.length ? w : v.m.order;
  };
  // The next node of this flow with something left to review, else the next flow's first, as a node checked in the tree goes on
  const advanceFrom = (id: string | undefined) => {
    if (!cur) {
      return;
    }
    const left = (doc: string, ids: string[]) =>
      ids.find(
        (x) =>
          stateOf(u.node.get(`${doc}#${x}`), marks.value) === "todo" ||
          stateOf(u.node.get(`${doc}#${x}`), marks.value) === "part"
      );
    const ids = cur.m.order;
    const at = id === undefined ? -1 : ids.indexOf(id);
    const here = left(cur.doc.path, [
      ...ids.slice(at + 1),
      ...ids.slice(0, Math.max(0, at)),
    ]);
    if (here !== undefined) {
      return pressNode(here);
    }
    const i = order.indexOf(cur.doc.path);
    for (const doc of [
      ...order.slice(i + 1),
      ...order.slice(0, Math.max(0, i)),
    ]) {
      const v = views.find((x) => x.doc.path === doc);
      const next = v && left(doc, v.m.order);
      if (v && next !== undefined) {
        setPicked(undefined);
        return patch({ doc, node: next, file: undefined, hunk: undefined });
      }
    }
  };
  // A press on a check turns it; Space only marks and Ctrl and Space only unmarks (`to`), so no key unmarks by a slip. Checked in the
  // tree it goes on to the next node; on the node card, among its changes, it stays (`stay`)
  const checkNode = (id: string, to?: boolean, stay = false) => {
    if (!cur) {
      return;
    }
    const keys =
      id === rootOf(cur.m.order)
        ? u.doc.get(cur.doc.path)
        : u.node.get(`${cur.doc.path}#${id}`);
    if (!keys?.length) {
      return;
    }
    const was = stateOf(keys, marks.value);
    const on = to ?? was !== "done";
    if (on ? was === "done" : was === "todo") {
      return said(on);
    }
    check(keys, on, u, titles, "tree");
    if (on && s.advance && !stay) {
      advanceFrom(id);
    }
  };
  const checkChange = (it: Item, to?: boolean) => {
    const card = cardOf(it);
    const keys = card.flatMap((x) => u.change.get(x.key) ?? []);
    if (!keys.length) {
      return;
    }
    const on = to ?? !keys.every((k) => marks.value.has(k));
    if (
      on
        ? keys.every((k) => marks.value.has(k))
        : !keys.some((k) => marks.value.has(k))
    ) {
      return said(on);
    }
    check(keys, on, u, titles, "code", true);
    if (!on || !s.advance) {
      return;
    }
    const i = items.indexOf(card.at(-1)!);
    const next = [...items.slice(i + 1), ...items.slice(0, i)].find(
      (x) => !card.includes(x) && !marks.value.has(u.change.get(x.key) ?? "")
    );
    if (next) {
      // The card it marked stays in sight above the next, unless the next is back up the list
      if (items.indexOf(next) > i) {
        acted.current = it.key;
      }
      pickChange(next);
    } else if (scope === "node") {
      // The node's last change: you stay in it, and go on yourself
      toast(
        `Every change of this node is reviewed: ${keyName("nextNode")} goes to the next node`,
        "edge"
      );
    }
  };
  const comment = () => {
    const h =
      selItem && selItem.i >= 0 ? selItem.f.hunks[selItem.i] : undefined;
    if (lastPick.current === "change" && selItem) {
      // A card of several changes is its file, as its own note button says
      writeNote(
        cardOf(selItem).length > 1
          ? { file: selItem.f.path }
          : { file: selItem.f.path, lines: span(h) }
      );
    } else if (cur && selNode !== undefined) {
      writeNote({
        doc: cur.doc.path,
        node: cur.m.names.get(selNode) ?? selNode,
      });
    } else {
      writeNote(cur ? { doc: cur.doc.path } : undefined);
    }
  };

  // F, anywhere, adds what was picked here to the review session; the arrows scroll the changes, whichever side the keys are on
  useEffect(() => {
    here.note = comment;
    here.read = () => chgRef.current;
    return () => void ((here.note = undefined), (here.read = undefined));
  });
  // The card heading the changes' pane, under its held header: the change the keys start from when none is picked
  const inView = () => {
    const box = chgRef.current;
    if (!box) {
      return;
    }
    const top = Math.max(
      box.getBoundingClientRect().top,
      ...[...box.children].flatMap((c) =>
        getComputedStyle(c).position === "sticky"
          ? [c.getBoundingClientRect().bottom]
          : []
      )
    );
    const card = [...box.querySelectorAll<HTMLElement>(".chg[data-hunk]")].find(
      (c) => c.getBoundingClientRect().bottom > top + 1
    );
    return card && items.find((x) => x.key === card.dataset.hunk);
  };
  // At an end of the changes: the card picked blinks, and it says where to go from there
  const atEnd = (down: boolean, card: Element | null | undefined) => {
    flash(card, "edge");
    const whose = {
      node: "This node's",
      flow: "This flow's",
      file: "This file's",
      all: "The",
      loose: "The",
    }[scope];
    toast(
      `${whose} ${down ? "last" : "first"} change${scope === "node" ? (down ? `: ${keyName("nextNode")} goes to the next node` : `: ${keyName("out")} goes back to the tree`) : ""}`,
      "edge"
    );
  };
  // Alt and the wheel, the next change or the one before, into the next card or the one before as a file runs out; above the first,
  // the node's description, as W goes there (round 15)
  const jump = (down: boolean) => {
    const box = chgRef.current;
    if (!box) {
      return;
    }
    pressed();
    acted.current = undefined;
    const to = wheelStop(
      box,
      cardsOf(items).map((c) => c.its),
      selChange,
      down
    );
    const card = () =>
      selChange === undefined
        ? undefined
        : hunkIn(box, selChange)?.closest(".chg");
    if (to?.key === selChange) {
      revealCard(card(), undefined, selChange);
    } else if (to) {
      pickChange(to);
    } else if (!down && headCard() && !atHead.current) {
      toHead();
    } else if (!down && atHead.current) {
      flash(headCard(), "edge");
      toast(
        `This node's description: ${keyName("out")} goes back to the tree`,
        "edge"
      );
    } else {
      atEnd(down, card());
    }
  };
  useAltWheel(chgRef, jump);
  // W and S walk the list at hand, the nodes or, once in them, the changes, a card at a time; D goes into a node's changes where you
  // left them, A back out to the node in the tree, where you were; Space marks what was picked, Ctrl and Space unmarks it, Shift and
  // Space folds it; Alt and Q or E changes flows, Alt and W or S goes a change on or back, with Shift opens more of the file around what you read
  useEffect(() => {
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
        "leftPanel",
        "rightPanel",
        "treePanel",
        "close",
        "filter",
        "uncheck",
        "fold",
        "sinceWhole",
        "moreUp",
        "moreDown",
        "jumpUp",
        "jumpDown",
        "narrower",
        "wider",
        ...(control ? [] : (["act"] as const)),
        // Never while a field is open beside it: the review session's, the find's
        ...(control || sessionOpen.value || findOpen.value
          ? []
          : (["markNode", "unmarkNode", "nextNode", "prevNode"] as const)),
      ]);
      if (!k) {
        return;
      }
      // What a key picks comes into view, whatever a press picked before it; a press only counts twice with no key between
      pressed();
      acted.current = undefined;
      const last = space.current;
      space.current = undefined;
      clearTimeout(lone.current);
      // The noise filter: its button, pressed (the legend's key is its own, modules/help/Legend.tsx)
      if (k === "filter") {
        e.preventDefault();
        pressKey(k, document);
        return;
      }
      const nodes = cur ? walkOf(cur) : [];
      // The change the keys are on: the one picked; else, once you pressed or scrolled among the changes, the card heading their pane
      const head =
        atHead.current &&
        lastPick.current === "change" &&
        !selItem &&
        !!headCard();
      const item = head
        ? undefined
        : (selItem ?? (lastPick.current === "change" ? inView() : undefined));
      const inChanges = lastPick.current === "change" && item;
      const treeRow = () =>
        selNode === undefined
          ? undefined
          : flowRef.current?.querySelector(
              `[data-node="${CSS.escape(selNode)}"]`
            );
      const picked = () =>
        item && hunkIn(chgRef.current, item.key)?.closest(".chg");
      if ((k === "up" || k === "down") && head) {
        // At the node's description: S on to its first change; W can't go higher, and says where to
        const first = cardsOf(items)[0]?.its[0];
        if (k === "down" && first) {
          pickChange(first);
        } else {
          flash(headCard(), "edge");
          toast(
            `This node's description: ${keyName("out")} goes back to the tree`,
            "edge"
          );
        }
      } else if ((k === "up" || k === "down") && !inChanges) {
        // From a node the walk leaves out, on from where it sits in the tree; past an end, round to the other
        const down = k === "down";
        const next =
          nodes[
            stepFrom(nodes, cur?.m.order ?? [], selNode ?? "", down) ??
              (down ? 0 : nodes.length - 1)
          ];
        if (next !== undefined) {
          pressNode(next);
        }
      } else if (k === "up" || k === "down") {
        // A card at a time, a folded one too: its changes are one stop. The list stops at its ends and says so, so the keys never
        // take you out of the node you're in; the card heading the pane, not picked yet, is picked first
        const cards = cardsOf(items).map((c) => c.its);
        const i = cards.findIndex((c) => c.includes(item!));
        const j = selItem ? stepTo(cards.length, i, k === "down") : i;
        const next = j === undefined ? undefined : cards[j]?.[0];
        if (next) {
          pickChange(next);
        } else if (k === "up" && headCard()) {
          // Above the first change, the node's description
          toHead();
        } else {
          atEnd(k === "down", picked());
        }
      } else if (k === "in") {
        // Into the node's changes where you left them, else at its description above them; with no node card, at the first not yet
        // reviewed
        const back = items.find((x) => x.key === left.current.get(placeOf()));
        const next =
          inChanges || head
            ? undefined
            : (back ??
              (headCard()
                ? undefined
                : (items.find(
                    (x) => !marks.value.has(u.change.get(x.key) ?? "")
                  ) ?? items[0])));
        if (next) {
          pickChange(next);
        } else if (!(inChanges || head) && headCard()) {
          toHead();
        }
      } else if (k === "act" || k === "uncheck") {
        // What it marks comes into view first, lit when it was out of sight. With Double Space on, one Space only waits: a second
        // soon after on the same thing marks it, or unmarks it, and alone it says so
        const what = inChanges ? item.key : `${path}#${selNode ?? ""}`;
        const does =
          k === "uncheck"
            ? "unmark"
            : spaceDoes(
                s.doubleSpace,
                !e.repeat && twice(last, what, e.timeStamp)
              );
        if (inChanges && !selItem) {
          pickChange(item);
        }
        const el = inChanges ? picked() : head ? headCard() : treeRow();
        if (reveal(el, false)) {
          flash(el);
        }
        const to =
          does === "mark" ? true : does === "unmark" ? false : undefined;
        if (does === "wait") {
          space.current = { what, at: e.timeStamp };
          lone.current = setTimeout(
            () =>
              toast(
                "Double Space is on: Space twice marks it reviewed, or unmarks it"
              ),
            450
          );
        } else if (inChanges) {
          checkChange(item, to);
        } else if (selNode !== undefined) {
          checkNode(selNode, to);
        }
      } else if (k === "markNode" || k === "unmarkNode") {
        // Twice, the whole node, from the tree or among its changes; with none picked, the flow, or the list at hand. Once, it says so
        const on = k === "markNode";
        const what = `${k}:${path}#${selNode ?? ""}`;
        if (e.repeat || !twice(last, what, e.timeStamp)) {
          space.current = { what, at: e.timeStamp };
          lone.current = setTimeout(
            () =>
              toast(
                `${keyName(k)} twice marks the whole node ${on ? "reviewed" : "not reviewed"}`
              ),
            450
          );
        } else {
          const whole =
            selNode ??
            (scope === "flow" && cur ? rootOf(cur.m.order) : undefined);
          if (whole === undefined) {
            // As the list's button: the must-read changes left for their own check; once all is checked, what the filter hides unchecked too
            const keysOf = (list: Item[]) =>
              list.flatMap((x) => u.change.get(x.key) ?? []);
            const every = keysOf(listed);
            const keys =
              !on && stateOf(every, marks.value) === "done"
                ? every
                : keysOf(items);
            if (keys.length) {
              check(keys, on, u, titles, "code");
            }
          } else {
            checkNode(whole, on, true);
          }
          flash(treeRow());
        }
      } else if (k === "nextNode" || k === "prevNode") {
        // The node after or before, past the flow's ends the next flow's first or the one before's last; from among the changes, into
        // its changes. At the very end, what's picked blinks
        const down = k === "nextNode";
        const j = stepFrom(nodes, cur?.m.order ?? [], selNode ?? "", down);
        into.current = !!inChanges || head;
        if (j === undefined) {
          const list = order.length ? order : rows.map((x) => x.path);
          const doc = list[list.indexOf(path ?? "") + (down ? 1 : -1)];
          const v = views.find((x) => x.doc.path === doc);
          const ns = v ? walkOf(v) : [];
          if (v && ns.length) {
            toSide("node");
            setPicked(undefined);
            setWide(false);
            patch({
              doc: v.doc.path,
              node: down ? ns[0] : ns.at(-1),
              file: undefined,
              hunk: undefined,
            });
            toast(
              `${down ? "The next flow" : "The flow before"}: ${titles.get(v.doc.path) ?? v.doc.title}`
            );
          } else {
            into.current = false;
            flash((inChanges && picked()) || treeRow(), "edge");
            toast(
              down ? "The last node of the change" : "The change's first node",
              "edge"
            );
          }
        } else {
          pressNode(nodes[j]!);
        }
      } else if (k === "fold") {
        // The card picked folds or unfolds, its mark kept, and, folded from below its top, comes back into view as a check's does;
        // a node, its branch in the tree
        const el = inChanges ? picked() : undefined;
        if (el) {
          el.querySelector<HTMLElement>(":scope > .ch")?.click();
          requestAnimationFrame(() => reveal(el, false, true));
        } else if (selNode !== undefined && !inChanges) {
          setClosed((c) => toggle(c, selNode));
        }
      } else if (k === "sinceWhole") {
        flipSince(picked());
      } else if (k === "moreUp" || k === "moreDown") {
        openMore(picked(), chgRef.current, k === "moreUp");
      } else if (k === "jumpUp" || k === "jumpDown") {
        jump(k === "jumpDown");
      } else if (k === "narrower" || k === "wider") {
        // The line between the tree and the changes, a step at a time, as a drag moves it; folded, the tree opens again
        const wider = k === "wider";
        const a = flowRef.current?.getBoundingClientRect().width ?? 0;
        const b = chgRef.current?.getBoundingClientRect().width ?? 0;
        const to = flowDrag(a + (wider ? 48 : -48), b - (wider ? 48 : -48));
        if (flowShut) {
          if (wider) {
            flipFlow();
          }
        } else if (to.fr) {
          setFlowFr(to.fr);
          kept.set("treefy:flow-w", to.fr);
        } else {
          toast(
            wider
              ? "The tree is as wide as it goes"
              : `The tree is as narrow as it goes: ${keyName("treePanel")} folds it`,
            "edge"
          );
        }
      } else if (k === "split") {
        // As the card's button: only a card with old and new lines both turns
        const parts = selItem ? cardOf(selItem).filter((x) => x.i >= 0) : [];
        const hs = parts.map((x) => x.f.hunks[x.i]!);
        if (hs.some(twoSided)) {
          const on = !parts.some((x, j) => sideOf(x.key, hs[j]!));
          sides.value = new Map([
            ...sides.value,
            ...parts.map((x) => [x.key, on] as const),
          ]);
        }
      } else if (k === "space") {
        flip("space");
        toast(
          hidden.value.includes("space")
            ? "Whitespace-only changes hidden"
            : "Whitespace changes shown"
        );
      } else if (k === "prevFlow" || k === "nextFlow") {
        const list = order.length ? order : rows.map((x) => x.path);
        const i = list.indexOf(path ?? "");
        const next =
          list[
            i === -1
              ? 0
              : (i + (k === "nextFlow" ? 1 : list.length - 1)) % list.length
          ];
        if (next) {
          openDoc(next);
        }
      } else if (k === "leftPanel") {
        flipRoot();
      } else if (k === "rightPanel") {
        setShowFiles(!showFiles);
      } else if (k === "treePanel") {
        flipFlow();
      } else if (k === "out" && selNode !== undefined) {
        // Back to the tree, on the node you're on: the change you were at is where D goes back in; from its description, D lands there
        if (head) {
          left.current.delete(placeOf());
          toSide("node");
        } else if (inChanges && selChange) {
          left.current.set(placeOf(), selChange);
          toSide("node");
          patch({ file: undefined, hunk: undefined });
        }
        reveal(treeRow(), false);
      } else if (
        k === "close" &&
        (inChanges || head) &&
        selNode !== undefined
      ) {
        // Esc out of the changes, back to the node they're under
        toSide("node");
        patch({ file: undefined, hunk: undefined });
      } else {
        // Out of the flow's changes, or Esc at a node: back to the whole flow
        toSide("node");
        setPicked(undefined);
        setWide(false);
        patch({ node: undefined, file: undefined, hunk: undefined });
      }
      e.preventDefault();
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  });

  // A double click on the line puts the panes back as a review first opens them
  const reset = () => {
    kept.set("treefy:flow-w", "auto");
    kept.set("treefy:flow-shut", false);
    setFlowFr("auto");
    setFlowShut(false);
    panes.current?.style.removeProperty("--flow");
    panes.current?.classList.remove("noflow", "manual");
  };
  // A drag moves the panels' CSS width alone, so nothing renders again until it ends
  const drag = (e: PointerEvent) => {
    const el = panes.current;
    const flow = flowRef.current;
    if (!el || !flow) {
      return;
    }
    const left = flow.getBoundingClientRect().left;
    const right =
      chgRef.current?.getBoundingClientRect().right ??
      el.getBoundingClientRect().right;
    // From auto, the drag starts at the width the tree has now
    const before =
      flowFr === "auto"
        ? flow.getBoundingClientRect().width /
          Math.max(1, chgRef.current?.getBoundingClientRect().width ?? 1)
        : flowFr;
    let fr: FlowWidth = flowFr;
    // Folded or not as the drag goes: past the snap, the tree takes its strip while the button is held, and back out undoes it
    let fold = flowShut;
    let eased: ReturnType<typeof setTimeout> | undefined;
    const snap = (on: boolean) => {
      fold = on;
      // The tree eases to its strip and back; a plain move of the line doesn't
      el.classList.add("snapmove");
      clearTimeout(eased);
      eased = setTimeout(() => el.classList.remove("snapmove"), 400);
      el.classList.toggle("snapping", on);
      if (!on) {
        el.classList.remove("noflow");
      }
    };
    resizeDrag(e, {
      reset,
      move: (mv) => {
        const to = flowDrag(mv.clientX - left, right - mv.clientX);
        if (to.fold && !fold) {
          snap(true);
        } else if (to.fr) {
          if (fold) {
            snap(false);
          }
          el.classList.add("manual");
          el.style.setProperty("--flow", `${(fr = to.fr)}fr`);
        }
      },
      end: () => {
        el.classList.remove("snapping");
        kept.set("treefy:flow-shut", fold);
        setFlowShut(fold);
        if (fold) {
          // It opens again as wide as it was before the drag
          el.classList.toggle("manual", flowFr !== "auto");
          el.style.setProperty("--flow", `${before}fr`);
          el.classList.add("noflow");
        } else {
          setFlowFr(fr);
          kept.set("treefy:flow-w", fr);
        }
      },
    });
  };
  const flipRoot = () => setShowRoot(!showRoot);

  return (
    <div class="panesbox">
      <div class="mbar">
        <Seg
          value={mobile}
          onChange={setMobile}
          options={[
            { value: "root", label: "Root tree" },
            { value: "flow", label: "Flow" },
            { value: "changes", label: "Changes" },
          ]}
        />
      </div>
      <div
        ref={panes}
        class={`panes4 ${showRoot ? "" : "noroot"} ${showFiles ? "withfiles" : ""} ${flowShut ? "noflow" : ""} ${flowFr === "auto" ? "" : "manual"}`}
        style={flowFr === "auto" ? undefined : { "--flow": `${flowFr}fr` }}
        data-mobile={mobile}
        data-keys={lastPick.current}
      >
        <aside class="pane rootpane" aria-label="The root tree">
          <RootPane
            rows={rows}
            review={review}
            u={u}
            sub={sub}
            titles={titles}
            path={path}
            onOpen={openDoc}
          />
        </aside>
        <section class="pane flowpane" ref={flowRef} aria-label="The flow">
          <div class="phead">
            <button
              type="button"
              class="iconbtn ptoggle"
              onClick={flipRoot}
              aria-pressed={showRoot}
              aria-label="The root tree's panel"
              {...tip(
                showRoot
                  ? "The root tree's panel is on: hide it"
                  : "Show the root tree's panel: every flow",
                "leftPanel"
              )}
            >
              <PanelLeft />
            </button>
            <div class="pt">
              <div class="t">{titles.get(path ?? "") ?? path ?? "No flow"}</div>
              <div class="p">
                {path === LOOSE
                  ? "code changes no tree doc names"
                  : `${cur?.doc.path ?? ""}${cur?.doc.from ? ` (from ${cur.doc.from})` : ""}`}
              </div>
            </div>
            <div class="r">
              <DetailsToggle />
              {cur && (
                <DocState
                  v={cur}
                  u={u}
                  titles={titles}
                  inReview={views.includes(cur)}
                />
              )}
              {cur && (
                <button
                  type="button"
                  class="btn small ghost"
                  onClick={() => go({ view: "docs", doc: cur.doc.path })}
                  title="Read the whole doc"
                >
                  <External size={14} />
                </button>
              )}
            </div>
          </div>
          {/* Drawn only while the tree is folded, or snapping to it as its edge is dragged (the stylesheet) */}
          <button
            type="button"
            class="flowopen"
            onClick={flipFlow}
            aria-label="Show the flow's tree"
            {...tip("Show the flow's tree", "treePanel")}
          >
            <ChevronsRight size={16} />
          </button>
          {path === LOOSE ? (
            <div class="loosehelp">
              <SaidTrees review={review} onFile={pickFile}>
                <p>
                  No node in any tree doc names this code, by symbol or by path.
                  Some of it needs none, by rule or by its agent&apos;s word,
                  and says so. The rest wants a node that explains it, or an
                  answer in{" "}
                  <button
                    type="button"
                    class="linkish"
                    onClick={() => patch({ mode: "flags" })}
                  >
                    Flags
                  </button>
                  .
                </p>
              </SaidTrees>
              {explainAsk(review) && <ExplainAsk review={review} />}
            </div>
          ) : cur ? (
            <>
              {cur.docFlags.map((f) => (
                <div class="callout" key={f.text}>
                  <span class="ic">
                    <FlagIcon size={15} />
                  </span>
                  <span>
                    <b>{KINDS[f.kind].title}.</b> {flagWords(f)}
                  </span>
                </div>
              ))}
              <FlowPane
                v={cur}
                u={u}
                sel={selNode}
                linked={linked}
                closed={closed}
                setClosed={setClosed}
                onPress={pressNode}
                onCheck={checkNode}
                onOpenDoc={openDoc}
              />
            </>
          ) : (
            <Empty icon={<Book />} title="No flow explains this change">
              The code changed, but no tree doc names it. The flags say what a
              reviewer should ask about.
            </Empty>
          )}
        </section>
        <div
          class="splitter"
          onPointerDown={drag}
          title="Drag to resize; a double click puts it back"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize the panels"
        />
        <section
          class="pane chgpane"
          ref={chgRef}
          aria-label="The changes"
          // Pressed or scrolled, the changes are where you are: W and S walk them, never the nodes
          onPointerDown={() => void toSide("change")}
          onWheel={() => void (toSide("change"), (atHead.current = false))}
        >
          <ChangesPane
            review={review}
            views={views}
            cur={cur}
            u={u}
            scope={scope}
            items={items}
            listed={listed}
            noise={tally(
              listed.map((it) => [
                it.f,
                m.has(u.change.get(it.key) ?? ""),
                it.i,
              ]),
              gen
            )}
            node={selNode}
            file={picked ?? r.file}
            sel={selChange}
            wide={wide}
            titles={titles}
            onWide={(w) => (setWide(w), w && setPicked(undefined))}
            onBack={() => (
              setPicked(undefined),
              patch({ file: undefined, hunk: undefined })
            )}
            onPick={pickChange}
            onCheck={checkChange}
            onCheckNode={(id) => checkNode(id, undefined, true)}
            onPickNode={() => {
              toHead();
              patch({ file: undefined, hunk: undefined });
            }}
            onNode={(doc, id) =>
              doc === path
                ? pressNode(id)
                : (setPicked(undefined), patch({ doc, node: id }))
            }
            showFiles={showFiles}
            onFiles={() => setShowFiles(!showFiles)}
          />
        </section>
        {showFiles && <SideLine name="files" />}
        {showFiles && (
          <aside class="pane filespane" aria-label="Changed files">
            <FilesPane
              review={review}
              u={u}
              titles={titles}
              gen={gen}
              current={picked ?? r.file}
              onPick={pickFile}
            />
          </aside>
        )}
      </div>
    </div>
  );
}

/** A doc's own progress, with a check that marks all of it. */
function DocState({
  v,
  u,
  titles,
  inReview,
}: {
  v: DocView;
  u: Units;
  titles: ReadonlyMap<string, string>;
  inReview: boolean;
}) {
  const keys = u.doc.get(v.doc.path) ?? [];
  const st = stateOf(keys, marks.value);
  if (!inReview) {
    return <Badge>not in this change</Badge>;
  }
  return (
    <>
      <Badge
        tone={
          v.doc.status === "added"
            ? "green"
            : v.doc.status === "deleted"
              ? "red"
              : v.doc.status === "unchanged"
                ? "blue"
                : "amber"
        }
        title={
          v.doc.status === "unchanged"
            ? "Its text is the same; its nodes explain changed code"
            : undefined
        }
      >
        {v.doc.status === "unchanged" ? "explains" : v.doc.status}
      </Badge>
      {st && (
        <span class="docstate">
          <span class="num">
            {count(keys, marks.value)}/{keys.length}
          </span>
          <CheckButton
            state={st}
            share={shareOf(keys, marks.value)}
            label="this whole flow"
            onClick={() => check(keys, st !== "done", u, titles, "tree")}
          />
        </span>
      )}
    </>
  );
}

/** Asks your agent, in the review session, to explain the code no node explains; the same request, still open, isn't sent twice. */
function ExplainAsk({ review }: { review: Review }) {
  const ask = explainAsk(review)!;
  const entry = route.value.entry ?? "";
  const sent = asked(notes.value, entry, ask.text);
  return (
    <button
      type="button"
      class="btn small"
      {...tip(
        sent
          ? "Asked: the note is open in the review session"
          : "A must-fix note to your agent: point a node at each file, or add one; treefy notes reads it"
      )}
      onClick={() =>
        sent
          ? (sessionOpen.value = true)
          : void askAgent(ask.text, {}, ask.kind).then(
              () => toast("Asked your agent, in the review session"),
              (e: unknown) =>
                toast(
                  `The note wasn't saved: ${e instanceof Error ? e.message : String(e)}`
                )
            )
      }
    >
      {sent ? <Check size={14} /> : <Message size={14} />}{" "}
      {sent ? "Asked your agent" : "Ask your agent to explain it"}
    </button>
  );
}
