import { batch, effect } from "@preact/signals";
import { render } from "preact";

import { watchPicture } from "./modules/background/picture";
import { keepSynced } from "./modules/prs/Prs";
import { load } from "./modules/record/recorder";
import { came, scrollFor, watchPages } from "./modules/shell/pages";
import { watchRing } from "./modules/shell/ring";
import { Shell } from "./modules/shell/Shell";
import { Unreached } from "./modules/shell/Unreached";
import { watchTime } from "./modules/time/clock";
import { appWindow, browserKey } from "./shared/appwin";
import { letGo } from "./shared/camera";
import { watchFront } from "./shared/front";
import { color, warm } from "./shared/highlight";
import { lightChips, lightSelections } from "./shared/lit";
import {
  pushes,
  restore,
  spotsOf,
  Steps,
  travel,
  watchMoves,
  yourMove,
} from "./shared/nav";
import type { Spots } from "./shared/nav";
import { watchIcons } from "./shared/play";
import { wake } from "./shared/sound";
import { used } from "./shared/used";
import { store as kept } from "./shared/util";
import { leave } from "./shared/where";
import { api, runKey, snapshot } from "./source";
import {
  active,
  fromHash,
  home,
  isFilling,
  listen,
  loadReview,
  name,
  names,
  open,
  project,
  readFile,
  replace,
  route,
  settings,
  src,
  toast,
  toHash,
  startedWith,
  version,
} from "./store";
import type { Route } from "./store";
import type { Snapshot } from "./types";

import "./styles.css";

declare global {
  interface Window {
    TREEFY_SNAPSHOT?: Snapshot;
  }
}

const data = window.TREEFY_SNAPSHOT;
// The run's key, the link's or the one this tab kept for a reload (source.ts#runKey), gone from the address, as is the one-load
// code the server took
const link = new URL(location.href);
const key = data ? undefined : runKey(link, () => sessionStorage);
// The project the link names, as the server's POST /api/open sends one: it opens first
const asked = link.searchParams.get("project") ?? "";
if (["key", "once", "project"].some((p) => link.searchParams.has(p))) {
  link.searchParams.delete("key");
  link.searchParams.delete("once");
  link.searchParams.delete("project");
  history.replaceState(history.state, "", link);
}
src.value = data ? snapshot(data) : api(key);

// In the app window treefy app opened: no browser menu outside a field, our own menus kept, and none of the browser's shortcuts
// that break the app's feel; the dev server keeps the developer tools and the menu (shared/appwin.ts)
if (appWindow(location.search, !!data)) {
  // And every link out of the app goes to your own browser, not a tab in treefy's
  // Before what it's in hears of it, as an agent's words keep their presses from the card around them
  addEventListener("click", leave, true);
  addEventListener("auxclick", leave, true);
  const devtools = import.meta.env.DEV;
  addEventListener(
    "keydown",
    (e) => browserKey(e, devtools) && e.preventDefault(),
    true
  );
  addEventListener("contextmenu", (e) => {
    if (
      !devtools &&
      !(e.target as Element).closest?.(
        'input, textarea, select, [contenteditable="true"]'
      )
    ) {
      e.preventDefault();
    }
  });
}

// Where you are is a step of history: in the address for the local app, each move that goes somewhere a step back and forward
// retrace; a snapshot page (an artifact, a preview) keeps its steps in memory, as its frame's history isn't its own. Each step keeps
// the scroll of the panes it shows, put back as you return to it, while what it shows draws (shared/nav.ts)
// Kept in the tab's session storage too, so a step reloaded still finds its scroll (where storage is refused, in memory alone)
const spots = new Map<number, Spots>();
const KEPT = "treefy:spots:";
const find = (s: string) => document.querySelector<HTMLElement>(s);
const save = (id: number) => {
  const at = spotsOf(find);
  spots.set(id, at);
  try {
    sessionStorage.setItem(KEPT + id, JSON.stringify(at));
  } catch {
    // no storage: memory holds it for this page
  }
};
const stored = (id: number): Spots => {
  try {
    return JSON.parse(sessionStorage.getItem(KEPT + id) ?? "{}") as Spots;
  } catch {
    return {};
  }
};
// Scrolling, pressing or typing yourself ends a step's scroll being put back
watchMoves();
const putBack = (id: number) =>
  void restore(
    spots.get(id) ?? stored(id),
    find,
    () => new Promise((done) => requestAnimationFrame(done)),
    { stop: yourMove(), take: (pane) => letGo(pane as Element) }
  );
