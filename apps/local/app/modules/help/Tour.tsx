import { batch, effect, signal } from "@preact/signals";
import { useEffect, useLayoutEffect, useState } from "preact/hooks";

import { Seg } from "../../shared/bits";
import { holds, wordsOf } from "../../shared/found";
import { Book, Check, X } from "../../shared/icons";
import { inField, which } from "../../shared/keys";
import type { Action } from "../../shared/keys";
import { useLayer } from "../../shared/Modal";
import { Keyed, Keys, tip } from "../../shared/Tip";
import { keysOf, SAMPLE, TOURS } from "../../shared/tour";
import { store, zoomOf } from "../../shared/util";
import { snapshot } from "../../source";
import {
  helpOpen,
  name,
  names,
  open,
  project,
  replace,
  route,
  sessionOpen,
  set,
  settings,
  src,
  tourHere,
} from "../../store";
import type { Route } from "../../store";
import type { Snapshot } from "../../types";

/** The tour's step on screen, while it runs. */
export const touring = signal<number | undefined>(undefined);
/** The help dialog's tab, the legend's (first), the keys' or the tours'; and the tour the Tours tab shows, by its place among the tours. */
export const helpTab = signal<"legend" | "keys" | "tours">("legend");
export const tourTab = signal(0);
/** The help dialog on its Tours tab, at a tour: from the box, a tour's end and its card. */
export function openTours(tour = tourTab.value) {
  batch(() => {
    tourTab.value = tour;
    helpTab.value = "tours";
    helpOpen.value = true;
  });
}
/** The tours finished to their last step, kept in this browser. Ending early doesn't count. */
export const toursDone = signal(store.get<string[]>("treefy:tours-done", []));
effect(() => store.set("treefy:tours-done", toursDone.value));
export const doneWith = (done: string[], tour: string) =>
  done.includes(tour) ? done : [...done, tour];

/** Which tour runs: its place among the tours, the app's or its keys'. */
const tourAt = signal(0);
const stepsNow = () => TOURS[tourAt.value]!.steps;

/** The app's tour runs in the app treefy app serves, never in a snapshot page, which is a sample itself and holds no other. */
export const canTour = () => !window.TREEFY_SNAPSHOT;

/** What the app showed before the tour, to put back after it. */
let before:
  | {
      src: typeof src.value;
      names: string[];
      name: string;
      route: Route;
      session: boolean;
    }
  | undefined;

/**
 * Starts the tour at a step: the app shows the sample bundled with it, tea-timer, read like a snapshot page with no server, until
 * the tour ends. Your repos, reviews and notes stay as they were.
 */
export async function startTour(at = 0, tour = 0) {
  set({ toured: true });
  tourAt.value = tour;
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
      session: sessionOpen.value,
    };
    const data = (await import("../../sample.json"))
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
  tourHere.value = { name: TOURS[tourAt.value]!.name, step: i };
  // The card's buttons give up focus, so the Space a step teaches does its work, not press Next again
  const at = document.activeElement;
  if (at instanceof HTMLElement && at.closest(".tour-card")) {
    at.blur();
  }
  // In place, not a step of history: back after the tour doesn't walk your repo through the sample's routes
  replace(stepsNow()[i]!.route);
  sessionOpen.value = !!stepsNow()[i]!.session;
}

/** Ends the tour: your repo back as it was, at the place you left. Finished, it counts as done and shows the tours again. */
export async function endTour(finished = false) {
  const was = before;
  const tour = TOURS[tourAt.value]!.name;
  touring.value = undefined;
  tourHere.value = undefined;
  before = undefined;
  if (!was) {
    return;
  }
  batch(() => {
    src.value = was.src;
    names.value = was.names;
    sessionOpen.value = was.session;
  });
  if (was.name) {
    await open(was.name);
  } else {
    batch(() => ((name.value = ""), (project.value = undefined)));
  }
  replace(was.route);
  if (finished) {
    toursDone.value = doneWith(toursDone.value, tour);
    openTours(tourAt.value);
  }
}

/**
 * The tour on screen: a ring that moves to the part a step points at, and a card that stays in one place, bottom left, with back,
 * next and close and their keys. A key a step shows works there as in the app, and the card notices it quietly.
 */
