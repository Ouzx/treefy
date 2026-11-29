import { batch, signal } from "@preact/signals";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";

import { SAMPLE, STEPS } from "../lib/tour";
import { zoomOf } from "../lib/util";
import { snapshot } from "../source";
import {
  go,
  name,
  names,
  open,
  project,
  route,
  set,
  settings,
  src,
} from "../store";
import type { Route } from "../store";
import type { Snapshot } from "../types";
import { Book, X } from "./icons";
import { typing } from "./Review";

/** The tour's step on screen, while it runs; and the Tours dialog, which lists every step. */
export const touring = signal<number | undefined>(undefined);
export const toursOpen = signal(false);

/** The app's tour runs in the app treefy app serves, never in a snapshot page, which is a sample itself and holds no other. */
export const canTour = () => !window.TREEFY_SNAPSHOT;

/** What the app showed before the tour, to put back after it. */
let before:
  | { src: typeof src.value; names: string[]; name: string; route: Route }
  | undefined;

/**
 * Starts the tour at a step: the app shows the sample bundled with it, tea-timer, read like a snapshot page with no server, until
 * the tour ends. Your repos, reviews and notes stay as they were.
 */
export async function startTour(at = 0) {
  set({ toured: true });
  if (import.meta.env.MODE === "page" || !canTour()) {
    return;
  }
  if (!before) {
    // Kept before the sample loads, so a second press while it does starts no second tour over the first
    before = {
      src: src.value,
      names: names.value,
      name: name.value,
      route: route.value,
    };
    const data = (await import("../sample.json"))
      .default as unknown as Snapshot;
    batch(() => {
      src.value = snapshot(data);
      names.value = [SAMPLE];
    });
    await open(SAMPLE);
  }
  step(at);
}

function step(i: number) {
  touring.value = i;
  go(STEPS[i]!.route);
}

/** Ends the tour: your repo back as it was, at the place you left. */
export async function endTour() {
  const was = before;
  touring.value = undefined;
  before = undefined;
  if (!was) {
    return;
  }
  batch(() => {
    src.value = was.src;
    names.value = was.names;
  });
  if (was.name) {
    await open(was.name);
  } else {
    batch(() => ((name.value = ""), (project.value = undefined)));
  }
  go(was.route);
}