/** A page a tab went back to, its scroll kept with the page and not with a step: put back as a step's is (modules/shell/pages.ts). */
const arrive = (r: Route, id: number) => {
  const at = scrollFor(r);
  if (at) {
    spots.set(id, at);
    putBack(id);
  }
};
let last = route.value;
let first = true;
// Each step is in the project it was taken in, since a change's name alone is another's in another project. The tour's sample, its
// source swapped in for a while, is no step's: the steps under it stay in the project it covers
const own = src.value;
let here = "";
const projectNow = () => {
  const now = name.value;
  if (now && src.value === own) {
    here = now;
  }
  return here;
};
/** A step whose project is no longer served has nothing to show: Overview of the one open takes its place, saying so. */
const gone = (project: string) => {
  replace(home());
  toast(`${project} is no longer connected`);
};
/** Goes back or forward to a step: its route, and its project with it, opened again when another is open now. */
async function goTo(to: Route, project: string | undefined) {
  came(to);
  if (!project || project === here || src.value !== own) {
    if (toHash(to) !== toHash(route.value)) {
      route.value = to;
    }
  } else if (names.value.includes(project)) {
    // Together, so nothing sees the one project with the other's change
    await batch(() => {
      const opened = open(project);
      route.value = to;
      return opened;
    });
  } else {
    gone(project);
  }
}
if (data) {
  const steps = new Steps({ route: route.value, project: here });
  let popping = false;
  effect(() => {
    const r = route.value;
    const step = { route: r, project: projectNow() };
    if (!(popping || first || isFilling()) && pushes(last, r)) {
      save(steps.id());
      steps.to(step);
      arrive(r, steps.id());
    } else {
      steps.replace(step);
    }
    last = r;
    first = false;
  });
  const walk = (to: { route: Route; project: string } | undefined) => {
    if (to) {
      popping = true;
      const there = goTo(to.route, to.project);
      popping = false;
      const id = steps.id();
      void there.then(() => id === steps.id() && putBack(id));
    }
  };
  // Past its first or last step, a page opened on its own (a preview at /try) lets the browser go on to the page before; in a frame
  // (an artifact) the history is its host's, never walked from here
  const framed = self !== top;
  const take = (to: { route: Route; project: string } | undefined) => {
    walk(to);
    return to !== undefined || framed;
  };
  travel.back = () => (save(steps.id()), take(steps.back()));
  travel.forward = () => (save(steps.id()), take(steps.forward()));
  // The mouse's side buttons go back and forward in a page's history as their mouseup's default; here they walk its own steps
  addEventListener("mouseup", (e) => {
    if (
      (e.button === 3 || e.button === 4) &&
      (e.button === 3 ? travel.back : travel.forward)()
    ) {
      e.preventDefault();
    }
  });
} else {
  route.value = fromHash(location.hash) ?? home();
  // A page reloaded, not a link opened: it picks nothing
  if (history.state?.id !== undefined) {
    came(route.value);
  }
  // Each step's id and project, in its history state, which a reload keeps, each tab its own: the id is what its scroll is kept under
  // The one a link names at once, as a reload may come before it's open
  here = asked || (history.state?.project ?? "");
  let at: number = history.state?.id ?? Date.now();
  // Past the one reloaded, whatever the clock says now: two steps of one id, and Back stays where it is
  let made = Math.max(Date.now(), at + 1);
  history.replaceState({ id: at, project: here }, "");
  effect(() => {
    const r = route.value;
    const h = toHash(r);
    const step = { id: at, project: projectNow() };
    if (h !== location.hash && !(first || isFilling()) && pushes(last, r)) {
      // The page still shows the step it leaves: its scroll kept before the next draws
      save(at);
      history.pushState({ ...step, id: (at = made++) }, "", h);
      arrive(r, at);
    } else if (h !== location.hash || history.state?.project !== here) {
      history.replaceState(step, "", h);
    }
    last = r;
    first = false;
  });
  const back = () => {
    // A step back fires popstate, and hashchange after it: the step is taken once
    const id: number | undefined = history.state?.id;
    const project: string | undefined = history.state?.project;
    if (id === at) {
      return;
    }
    save(at);
    used({
      t: "history",
      way: id !== undefined && id < at ? "back" : "forward",
    });
    at = id ?? made++;
    if (id === undefined) {
      // A hash typed by hand: a step of its own, with an id now
      history.replaceState({ id: at, project: here }, "");
    }
    const step = at;
    void goTo(fromHash(location.hash) ?? route.value, project).then(
      () => at === step && putBack(step)
    );
  };
  // Alt and the arrows, the browser's own buttons and the mouse's side buttons (Chromium's default on their mouseup) all come here
  addEventListener("popstate", back);
  addEventListener("hashchange", back);
}