export function Tour() {
  const i = touring.value;
  const [box, setBox] = useState<DOMRect>();
  const [tried, setTried] = useState<Action>();
  const steps = stepsNow();
  const stop = i === undefined ? undefined : steps[i];
  useLayer(i !== undefined, () => void endTour());
  useEffect(() => setTried(undefined), [i]);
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
  // As the step shows, before the paint: pressed twice fast, it goes on twice
  useLayoutEffect(() => {
    if (i === undefined || !stop) {
      return;
    }
    const shown = keysOf(stop);
    const keys = (e: KeyboardEvent) => {
      // A dialog over the tour, or a field, keeps its keys
      if (inField(e) || document.querySelector(".scrim")) {
        return;
      }
      const k = which(e, ["out", "in"]);
      if (k) {
        const to = k === "in" ? i + 1 : i - 1;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (to >= stepsNow().length) {
          void endTour(true);
        } else if (to >= 0) {
          step(to);
        }
        return;
      }
      // The step's own keys go on to the app, which does what they do; the card only notices
      const own = which(e, shown);
      if (own) {
        setTried(own);
      }
    };
    addEventListener("keydown", keys, true);
    return () => removeEventListener("keydown", keys, true);
  }, [i]);
  if (i === undefined || !stop) {
    return null;
  }
  // In the page's own pixels, as the app's size zooms it
  const z = zoomOf();
  const r = box && {
    x: box.x / z,
    y: box.y / z,
    w: box.width / z,
    h: box.height / z,
  };
  const last = i + 1 === steps.length;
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
        class={`tour-card ${r && (r.y + r.h / 2) * z > innerHeight / 2 ? "up" : ""}`}
        role="dialog"
        aria-label={`The app's tour: ${stop.title}`}
      >
        <div class="tour-h">
          <span class="tour-n">
            {i + 1} of {steps.length}
          </span>
          <span class="faint">on {SAMPLE}, a made-up repo</span>
          <span class="spacer" />
          <button
            type="button"
            class="iconbtn sm"
            aria-label="Close the tour"
            {...tip("Close the tour", "close")}
            onClick={() => void endTour()}
          >
            <X size={14} />
          </button>
        </div>
        <div class="tour-body" key={i}>
          <h3>{stop.title}</h3>
          <p>
            <Keyed text={stop.text} />
          </p>
          {last && (
            // Set as it's pressed, so the keys show on the page around the card at once (ADR-141)
            <div class="tour-ask" role="group" aria-labelledby="tour-ask">
              <span id="tour-ask">Show the keys on the buttons?</span>
              <Seg
                value={settings.value.showKeys ? "yes" : "no"}
                onChange={(v) => set({ showKeys: v === "yes" })}
                options={[
                  { value: "yes", label: "Yes" },
                  { value: "no", label: "No" },
                ]}
              />
            </div>
          )}
          {tried && (
            <p class="tour-ack" role="status">
              <Check size={12} /> That's <Keys k={tried} />: it works here as
              anywhere in the app.
            </p>
          )}
        </div>
        <div class="tour-f">
          <button
            type="button"
            class="btn small ghost"
            onClick={() => openTours(tourAt.value)}
          >
            <Book size={14} /> All steps
          </button>
          <span class="spacer" />
          {i > 0 && (
            <button
              type="button"
              class="btn small ghost"
              onClick={() => step(i - 1)}
              {...tip("The step before", "out")}
            >
              Back
            </button>
          )}
          <button
            type="button"
            class="btn small primary"
            onClick={() => (last ? void endTour(true) : step(i + 1))}
            {...tip(last ? "End the tour" : "The next step", "in")}
          >
            {last ? "Done" : "Next"}
            <Keys k="in" />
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
        <Keyed text="You can find it later in the box, [[box]], and under the keys, [[help]]: Tours." />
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

/** What Help's search finds in the tours: their steps, each started by a press as in the tab. */
export const toursFound = (typed: readonly string[]) =>
  TOURS.flatMap((t, k) =>
    t.steps.flatMap((s, i) =>
      holds(`${t.name} ${s.title} ${wordsOf(<Keyed text={s.text} />)}`, typed)
        ? [{ tour: t.name, k, i, title: s.title }]
        : []
    )
  );
/** Starts a tour at one of its steps, Help closed. */
export const startAt = (k: number, i: number) => {
  helpOpen.value = false;
  void startTour(i, k);
};

/**
 * The help dialog's Tours tab: a tab per tour, each listing its steps by their titles, as a docs section, each starting the tour
 * there; a finished one checked Done.
 */
export function ToursTab() {
  const k = TOURS[tourTab.value] ? tourTab.value : 0;
  const t = TOURS[k]!;
  const done = (name: string) => toursDone.value.includes(name);
  const go = (i: number) => startAt(k, i);
  return (
    <div class="mb">
      <p class="faint tours-intro">
        A tour of the app on {SAMPLE}, a small made-up repo bundled with it:
        your repos stay as they are. Each step starts it there.
      </p>
      <div class="tours-pick">
        <Seg
          value={String(k)}
          onChange={(v) => (tourTab.value = Number(v))}
          options={TOURS.map((x, i) => ({
            value: String(i),
            label: (
              <>
                {x.name}
                {done(x.name) && <Check size={12} class="tours-tick" />}
              </>
            ),
          }))}
        />
        {done(t.name) && (
          <span class="tours-done">
            <Check size={12} /> Done
          </span>
        )}
      </div>
      <ol class="tours" key={k}>
        {t.steps.map((s, i) => (
          <li key={s.title}>
            <button type="button" onClick={() => go(i)}>
              <span class="tour-n">{i + 1}</span>
              <span>
                <b>{s.title}</b>
                <span class="faint">
                  <Keyed text={s.text} />
                </span>
              </span>
            </button>
          </li>
        ))}
      </ol>
      <a
        class="tours-rick"
        href="https://www.youtube.com/watch?v=dQw4w9WgXcQ"
        target="_blank"
        rel="noreferrer noopener"
      >
        Don't press me
      </a>
    </div>
  );
}
