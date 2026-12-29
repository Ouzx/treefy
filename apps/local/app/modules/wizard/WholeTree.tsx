import { signal } from "@preact/signals";
import type { Review } from "@treefy/core";
import { useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";

import { follow } from "../../shared/camera";
import type { DocView } from "../../shared/derive";
import { X } from "../../shared/icons";
import {
  controlOf,
  hit,
  inField,
  keyName,
  stillDown,
  which,
} from "../../shared/keys";
import type { Units } from "../../shared/marks";
import { covered, useLayer } from "../../shared/Modal";
import { excusedIn } from "../../shared/prs";
import { flash } from "../../shared/scroll";
import { tip } from "../../shared/Tip";
import { marks, name, prereviews, project, route, toast } from "../../store";
import {
  beside,
  covers,
  folded,
  marksOf,
  oneTree,
  placeOf,
  rowsOf,
  sameIn,
  shows,
} from "../review/one";
import type { One } from "../review/one";
import { check, said, titlesOf } from "../review/Review";
import type { News } from "../review/since";
import { Tree } from "../review/Tree";
import type { Acts } from "../review/Tree";
import { openOn } from "../shell/pages";
import { stepOf } from "./steps";
import type { Step } from "./steps";

/** Whether the whole tree lies over the Wizard. */
export const wholeTree = signal(false);

interface Props {
  review: Review;
  views: DocView[];
  u: Units;
  news?: News;
  steps: readonly Step[];
  step?: Step;
  /** Goes to a step, to a node in it. */
  to: (step: number, o: One) => void;
}

/**
 * The whole tree over the Wizard, Review's own, for where a step is in it (ADR-163): the step's node picked and brought to the middle. Its
 * key, or a press on the step's way down, opens it; W and S walk it as in Review, Space marks; a press or Enter opens the node in Review,
 * to look it up, and Back is the step (ADR-171); D goes to the step that has it. Its key again, Esc or a press outside closes it, and all under it is as it was.
 */
export function WholeTree(props: Props) {
  const open = wholeTree.value;
  useLayoutEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        !inField(e) &&
        hit(e, "rightPanel") &&
        (wholeTree.peek() || !covered())
      ) {
        e.preventDefault();
        if (!e.repeat) {
          wholeTree.value = !wholeTree.peek();
        }
      }
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      wholeTree.value = false;
    };
  }, []);
  return open && <Drawer {...props} />;
}

function Drawer({ review, views, u, news, steps, step, to }: Props) {
  const p = project.value!;
  const { entry = "" } = route.value;
  const pre = prereviews.value.get(entry);
  const calls = useMemo(
    () => pre?.steps.filter((s) => s.call && s.call !== "✓") ?? [],
    [pre]
  );
  const excused = excusedIn(entry, review);
  const tree = useMemo(
    () =>
      oneTree(p.catalog, review, views, u, excused, name.value, calls, news),
    [p.catalog, review, views, u, excused, calls, news]
  );
  const [on, setOn] = useState(() => {
    const id = step?.node ?? step?.parts?.[0]?.node;
    const item = step?.items[0];
    const one =
      (step?.v && id && tree.at(step.v.doc.path, id)) ||
      (item && tree.home(item.key)) ||
      tree.root;
    return { tree, one };
  });
  // The change read again, as its agent commits: the node of the same name, else what stands in its place
  const pick = useMemo(() => {
    const { doc = "", node } = placeOf(on.one);
    return on.tree === tree
      ? on.one
      : (sameIn(tree, on.one.key) ?? tree.at(doc, node) ?? tree.root);
  }, [tree, on]);
  const [folds, setFolds] = useState<ReadonlyMap<string, boolean>>(
    () => new Map(shows(pick).map((k) => [k, true]))
  );
  const [all, setAll] = useState(false);
  const rows = useMemo(() => rowsOf(tree.root, folds, all), [tree, folds, all]);
  const titles = useMemo(() => titlesOf(p.catalog, review), [p, review]);
  const close = () => void (wholeTree.value = false);
  const sheet = useRef<HTMLDivElement>(null);
  useLayer(true, close, sheet);
  const box = useRef<HTMLDivElement>(null);
  const row = () => box.current?.querySelector<HTMLElement>(".onerow.sel");
  useLayoutEffect(() => follow(row()), [pick]);

  const walkTo = (o: One | undefined) => {
    if (!o) {
      return flash(row(), "edge");
    }
    setFolds(
      (f) => new Map([...f, ...shows(o).map((k) => [k, true] as const)])
    );
    setOn({ tree, one: o });
  };
  const goTo = (o: One) => {
    const k = stepOf(steps, o);
    if (k === -1) {
      walkTo(o);
      toast(`No step reads it: ${keyName("review")} has it whole`, "edge");
    } else {
      close();
      to(k, o);
    }
  };
  const mark = (o: One, on?: boolean) => {
    const r = rows.find((x) => x.key === o.key);
    const keys = marksOf(covers(o, !!r && folded(r)));
    const has = (k: string) => marks.value.has(k);
    const want = on ?? !keys.every(has);
    return !keys.length || (want ? keys.every(has) : !keys.some(has))
      ? void said(want)
      : check(keys, want, u, titles, o.group ? "code" : "tree", true) && want;
  };
  /** Review at a node: the Wizard's step is there again by Back and by its tab. */
  const openIn = (o: One) => {
    close();
    openOn("review", placeOf(o));
  };
  const acts: Acts = {
    pick: openIn,
    fold: (k, open) => setFolds((f) => new Map([...f, [k, open]])),
    check: (o) => void mark(o),
  };
  // Before the page's own and the app's, which hold still under it: a press that closes it is none of theirs
  useLayoutEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (inField(e)) {
        return;
      }
      const on = controlOf(e.target, document.documentElement);
      const k = which(e, [
        "up",
        "down",
        "out",
        "in",
        "fold",
        "uncheck",
        "review",
        ...(on ? [] : (["act", "open"] as const)),
      ]);
      if (!k) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (stillDown(e, k)) {
        return;
      }
      if (k === "up" || k === "down") {
        walkTo(beside(tree.walk, pick, k === "down"));
      } else if (k === "out") {
        walkTo(pick.up);
      } else if (k === "in") {
        goTo(pick);
      } else if (k === "review" || k === "open") {
        openIn(pick);
      } else if (k === "fold") {
        const r = rows.find((x) => x.key === pick.key);
        acts.fold(pick.key, !(r && "one" in r && r.open));
      } else if (mark(pick, k === "act") && k === "act") {
        walkTo(beside(tree.walk, pick, true) ?? pick);
      }
    };
    document.addEventListener("keydown", keys, true);
    return () => document.removeEventListener("keydown", keys, true);
  });
  return (
    <div
      class="sheet wholetree"
      role="dialog"
      aria-label="The whole tree"
      ref={sheet}
    >
      <div class="mh">
        <h2>The whole tree</h2>
        <span class="faint">
          a node pressed opens in Review, {keyName("in")} goes to its step
        </span>
        <span class="spacer" />
        <button
          type="button"
          class="iconbtn"
          onClick={close}
          aria-label="Close"
          {...tip("Back to the step", "rightPanel")}
        >
          <X />
        </button>
      </div>
      <div class="wt-pane">
        <Tree
          rows={rows}
          sel={pick}
          review={review}
          calls={calls}
          acts={acts}
          all={all}
          onAll={() => {
            setAll(!all);
            setFolds(new Map(all ? shows(pick).map((k) => [k, true]) : []));
          }}
          box={box}
        />
      </div>
    </div>
  );
}
