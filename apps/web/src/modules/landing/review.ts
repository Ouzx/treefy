import { pick as slideTo } from "@/shared/lib/seg.ts";

/**
 * Checks, as the app keeps them (ReviewView.astro): a change is reviewed or not; a node is done once every change it explains is, a
 * pie while some are, and its check marks them all reviewed, or, once they all are, none. The code no node explains is a row of
 * its own (`loose`), checked the same way. A reviewed change folds to its header. Every change reviewed opens Approve. A node picked
 * lights its changes; where the view has the app's Picked and All, Picked lists only them (`listed`). A change pressed, anywhere but
 * its check, lights the nodes that explain it (or the code no node explains). The section's demos are pressed by the visitor, the
 * hero's by its drawn cursor (stage.ts), all through these same handlers.
 */
type State = "todo" | "part" | "done";

const PRESSED: Record<State, string> = {
  done: "true",
  part: "mixed",
  todo: "false",
};
const nodesOf = (change: HTMLElement) =>
  new Set((change.dataset.nodes ?? "").split(" ").filter(Boolean));
const stateOf = (done: number, of: number): State => {
  if (done === of) {
    return "done";
  }
  return done > 0 ? "part" : "todo";
};
const setCheck = (check: HTMLElement | null, state: State, share = 0) => {
  if (!check) {
    return;
  }
  check.classList.remove("todo", "part", "done");
  check.classList.add(state);
  check.style.setProperty("--p", String(share));
  check.setAttribute("aria-pressed", PRESSED[state]);
};
const isDone = (change: HTMLElement) => change.classList.contains("done");

/**
 * Whether a change, by the nodes that explain it, is listed for what's picked, as the app's Review lists it: with All, every change;
 * the code no node explains, its own, All or not; none picked or the flow's root, every change the flow explains; a node, its own.
 */
export const listed = (
  nodes: ReadonlySet<string>,
  id: string,
  root: string,
  wide: boolean
) => {
  if (id === "loose") {
    return nodes.size === 0;
  }
  if (wide) {
    return true;
  }
  return id === "" || id === root ? nodes.size > 0 : nodes.has(id);
};
/** A change reviewed, or not: its check, its color, and whether it folds to its header. */
const mark = (change: HTMLElement, done: boolean) => {
  change.classList.toggle("done", done);
  change.classList.toggle(
    "todo",
    !(done || change.classList.contains("flagged"))
  );
  change.classList.toggle("open", !done);
  change
    .querySelector(".ch-fold")
    ?.setAttribute("aria-expanded", String(!done));
  setCheck(change.querySelector("[data-check-change]"), done ? "done" : "todo");
};

/**
 * Binds a review view's checks, picks, folds and Approve; gives back what puts it as it was, for a demo that plays again, and the
 * pick and the marks the keys use (motions.ts).
 */