void (async () => {
  try {
    names.value = await src.value.projects();
  } catch (e) {
    names.value = [];
    // Why it can't, said as a page of the app's own look, with the command that starts a server
    render(
      <Unreached reason={e instanceof Error ? e.message : String(e)} />,
      document.getElementById("app")!
    );
    return;
  }
  watchRing(document);
  watchIcons(document);
  // A selection in code lights its other places on screen
  lightSelections();
  lightChips();
  // The chime's way out wakes as a press starts, so the chime a click brings rings on it
  for (const type of ["pointerdown", "keydown"]) {
    document.addEventListener(type, () => settings.value.sound && wake(), true);
  }
  // From the source the page started with: the tour's sample, swapped in later, has none
  void src.value
    .version?.()
    .then((v) => (version.value = v))
    .catch(() => {});
  void src.value
    .started?.()
    .then((n) => (startedWith.value = n))
    .catch(() => {});
  watchPicture();
  render(<Shell />, document.getElementById("app")!);
  // How you use it, written down while you ask for it (ADR-138)
  void load();
  // ?perf: each move's time against 100 ms, in a corner
  if (new URLSearchParams(location.search).has("perf")) {
    void import("./modules/perf/Perf").then((perf) => perf.start());
  }
  // The project the link asked for, else the one of the step this tab reloads, else the one opened last in this browser, while the
  // server still serves them; else the one it started with
  const last = kept.get<string>("treefy:project", "");
  const first =
    [asked, here, last].find((n) => names.value.includes(n)) ?? names.value[0];
  if (here && here !== asked && first !== here) {
    gone(here);
  }
  // Listening first: a tour started while the first repo reads swaps the source, and its sample has no events to listen to
  listen();
  watchPages();
  // The project open synced with its remote, as it opens and every five minutes (ADR-117)
  keepSynced();
  watchTime();
  watchFront((front) => void src.value.front?.(front).catch(() => {}));
  if (first) {
    await open(first);
  }
  // Once the page is idle: the grammars, then the files the review changes, colored ahead in the worker; a grammar's rules turn
  // into regular expressions as code first uses them, so real code readies them as a sample can't, and opening one of these is instant
  setTimeout(async () => {
    warm();
    const entry = active.value;
    const r = entry
      ? await loadReview(entry).catch(() => undefined)
      : undefined;
    for (const f of (r?.files ?? [])
      .filter((x) => !x.binary && x.status !== "deleted")
      .slice(0, 6)) {
      const text = await readFile(f.path, { entry: entry!, side: "head" });
      if (text) {
        color(f.path, text.replace(/\n$/, ""), () => {});
      }
    }
    // And the first tree docs, which the Docs tab and the flows open: Markdown's grammar is the slowest to ready
    for (const d of project.value?.catalog.flows.slice(0, 2) ?? []) {
      const text = await readFile(d.path);
      if (text) {
        color(d.path, text.replace(/\n$/, ""), () => {});
      }
    }
  }, 1200);
})();
