/**
 * The tree motions, as the app's Review takes them (apps/local/app/shared/keys.ts#KEYS, ADR-081, ADR-092), in the section's review demo
 * (ReviewView.astro, `keys`): W and S move the pick along the tree's rows, Space marks what's picked reviewed and never unmarks,
 * Enter twice within 400 ms marks the whole node, the node and every row under it, and Backspace twice unmarks it. Only while the
 * demo has focus, a click into it or a Tab to it: the listener is the demo's, never the page's. A button keeps its own Space and
 * Enter. The strip at the demo's foot names the keys as caps, each pressed as its key is.
 */
export const KEYS = {
  down: "s",
  mark: " ",
  markNode: "Enter",
  unmarkNode: "Backspace",
  up: "w",
} as const;

export type Motion = keyof typeof KEYS;

const BY_KEY = new Map<string, Motion>(
  Object.entries(KEYS).map(([motion, key]) => [key, motion as Motion])
);

/** A key's motion; none for a chord, whose Ctrl, Alt, ⌘ or Shift is the browser's or another key's. */
export const motionOf = (
  event: Pick<
    KeyboardEvent,
    "key" | "ctrlKey" | "altKey" | "metaKey" | "shiftKey"
  >
): Motion | undefined =>
  event.ctrlKey || event.altKey || event.metaKey || event.shiftKey
    ? undefined
    : BY_KEY.get(event.key.length === 1 ? event.key.toLowerCase() : event.key);

/** Whether a press is the second of two: the same key on the same thing, within 400 ms of the first (the app's `twice`). */
export const twice = (
  last: { what: string; at: number } | undefined,
  what: string,
  at: number
) => last !== undefined && last.what === what && at - last.at <= 400;

/** W or S from `i` among `n` rows, stopping at the ends; from none picked (-1), the first going down, the last going up. */
export const stepTo = (n: number, i: number, down: boolean) => {
  const from = down ? -1 : n;
  const j = (i === -1 ? from : i) + (down ? 1 : -1);
  return j >= 0 && j < n ? j : undefined;
};

/** A whole node: the row at `at` and every row after it that sits deeper, by the rows' depths in order. */
export const subtree = (depths: readonly number[], at: number): number[] => {
  const rows = [at];
  const depth = depths[at] ?? 0;
  for (let i = at + 1; (depths[i] ?? -1) > depth; i += 1) {
    rows.push(i);
  }
  return rows;
};

/** What the review's checks give the keys (review.ts#bindReview). */
export interface Checks {
  pick: (id: string) => void;
  markNodes: (ids: string[], done: boolean) => void;
}

/** Whether this is a Mac, as the app tells (apps/local/app/shared/keys.ts#isMac). */
const isMac = () =>
  /mac|iphone|ipad/iu.test(
    (navigator as { userAgentData?: { platform?: string } }).userAgentData
      ?.platform ?? navigator.platform
  );

/** Plays a class's animation once on an element, from its start, even when it is still playing. */
const play = (el: Element | null | undefined, name: string) => {
  if (!el) {
    return;
  }
  el.classList.remove(name);
  // Read a box, so taking the class off and putting it back starts the animation again
  void (el as HTMLElement).offsetWidth;
  el.classList.add(name);
};

