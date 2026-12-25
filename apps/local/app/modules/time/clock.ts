import { computed, signal, untracked } from "@preact/signals";

import { front } from "../../shared/front";
import { entryIn, prsHere } from "../../shared/prs";
import { Stretches, sumOf } from "../../shared/stretches";
import type { Span } from "../../shared/stretches";
import { active, name, project, route, src } from "../../store";
import type { Source } from "../../types";

/** How long with no key, wheel or pointer is still reading, in ms; a longer pause counts for nothing. */
export const PAUSE = 5 * 60_000;
/** How often what was read is told, in ms: at most this much is lost with the browser. */
const EVERY = 60_000;
/** The pages a change is read on. */
const READ: ReadonlySet<string> = new Set(["review", "wizard", "diff"]);

/** The change being read, by its project: none on another page, nor where none is kept (a snapshot, the tour's sample). */
const reading = computed(() => {
  const { view } = route.value;
  const entry = active.value;
  const s = src.value;
  return s.addTime && READ.has(view) && entry
    ? { s, name: name.value, entry }
    : undefined;
});

/** How long the change open was read in all, in ms, as far as it's settled: a pause under way counts once you're back from it. */
export const spent = signal<number | undefined>(undefined);

/** Counts the time you read each change in, while the window is in front (ADR-162), told as you go: no timer runs for it. */
export function watchTime() {
  let at: ReturnType<typeof reading.peek>;
  let t = new Stretches(PAUSE);
  let told = 0;
  // What isn't told yet, a request refused among it, told with the next
  let waits: Span[] = [];
  let known = 0;
  const show = () => {
    spent.value = at && known + sumOf(waits);
  };
  const tell = (of = at) => {
    told = Date.now();
    // With the clock set back meanwhile, what it said before is still to come: refused, and all told after with it
    waits = [...waits, ...t.take()].filter(([, to]) => to <= told);
    show();
    if (!of || !waits.length) {
      return;
    }
    const spans = waits;
    waits = [];
    const e = project.peek() && entryIn(project.peek()!, of.entry);
    const prs = (prsHere().get(of.entry) ?? []).flatMap((p) =>
      p.number
        ? [
            {
              number: p.number,
              title: p.title,
              ...(p.repo && { repo: p.repo }),
            },
          ]
        : []
    );
    const add = of.s.addTime as NonNullable<Source["addTime"]>;
    known += sumOf(spans);
    void add(
      of.name,
      { entry: of.entry, name: e?.label ?? of.entry.replace(/^\w+:/, ""), prs },
      spans
    ).then(
      (ms) => {
        if (of === at) {
          known = ms;
          show();
        }
      },
      () => {
        if (of === at) {
          known -= sumOf(spans);
          waits.unshift(...spans);
          show();
        }
      }
    );
  };
  // A sign of you: on a change, with the window in front
  const saw = () => {
    if (at && front.peek()) {
      const now = Date.now();
      t.saw(now);
      if (Math.abs(now - told) >= EVERY) {
        tell();
      }
    }
  };
  for (const type of ["pointermove", "pointerdown", "keydown", "wheel"]) {
    addEventListener(type, saw, { capture: true, passive: true });
  }
  front.subscribe((on) =>
    untracked(() => {
      if (on) {
        saw();
      } else {
        t.leave(Date.now());
        tell();
      }
    })
  );
  const read = (now: typeof at) => {
    if (now?.entry === at?.entry && now?.name === at?.name) {
      return;
    }
    // The one left has its last minutes, then the other starts from what it has
    t.leave(Date.now());
    tell(at);
    at = now;
    t = new Stretches(PAUSE);
    waits = [];
    known = 0;
    spent.value = undefined;
    if (!now) {
      return;
    }
    saw();
    void now.s.time?.(now.name, now.entry).then(
      (ms) => {
        if (at === now) {
          known = Math.max(known, ms);
          show();
        }
      },
      () => {}
    );
  };
  // Neither reads what it doesn't follow: PRs read again are no sign of you
  reading.subscribe((now) => untracked(() => read(now)));
}