/** The tour on screen: a ring round the part a step points at, and a card beside it with back, next and close. */
export function Tour() {
  const i = touring.value;
  const card = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<DOMRect>();
  const [size, setSize] = useState({ w: 340, h: 160 });
  const stop = i === undefined ? undefined : STEPS[i];
  // The part it points at, wherever it is as the page draws and scrolls
  useEffect(() => {
    if (!stop) {
      return;
    }
    let f = 0;
    let last = "";
    const look = () => {
      const el = document.querySelector(stop.target);
      const r = el?.getBoundingClientRect();
      const key = r ? `${r.x},${r.y},${r.width},${r.height}` : "";
      if (key !== last) {
        last = key;
        setBox(r && r.width ? r : undefined);
      }
      f = requestAnimationFrame(look);
    };
    look();
    return () => cancelAnimationFrame(f);
  }, [stop]);
  useLayoutEffect(() => {
    const c = card.current;
    if (c && (c.offsetWidth !== size.w || c.offsetHeight !== size.h)) {
      setSize({ w: c.offsetWidth, h: c.offsetHeight });
    }
  });
  useEffect(() => {
    if (i === undefined) {
      return;
    }
    const keys = (e: KeyboardEvent) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) {
        return;
      }
      const to =
        e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : -2;
      if (e.key === "Escape") {
        void endTour();
      } else if (to >= 0 && to < STEPS.length) {
        step(to);
      } else {
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    addEventListener("keydown", keys, true);
    return () => removeEventListener("keydown", keys, true);
  }, [i]);
  if (i === undefined || !stop) {
    return null;
  }
  // In the page's own pixels, as the app's size zooms it; the card below the part, else above it, else inside its foot
  const z = zoomOf();
  const [vw, vh] = [innerWidth / z, innerHeight / z];
  const r = box && {
    x: box.x / z,
    y: box.y / z,
    w: box.width / z,
    h: box.height / z,
  };
  const gap = 12;
  const top = r
    ? r.y + r.h + gap + size.h <= vh - 8
      ? r.y + r.h + gap
      : r.y - gap - size.h >= 8
        ? r.y - gap - size.h
        : Math.min(r.y + r.h, vh) - size.h - 16
    : vh / 2 - size.h / 2;
  const left = Math.max(
    8,
    Math.min(r ? r.x : vw / 2 - size.w / 2, vw - size.w - 8)
  );
  return (
    <>
      {r && (
        <div
          class="tour-ring"
          aria-hidden="true"
          style={{
            left: `${r.x - 4}px`,
            top: `${r.y - 4}px`,
            width: `${r.w + 8}px`,
            height: `${r.h + 8}px`,
          }}
        />
      )}
      <div
        ref={card}
        key={i}
        class="tour-card"
        role="dialog"
        aria-label={`The app's tour: ${stop.title}`}
        style={{ left: `${left}px`, top: `${Math.max(8, top)}px` }}
      >
        <div class="tour-h">
          <span class="tour-n">
            {i + 1} of {STEPS.length}
          </span>
          <span class="faint">on {SAMPLE}, a made-up repo</span>
          <span class="spacer" />
          <button
            type="button"
            class="iconbtn sm"
            aria-label="Close the tour"
            title="Close the tour (esc)"
            onClick={() => void endTour()}
          >
            <X size={14} />
          </button>
        </div>
        <h3>{stop.title}</h3>
        <p>{stop.text}</p>
        <div class="tour-f">
          <button
            type="button"
            class="btn small ghost"
            onClick={() => (toursOpen.value = true)}
          >
            <Book size={14} /> All steps
          </button>
          <span class="spacer" />
          {i > 0 && (
            <button
              type="button"
              class="btn small ghost"
              onClick={() => step(i - 1)}
            >
              Back
            </button>
          )}
          <button
            type="button"
            class="btn small primary"
            onClick={() =>
              i + 1 < STEPS.length ? step(i + 1) : void endTour()
            }
          >
            {i + 1 < STEPS.length ? "Next" : "Done"}
          </button>
        </div>
      </div>
    </>
  );
}

/** Offered once, beside the review session's button: a short tour. No says where to find it later, then goes for good. */
export function TourOffer() {
  const [later, setLater] = useState(false);
  if (
    !canTour() ||
    touring.value !== undefined ||
    (settings.value.toured && !later) ||
    names.value.length === 0
  ) {
    return null;
  }
  if (later) {
    return (
      <div class="tour-offer" role="status">
        You can find it later in the box (⌘K) and under the keys (?): Tours.
      </div>
    );
  }
  return (
    <div class="tour-offer" role="dialog" aria-label="A tour of the app">
      <span>Take a short tour?</span>
      <button
        type="button"
        class="btn small ghost"
        onClick={() => {
          setLater(true);
          set({ toured: true });
          setTimeout(() => setLater(false), 3000);
        }}
      >
        No
      </button>
      <button
        type="button"
        class="btn small primary"
        onClick={() => void startTour()}
      >
        Yes
      </button>
    </div>
  );
}

/** Every step of the tour by its title, as a docs section: each starts the tour there. */
export function ToursDialog() {
  const close = () => (toursOpen.value = false);
  const go = (i: number) => {
    close();
    void startTour(i);
  };
  return (
    <div
      class="scrim"
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <div class="modal" role="dialog" aria-label="Tours">
        <div class="mh">
          <Book />
          <h2>Tours</h2>
          <span class="spacer" />
          <kbd>esc</kbd>
        </div>
        <div class="mb">
          <p class="faint tours-intro">
            A tour of the app on {SAMPLE}, a small made-up repo bundled with it:
            your repos stay as they are. Each step starts it there.
          </p>
          <h4>The app</h4>
          <ol class="tours">
            {STEPS.map((s, i) => (
              <li key={s.title}>
                <button type="button" onClick={() => go(i)}>
                  <span class="tour-n">{i + 1}</span>
                  <span>
                    <b>{s.title}</b>
                    <span class="faint">{s.text}</span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  );
}