/** Binds the tree motions to a review demo and its key strip. */
export const bindMotions = (
  demo: HTMLElement,
  strip: HTMLElement | null,
  checks: Checks
) => {
  // The tree's rows, folded ones too, for a whole node; then the row of the code no node explains
  const treeRows = [
    ...demo.querySelectorAll<HTMLElement>(
      ".rv-flow > .ftree:not(.rv-loose) .grp[data-node]"
    ),
  ];
  const all = [...demo.querySelectorAll<HTMLElement>(".grp[data-node]")];
  const shown = () => all.filter((row) => !row.classList.contains("gone"));
  const note = strip?.querySelector<HTMLElement>("[data-keys-note]");
  const cap = (motion: Motion) =>
    strip?.querySelector<HTMLElement>(`[data-motion="${motion}"]`);
  let last: { what: string; at: number } | undefined;
  let armed: number | undefined;
  let quiet: number | undefined;

  // On a Mac, the keys as its keyboard names them, as the app draws them
  if (isMac()) {
    for (const key of strip?.querySelectorAll<HTMLElement>("[data-mac]") ??
      []) {
      key.textContent = key.dataset.mac ?? key.textContent;
    }
  }

  /** The row the keys act on: the one focused, else the one picked. */
  const current = () => {
    const focused =
      document.activeElement?.closest<HTMLElement>(".grp[data-node]");
    return focused && demo.contains(focused)
      ? focused
      : (demo.querySelector<HTMLElement>(".grp[data-node].sel") ?? undefined);
  };

  /** Picks a row and gives it the keys: its tree's one tab stop, focused and in view. */
  const go = (row: HTMLElement) => {
    checks.pick(row.dataset.node ?? "");
    const tree = row.closest(".ftree");
    for (const other of tree?.querySelectorAll<HTMLElement>(".grp[tabindex]") ??
      []) {
      other.tabIndex = other === row ? 0 : -1;
    }
    row.focus({ preventScroll: true });
    row.scrollIntoView({
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
      block: "nearest",
    });
  };

  /** The node ids a whole node covers: a tree row's and every row under it; the code no node explains alone. */
  const wholeOf = (row: HTMLElement) => {
    const at = treeRows.indexOf(row);
    if (at === -1) {
      return [row.dataset.node ?? ""];
    }
    return subtree(
      treeRows.map((r) => Number(r.dataset.depth)),
      at
    ).map((i) => treeRows[i]?.dataset.node ?? "");
  };

  /** Says, a moment after a lone Enter or Backspace, that it takes two. */
  const say = (text: string) => {
    if (!note) {
      return;
    }
    window.clearTimeout(quiet);
    note.textContent = text;
    quiet = window.setTimeout(() => {
      note.textContent = "";
    }, 2400);
  };

  /** Enter or Backspace: the first waits, its second cap lit; a second within 400 ms on the same node turns the whole node. */
  const byTwos = (motion: "markNode" | "unmarkNode", row: HTMLElement) => {
    const what = `${motion} ${row.dataset.node}`;
    const now = performance.now();
    const pair = cap(motion);
    window.clearTimeout(armed);
    pair?.classList.remove("armed");
    if (twice(last, what, now)) {
      last = undefined;
      if (note) {
        note.textContent = "";
      }
      play(pair, "done");
      checks.markNodes(wholeOf(row), motion === "markNode");
      play(row, "turned");
      return;
    }
    last = { at: now, what };
    go(row);
    play(pair, "armed");
    armed = window.setTimeout(() => {
      pair?.classList.remove("armed");
      say(note?.dataset.twice ?? "");
    }, 420);
  };

  demo.addEventListener(
    "keydown",
    (event) => {
      const motion = motionOf(event);
      const target = event.target as Element;
      // A button keeps its own Space and Enter
      const button =
        target.closest("button") !== null &&
        (motion === "mark" || motion === "markNode");
      if (!motion || button) {
        if (event.key !== "Shift") {
          last = undefined;
        }
        return;
      }
      event.preventDefault();
      play(strip?.querySelector(`[data-hit="${motion}"]`), "hit");
      const row = current();
      if (motion === "up" || motion === "down") {
        last = undefined;
        const rows = shown();
        const to = stepTo(
          rows.length,
          row ? rows.indexOf(row) : -1,
          motion === "down"
        );
        const next = to === undefined ? undefined : rows[to];
        if (next) {
          go(next);
        } else {
          // At an end: what's picked blinks, as the app's does
          play(row, "edge");
        }
      } else if (motion === "mark") {
        last = undefined;
        if (row) {
          go(row);
          checks.markNodes([row.dataset.node ?? ""], true);
          play(row, "turned");
        }
      } else {
        // With none picked, the flow's root, as the app's
        const node = row ?? treeRows[0];
        if (node) {
          byTwos(motion, node);
        }
      }
    },
    // Before the review's own Enter and Space on a row, which pick it
    { capture: true }
  );
};