export const bindReview = (
  demo: HTMLElement
): {
  reset: () => void;
  pick: (id: string) => void;
  markNodes: (ids: string[], done: boolean) => void;
} => {
  const changes = [...demo.querySelectorAll<HTMLElement>("[data-change]")];
  const rows = [...demo.querySelectorAll<HTMLElement>(".grp[data-node]")];
  /** A node's changes; the loose row's, the ones no node explains. */
  const changesOf = (id: string) =>
    changes.filter((change) =>
      id === "loose" ? nodesOf(change).size === 0 : nodesOf(change).has(id)
    );
  const approve = demo.querySelector<HTMLElement>("[data-approve]");
  const label = approve?.querySelector<HTMLElement>("[data-approve-label]");
  const approveSaid = label?.textContent ?? "";
  const turn = demo.querySelector<HTMLElement>("[data-turn]");
  const turnSaid = turn?.textContent ?? "";

  const draw = () => {
    for (const row of rows) {
      const own = changesOf(row.dataset.node ?? "");
      if (own.length > 0) {
        const done = own.filter(isDone).length;
        const state = stateOf(done, own.length);
        setCheck(row.querySelector(".ck"), state, done / own.length);
        row.classList.toggle("done", state === "done");
        row.querySelector(".tm")?.classList.toggle("done", state === "done");
      }
    }
    const reviewed = changes.filter(isDone).length;
    const all = reviewed === changes.length;
    const count = demo.querySelector("[data-done]");
    if (count) {
      count.textContent = String(reviewed);
    }
    demo
      .querySelector<SVGCircleElement>("[data-ring]")
      ?.setAttribute(
        "stroke-dashoffset",
        String(62.83 * (1 - reviewed / changes.length))
      );
    if (approve && turn && !approve.classList.contains("approved")) {
      approve.toggleAttribute("disabled", !all);
      approve.classList.toggle("primary", all);
      turn.classList.toggle("blue", !all);
      turn.classList.toggle("green", all);
      turn.textContent = all ? (turn.dataset.ready ?? "") : turnSaid;
    }
  };

  // Picked or All, where the view has them: what's picked, and the cards it lists, under a title saying whose they are
  const scope = demo.querySelector<HTMLElement>("[data-scope]");
  const seg = scope?.querySelector<HTMLElement>(".seg");
  const title = scope?.querySelector<HTMLElement>("[data-scope-title]");
  const none = demo.querySelector<HTMLElement>("[data-none]");
  const root = rows[0]?.dataset.node ?? "";
  let picked = "";
  let wide = false;

  /** The cards for what's picked, Picked or All, and the title over them. */
  const list = () => {
    if (!scope) {
      return;
    }
    let shown = 0;
    for (const change of changes) {
      change.hidden = !listed(nodesOf(change), picked, root, wide);
      shown += change.hidden ? 0 : 1;
    }
    if (none) {
      none.hidden = shown > 0;
    }
    if (seg) {
      seg.hidden = picked === "loose";
    }
    const row = rows.find((each) => each.dataset.node === picked);
    if (title) {
      title.textContent =
        (picked === "loose" && scope.dataset.loose) ||
        (wide && scope.dataset.all) ||
        (picked && picked !== root && row?.querySelector(".nm")?.textContent) ||
        (scope.dataset.flow ?? "");
    }
  };

  const pick = (id: string) => {
    picked = id;
    for (const row of rows) {
      const on = row.dataset.node === id;
      row.classList.toggle("sel", on);
      row.classList.remove("linked");
      row.setAttribute("aria-selected", String(on));
    }
    // Its changes lit, unless they are all the view lists
    const lit = new Set(id && (wide || !scope) ? changesOf(id) : []);
    for (const change of changes) {
      change.classList.toggle("sel", lit.has(change));
    }
    list();
  };

  /** A change pressed: it alone lit, and the rows of the nodes that explain it; what's picked, and so the cards listed, stay. */
  const light = (change: HTMLElement) => {
    for (const each of changes) {
      each.classList.remove("sel");
    }
    const ids = nodesOf(change);
    for (const row of rows) {
      const id = row.dataset.node ?? "";
      row.classList.toggle(
        "linked",
        ids.size > 0 ? ids.has(id) : id === "loose"
      );
    }
    change.classList.add("sel");
  };

  /** The changes of these nodes ("loose", the code no node explains) reviewed, or not. */
  const markNodes = (ids: string[], done: boolean) => {
    for (const change of new Set(ids.flatMap(changesOf))) {
      mark(change, done);
    }
    draw();
  };

  demo.addEventListener("click", (event) => {
    const target = event.target as Element;
    const nodeCheck = target.closest<HTMLElement>("[data-check]");
    const changeCheck = target
      .closest<HTMLElement>("[data-check-change]")
      ?.closest<HTMLElement>("[data-change]");
    const fold = target.closest<HTMLElement>(".ch-fold");
    const row = target.closest<HTMLElement>(".grp[data-node]");
    const change = target.closest<HTMLElement>("[data-change]");
    if (target.closest("[data-approve]")) {
      return;
    }
    if (nodeCheck) {
      const own = changesOf(nodeCheck.dataset.check ?? "");
      const done = !own.every(isDone);
      for (const each of own) {
        mark(each, done);
      }
      draw();
    } else if (changeCheck) {
      mark(changeCheck, !isDone(changeCheck));
      draw();
    } else if (row && !target.closest(".tm.can")) {
      pick(row.dataset.node ?? "");
    } else if (change) {
      if (fold) {
        const open = !change.classList.contains("open");
        change.classList.toggle("open", open);
        fold.setAttribute("aria-expanded", String(open));
      }
      light(change);
    }
  });
  demo.addEventListener("keydown", (event) => {
    const row = event.target as HTMLElement;
    // The keys' own, where they take Enter and Space (motions.ts)
    if (
      !event.defaultPrevented &&
      row.matches(".grp[data-node]") &&
      (event.key === "Enter" || event.key === " ")
    ) {
      event.preventDefault();
      pick(row.dataset.node ?? "");
    }
  });
  seg?.addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLElement>(
      "[data-wide]"
    );
    if (button) {
      wide = button.dataset.wide === "true";
      slideTo(seg, button);
      pick(picked);
    }
  });
  const shown = seg?.querySelector<HTMLElement>("[aria-pressed='true']");
  if (seg && shown) {
    slideTo(seg, shown);
  }
  approve?.addEventListener("click", () => {
    if (approve.hasAttribute("disabled")) {
      return;
    }
    approve.classList.add("approved");
    approve.toggleAttribute("disabled", true);
    if (label) {
      label.textContent = label.dataset.doneLabel ?? "";
    }
  });

  return {
    markNodes,
    pick,
    reset: () => {
      for (const change of changes) {
        mark(change, false);
      }
      pick("");
      approve?.classList.remove("approved", "primary");
      if (label) {
        label.textContent = approveSaid;
      }
      draw();
    },
  };
};
