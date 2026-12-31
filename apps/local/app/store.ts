import { batch, computed, effect, signal } from "@preact/signals";
import type { Signal } from "@preact/signals";
import { marksFor, placeText, sumsIn } from "@treefy/core";
import type { Review } from "@treefy/core";

import { fromRoute } from "./shared/from";
import { asked, still } from "./shared/still";
import { used } from "./shared/used";
import {
  codeSize,
  MINIMAP_WIDE,
  paced,
  rowOf,
  sizeOf,
  store as kept,
} from "./shared/util";
import { applied, askedIn } from "./types";
import type {
  Anchor,
  Asked,
  Doubt,
  Marked,
  Note,
  NoteFrom,
  NoteKind,
  Project,
  ReviewChange,
  Reviewed,
  Session,
  Side,
  Source,
  Tour,
  Used,
} from "./types";

export type View =
  | "overview"
  | "review"
  | "wizard"
  | "docs"
  | "prs"
  | "files"
  | "diff"
  | "draw"
  | "time";
/** The views with a tab and a key: all but a drawn tree's page, reached by a paste or a link, and the timesheet, by its timer or the box. */
export type Tab = Exclude<View, "draw" | "time">;
export type Mode = "split" | "pr";
const VIEWS: View[] = [
  "overview",
  "review",
  "wizard",
  "prs",
  "files",
  "docs",
  "diff",
  "draw",
  "time",
];

/** Where the app stands: the view, and what it shows. */
export interface Route {
  view: View;
  /** The review entry (review, wizard, diff, atlas, files at a review's side). */
  entry?: string;
  /** The tree doc shown (review's flow, docs page). */
  doc?: string;
  /** A node id: in the review's diff tree, or in the docs page's tree. */
  node?: string;
  /** Review and Diff: the selected change's file. Files: the path shown. */
  file?: string;
  hunk?: number;
  mode?: Mode;
  line?: number;
  /** Files: the last line of the range `line` starts, as a note's picked lines. */
  to?: number;
  /** Files: a symbol to show, by the core's symbolLines. */
  symbol?: string;
  /** Files: a code search and its query, its sidebar searching instead of listing files. */
  find?: string;
  side?: Side;
  /** Wizard: the step shown, from 0. */
  step?: number;
  /** Wizard: what's picked in its step, by the key its cards, its words, its cases and its groups go by. */
  pick?: string;
  /** The PRs' atlas: the PR picked, pr:<number> or branch:<name>. */
  pr?: string;
  /** Review: the branch's commits shown, one (<rev>) or a range (<from>..<to>); all of them when left out. */
  commits?: string;
  /** Draw: the text whose trees it draws, by the id the server or the page keeps it under. */
  id?: string;
}

export const src = signal<Source>(null as unknown as Source);
export const names = signal<string[]>([]);
export const name = signal("");
export const project = signal<Project | undefined>(undefined);
export const failure = signal<string | undefined>(undefined);
export const route = signal<Route>({ view: "overview" });
export const reviews = signal<ReadonlyMap<string, Review>>(new Map());
export const loading = signal<ReadonlySet<string>>(new Set());
export const errors = signal<ReadonlyMap<string, string>>(new Map());
export const paletteOpen = signal(false);
/** What the box opens with, once: a key that asks for a scope sets it before opening it. */
export const boxQuery = signal("");
/** The version of treefy the app is, as its server or snapshot says: Settings show it. */
export const version = signal<string | undefined>(undefined);
/** The repo treefy app started with: every other one can be disconnected. */
export const startedWith = signal<string | undefined>(undefined);
export const helpOpen = signal(false);
export const settingsOpen = signal(false);
/** What the app says in passing, newest last; `out` while one eases away. */
export const toasts = signal<
  { id: number; text: string; kind: string; out?: boolean }[]
>([]);

/** The color themes, each a palette in light and dark (shared/palettes.css): treefy's own first, the tokens' look. */
export const COLORS = [
  {
    id: "treefy",
    name: "treefy",
    idea: "the default: quiet greys, a clear blue, GitHub's code colors",
  },
  {
    id: "kiln",
    name: "Kiln",
    idea: "warm: fired clay on paper, a copper accent",
  },
  {
    id: "tarn",
    name: "Tarn",
    idea: "cool: a mountain lake's slate and glacier blue",
  },
  {
    id: "sage",
    name: "Sage",
    idea: "calm: soft grey-green, its text a step quieter",
  },
  {
    id: "ink",
    name: "Ink",
    idea: "high contrast: black and white, text at 7:1",
  },
] as const;

/** The pictures treefy draws itself, places and then plain grounds, in the colors of the theme in use (modules/background/scenes.ts): the wood first, the default. */
export const PICTURES = [
  { id: "ours", name: "The wood" },
  { id: "lake", name: "The lake" },
  { id: "dunes", name: "The dunes" },
  { id: "north", name: "The north" },
  { id: "city", name: "The city" },
  { id: "deep", name: "The deep" },
  { id: "dots", name: "Dots" },
  { id: "grid", name: "Grid" },
  { id: "blobs", name: "Blobs" },
] as const;

/** How the app looks and behaves, kept in this browser. */
export interface Settings {
  theme: "system" | "light" | "dark";
  /** The color theme, a palette the theme picks the light or the dark of. */
  colors: (typeof COLORS)[number]["id"];
  /** The picture behind the app: one of treefy's own, yours, or none (modules/background, ADR-161). */
  picture: (typeof PICTURES)[number]["id"] | "yours" | "none";
  /** Its blur, in pixels. A new name since it came as 12: under the old one, a change of any other setting kept the 8 it came with too. */
  pictureBlur: number;
  /** One of treefy's own moves, slowly; off, it stands still, as yours always does. */
  moving: boolean;
  sound: boolean;
  volume: number;
  wrap: boolean;
  /** The code's font size, in pixels. */
  code: number;
  /**
   * The whole app's size, as the browser's zoom would make it: 1 is 100%; auto by the screen's width. A new name for the size kept
   * before, which was 100% unless picked, so every browser starts on auto.
   */
  scale: number | "auto";
  /** The app's tour was offered once: taken, or turned down. */
  toured: boolean;
  /** A tab's width in code, in spaces. */
  tabWidth: 2 | 4 | 8;
  /**
   * A card's lines: only those around the changes, a row opening the rest, or the whole file after the change with its changes in it.
   * Kept under a new name in round 17, when around the changes became the default again, so a whole file kept as round 10's default
   * reads as the new one; Alt and V switch it.
   */
  lines: "around" | "whole";
  /** A thin map at a card's right edge, its changes and your agent's marks, the view's place, a press going there: on a long card, every card, or none. */
  minimap: "auto" | "on" | "off";
  /** A PR's verdict given here sent to GitHub as your review: asked each time, always, or never (ADR-113). */
  ghVerdict: "ask" | "always" | "never";
  /** A PR's file whose every change is checked marked Viewed on GitHub, as your own, and unmarked when one is unchecked. */
  ghViewed: boolean;
  /** Reduce motion: nothing in the app moves, whatever the system asks for (shared/still.ts, ADR-170). */
  still: boolean;
  /** The app opens in zen: the top bar and the tabs folded away till its key brings them back (modules/shell/zen.ts). */
  zen: boolean;
  /** The review session's tab at the window's left edge; off, T, F4 and the box open the session (ADR-154). */
  sessionTab: boolean;
  // The Lab's (ADR-171): settings the calm overhaul dropped, under the names they had, so one set before it is there again
  /** Unchecking rings too, with sounds of its own. */
  unsound: boolean;
  /** After a check by a key, go on to the next thing to review. */
  advance: boolean;
  /** Reviewed changes show as one line until opened. */
  fold: boolean;
  /** A file's changes in a list each a card of its own, else one card. */
  split: boolean;
  /** Where a change's check sits in its header: at its right end, as GitHub's Viewed, or at its left, before its file. */
  check: "left" | "right";
  /** The space between lines, a multiple of the usual: trees, code, the files' rows and text. */
  space: number;
  /** How far a tree's level steps in, a multiple of the usual. */
  indent: number;
  /** What you read in a column of readable width in the middle, not the pane's whole width. */
  centered: boolean;
  /** The indentation every shown line of a change shares, left out, so deep code reads at the left. */
  dedent: boolean;
  /** One Space only waits; a second soon after marks what's picked, or unmarks it. */
  doubleSpace: boolean;
  /** How wide a card's minimap is (shared/util.ts#MINIMAP_WIDE). */
  minimapSize: keyof typeof MINIMAP_WIDE;
  /**
   * Of a file, what a step of the Wizard draws: only the function or the lines it names, in every step or in the ones after its file's
   * first, or all of its change (ADR-174).
   */
  stepPart: "every" | "later" | "never";
  /** Each button's key small on it, as its tooltip says it (shared/keycaps.css). */
  showKeys: boolean;
}
export const DEFAULTS: Settings = {
  theme: "system",
  colors: "treefy",
  picture: "ours",
  pictureBlur: 12,
  moving: false,
  sound: true,
  volume: 0.6,
  wrap: false,
  code: 13,
  scale: "auto",
  toured: false,
  tabWidth: 4,
  lines: "around",
  minimap: "auto",
  ghVerdict: "ask",
  ghViewed: true,
  still: false,
  zen: false,
  sessionTab: true,
  unsound: false,
  advance: true,
  fold: true,
  split: false,
  check: "right",
  space: 1.3,
  indent: 1.25,
  centered: false,
  dedent: true,
  doubleSpace: false,
  minimapSize: "m",
  stepPart: "every",
  showKeys: false,
};
/** The minimap's setting as kept: before round 15 a switch, on (a long card's) or off, read as Auto or Off, so no choice is lost. */
export const minimapOf = (
  kept: Settings["minimap"] | boolean | undefined
): Settings["minimap"] =>
  kept === true ? "auto" : kept === false ? "off" : (kept ?? DEFAULTS.minimap);
/** The picture as kept: one treefy no longer draws is the default. */
export const pictureOf = (kept: string | undefined): Settings["picture"] =>
  kept === "yours" || kept === "none"
    ? kept
    : (PICTURES.find((p) => p.id === kept)?.id ?? DEFAULTS.picture);
/** The picture's blur as kept: under its old name only a number picked, never the 8 it came with. */
export const blurOf = (kept: Partial<Settings> & { blur?: number }) =>
  kept.pictureBlur ??
  (kept.blur === 8 ? undefined : kept.blur) ??
  DEFAULTS.pictureBlur;
const keptSettings = kept.get<Partial<Settings>>("treefy:settings", {});
export const settings = signal<Settings>({
  ...DEFAULTS,
  theme: kept.get("treefy:theme", DEFAULTS.theme),
  ...keptSettings,
  code: codeSize(keptSettings.code ?? DEFAULTS.code),
  minimap: minimapOf(keptSettings.minimap),
  picture: pictureOf(keptSettings.picture),
  pictureBlur: blurOf(keptSettings),
});
/**
 * Changes settings, here and as this browser keeps them; kept, these alone, as another window may have changed others since, and one
 * never changed is to follow its default.
 */
export const set = (s: Partial<Settings>) => {
  kept.set("treefy:settings", {
    ...kept.get<Partial<Settings>>("treefy:settings", {}),
    ...s,
  });
  settings.value = { ...settings.value, ...s };
};

/** The screen's density, kept as the window moves to another screen or the browser zooms. */
const dpr = signal(typeof window === "undefined" ? 1 : devicePixelRatio);
if (typeof window !== "undefined") {
  const watch = () =>
    matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener(
      "change",
      () => ((dpr.value = devicePixelRatio), watch()),
      { once: true }
    );
  watch();
}
/** A code row's height, whole device pixels at the app's size and this screen (shared/util.ts#rowOf): what a long list counts by. */
export const rowHeight = computed(() =>
  rowOf(
    settings.value.code,
    settings.value.space,
    typeof screen === "undefined"
      ? 1
      : sizeOf(settings.value.scale, screen.width),
    dpr.value
  )
);

// A page that embeds the app (an artifact viewer) may set data-theme itself: only a theme this app set is cleared
let ours = false;
effect(() => {
  const s = settings.value;
  const root = document.documentElement;
  if (s.theme !== "system") {
    root.setAttribute("data-theme", s.theme);
  } else if (ours) {
    root.removeAttribute("data-theme");
  }
  ours = s.theme !== "system";
  if (s.colors === "treefy") {
    root.removeAttribute("data-colors");
  } else {
    root.setAttribute("data-colors", s.colors);
  }
  root.style.setProperty("--code-size", `${s.code}px`);
  root.style.setProperty("--tab", String(s.tabWidth));
  const size = sizeOf(s.scale, screen.width);
  root.style.zoom = size === 1 ? "" : String(size);
  root.style.setProperty("--zoom", String(size));
  root.style.setProperty("--row", `${rowHeight.value}px`);
  root.classList.toggle("wrap-code", s.wrap);
  root.style.setProperty("--space", String(s.space));
  root.style.setProperty("--indent", String(s.indent));
  root.style.setProperty("--mmw", `${MINIMAP_WIDE[s.minimapSize]}px`);
  root.classList.toggle("centered", s.centered);
  root.classList.toggle("show-keys", s.showKeys);
  asked.value = s.still;
  root.classList.toggle("still", still());
});
export const cycleTheme = () =>
  set({
    theme:
      settings.value.theme === "system"
        ? "light"
        : settings.value.theme === "light"
          ? "dark"
          : "system",
  });

/** A color theme picked: the page cross-fades to it, as a View Transition, at once where the system asks for less motion. */
export function pickColors(colors: Settings["colors"]) {
  const go = () => void set({ colors });
  if (document.startViewTransition && !still()) {
    document.startViewTransition(go);
  } else {
    go();
  }
}
/** The box's Switch color theme: the next palette, past the last to treefy's, saying which. */
export function cycleColors() {
  const at = COLORS.findIndex((c) => c.id === settings.value.colors);
  const next = COLORS[(at + 1) % COLORS.length]!;
  pickColors(next.id);
  toast(`Colors: ${next.name}, ${next.idea}`, "colors");
}

let next = 0;
export function toast(text: string, kind = text) {
  const id = ++next;
  // The same words again, while they show, start over: a key pressed at a list's end says so once; one of a kind takes the place of
  // the one of its kind, as a list's last change does its first
  toasts.value = [
    ...toasts.value.filter((t) => t.kind !== kind),
    { id, text, kind },
  ];
  setTimeout(
    () =>
      (toasts.value = toasts.value.map((t) =>
        t.id === id ? { ...t, out: true } : t
      )),
    2400
  );
  setTimeout(
    () => (toasts.value = toasts.value.filter((t) => t.id !== id)),
    2650
  );
}

/** A step a press took that a press can take back (K3): what it did, how to undo it, and how to take it again, if it can be. */
export interface Step {
  id: number;
  text: string;
  undo: () => unknown;
  redo?: () => unknown;
  /** Where it was taken: undone or redone, the app goes back there, so you see what changed. */
  at: Route;
  /** The change it was on, which the route may not name, as on Overview. */
  on?: string;
}
/** The steps taken, newest last, twenty at most; Ctrl or ⌘+Z takes the newest back. */
export const steps = signal<Step[]>([]);
/** The steps undone, newest last, that Ctrl or ⌘+Shift+Z (or +Y) takes again; a new step clears them, as editors do. */
const undone = signal<Step[]>([]);
/** Takes a step that can be undone, instead of asking first, quietly; with `redo`, one that can be taken again once undone. */
export function step(text: string, undo: () => unknown, redo?: () => unknown) {
  steps.value = [
    ...steps.value.slice(-19),
    { id: ++next, text, undo, redo, at: route.value, on: active.value },
  ];
  undone.value = [];
}
const PLACE = [
  "view",
  "entry",
  "doc",
  "node",
  "file",
  "hunk",
  "mode",
  "step",
] as const;
/**
 * Goes back where a step was taken, what changed picked there, then runs its half, so it writes to that change, which the route
 * names, not the one on screen; says what it did; true once done.
 */
async function retrace(s: Step, half: () => unknown, words: string) {
  if (PLACE.some((k) => route.value[k] !== s.at[k])) {
    go(s.at);
  }
  // Where the route names none, the change open is the first listed, and another may be by now
  if (active.value !== s.on) {
    patch({ entry: s.on });
  }
  try {
    await half();
  } catch (e) {
    toast(
      `Not ${words.toLowerCase()}: ${e instanceof Error ? e.message : String(e)}`
    );
    return false;
  }
  toast(`${words}: ${s.text}`);
  return true;
}
/**
 * Takes back the newest step, then goes back where it was taken, what it took back picked there, and says what it was; true once
 * done. A step that can't be undone says so.
 */
export async function undo() {
  const s = steps.value.at(-1);
  if (!s) {
    return false;
  }
  steps.value = steps.value.slice(0, -1);
  const done = await retrace(s, s.undo, "Undone");
  if (done && s.redo) {
    undone.value = [...undone.value, s];
  }
  return done;
}
/** Takes again the step undone last, as undo does it: there, what it took picked, said; true once done. */
export async function redo() {
  const s = undone.value.at(-1);
  if (!s?.redo) {
    toast("Nothing to redo");
    return false;
  }
  undone.value = undone.value.slice(0, -1);
  const done = await retrace(s, s.redo, "Redone");
  if (done) {
    steps.value = [...steps.value.slice(-19), s];
  }
  return done;
}

export const go = (r: Route) => (route.value = r);
/** The page the app opens on, and treefy's mark goes to. */
export const home = (): Route => ({ view: "overview" });
/** The texts drawn in this page, by id: the server's as read, and a snapshot page's own, which has no server to keep them. */
const drawings = new Map<string, string>();
/** Draws a text's trees on a page of their own: kept by the server for its run, else by the page; a step of its own. */
export async function draw(text: string) {
  const id = src.value.draw
    ? await src.value.draw(text)
    : `page-${drawings.size + 1}`;
  drawings.set(id, text);
  go({ view: "draw", id });
}
/** A drawn text by its id: this page's, else the server's; undefined once neither holds it. */
export const drawing = async (id: string) =>
  drawings.get(id) ?? (await src.value.drawn?.(id));
export const patch = (r: Partial<Route>) =>
  (route.value = { ...route.value, ...r });
// Each move is a step that back and forward retrace, except a page filling in its defaults
let filling = false;
/** Fills in what a page defaults to, in place: no step of its own to go back to. */
export const fill = (r: Partial<Route>) => {
  filling = true;
  try {
    patch(r);
  } finally {
    filling = false;
  }
};
export const isFilling = () => filling;
/** Goes to a route in place of the one on screen: no step of its own to go back to. */
export const replace = (r: Route) => {
  filling = true;
  try {
    go(r);
  } finally {
    filling = false;
  }
};

/**
 * A change on disk or in git, as the server tells it: the project, the review on screen and the notes are asked for again, and what
 * changed replaces them. `changes` counts them, for whatever else on screen wants to follow.
 */
export const changes = signal(0);
/** The entries a view draws besides the one open, as a PR's: once for each place that shows it. */
const drawn: string[] = [];
/** Reads a review a view shows besides the one open, and keeps it read while it's shown: until what this gives is called. */
export function showReview(entry: string) {
  drawn.push(entry);
  loadReview(entry).catch(() => {});
  return () => void drawn.splice(drawn.indexOf(entry), 1);
}
/** Whether an entry's review is on screen: every one on Overview, which sorts them all; else the one open and the ones drawn. */
const onScreen = (entry: string) =>
  route.value.view === "overview" ||
  entry === active.value ||
  drawn.includes(entry);
/** What was read for the entries not on screen, let go: read again once shown, from the server's copy first. */
function shed<T>(all: Signal<ReadonlyMap<string, T>>, keep = onScreen) {
  if ([...all.value.keys()].some((id) => !keep(id))) {
    all.value = new Map([...all.value].filter(([id]) => keep(id)));
  }
}
// The other reviews on screen, or whose read failed, read again as the server tells a change: at most a pass every few seconds, since
// an agent writing fast tells a change a second and each pass has the server build each of them again
const PASS = 3000;
const pass = paced(() => {
  for (const e of project.value?.entries ?? []) {
    if (
      e.target.kind !== "commit" &&
      e.id !== active.value &&
      (reviews.value.has(e.id) || errors.value.has(e.id))
    ) {
      void reread(e.id);
    }
  }
}, PASS);
export function listen() {
  /** Your review read again for a change to its file, and the rest for any other, no review built again for the first. */
  const hear = (told: { marks: boolean; rest: boolean }) => {
    if (told.marks) {
      loadMarks();
    }
    if (told.rest) {
      changed(name.value);
    }
  };
  // Told while the page is hidden, behind another tab or minimized: heard once it shows again, one time for all it missed
  let missed = { marks: false, rest: false };
  src.value.listen?.((p, marksOnly = false) => {
    if (p !== undefined && p !== name.value) {
      return;
    }
    // With no project named, anything may have changed, unheard
    const marks = marksOnly || p === undefined;
    if (document.hidden) {
      missed = {
        marks: missed.marks || marks,
        rest: missed.rest || !marksOnly,
      };
    } else {
      hear({ marks, rest: !marksOnly });
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      hear(missed);
      missed = { marks: false, rest: false };
    }
  });
}

/** What a change on disk asks for, as the server tells one, or as the page made one itself (a repo linked with no press). */
export function changed(p: string) {
  changes.value++;
  batch(() => {
    // A commit's review never changes
    const keep = (id: string) => onScreen(id) || id.startsWith("commit:");
    shed(reviews, keep);
    shed(errors, keep);
    shed(stale, keep);
    shed(tours);
    shed(prereviews);
  });
  void src.value
    .project(p, (x) => name.value === p && (project.value = x), true)
    .catch(() => {});
  // A review whose read failed too: the change may have fixed it
  // And one still being read, which may have been before the change
  const e = active.value;
  if (
    e &&
    [reviews.value, errors.value, loading.value].some((of) => of.has(e))
  ) {
    void reread(e);
  }
  void loadNotes(true);
  // And each tour and pre-review read here, and the doubts: one the agent wrote since, as asked, shows
  for (const t of tours.value.keys()) {
    void loadTour(t, true);
  }
  for (const t of prereviews.value.keys()) {
    void loadPrereview(t, true);
  }
  void loadDoubts();
  pass();
}

/**
 * Opens a project: forgets the last one's reviews, tours, notes and steps (an undo writes to the project open), reads the new one, and
 * keeps its name for the next load.
 */
export async function open(projectName: string) {
  batch(() => {
    // What's written there and unsent is there again as it opens (modules/session/draft.ts)
    noteRefs.value = [];
    nextKind.value = undefined;
    editing.value = undefined;
    noting.value = undefined;
    notesOf = "";
    notes.value = [];
    askedOf.value = [];
    notesIn.value = undefined;
    notesFrom.value = undefined;
    sessionId.value = undefined;
    sessionList.value = [];
    name.value = projectName;
    steps.value = [];
    undone.value = [];
    project.value = undefined;
    reviews.value = new Map();
    errors.value = new Map();
    stale.value = new Map();
    tours.value = new Map();
    prereviews.value = new Map();
    doubts.value = [];
    failure.value = undefined;
  });
  // Read by the name's change already, unless it's the same as before
  void loadNotes();
  // A snapshot's (the tour's sample) isn't kept: a reload opens your repo again
  if (!src.value.snapshot) {
    kept.set("treefy:project", projectName);
  }
  try {
    // The server answers from what it built last; a newer one, when there is, replaces it a moment later
    const read = await src.value.project(
      projectName,
      (p) => name.value === projectName && (project.value = p)
    );
    // Another open overtook this one while it read (the tour's sample, say): its project stays
    if (name.value !== projectName) {
      return;
    }
    project.value = read;
    void loadDoubts();
    // The change you'll most likely look at is read now, so the Review tab opens on it at once
    const first = active.value;
    if (first) {
      setTimeout(() => void loadReview(first).catch(() => {}), 0);
    }
  } catch (e) {
    failure.value = e instanceof Error ? e.message : String(e);
  }
}

/** Leaves the project open for none, as when none is served any more: the page asks for one to connect. */
export const openNone = () =>
  batch(() => {
    name.value = "";
    project.value = undefined;
    failure.value = undefined;
  });

/** A review on screen that couldn't be read again: since when, why, and whether to say so, as a moment's failure isn't. */
export interface Stale {
  since: number;
  why: string;
  said: boolean;
  /** The newest ask that failed: only one after it says the change is as it's shown. */
  ask: number;
}
export const stale = signal<ReadonlyMap<string, Stale>>(new Map());
/** How long a failure is a moment's, read again quietly after it, in milliseconds. */
const MOMENT = 2000;
let asks = 0;
/** The newest ask answered, by project and entry: what one before it gives, late, is older than what's shown. */
const answered = new Map<string, number>();
/** Asks for a review: `put` shows what it gives, `failed` keeps the one on screen, as one that may be old by now. */
function asking(entry: string) {
  const at = name.value;
  const key = `${at}\u0000${entry}`;
  const n = ++asks;
  const late = () => name.value !== at || n < (answered.get(key) ?? 0);
  return {
    put(r: Review) {
      if (late()) {
        return;
      }
      answered.set(key, n);
      batch(() => {
        // The one shown again, as nothing in it changed: nothing drawn for it
        if (reviews.value.get(entry) !== r) {
          reviews.value = new Map(reviews.value).set(entry, r);
        }
        shed(stale, (id) => id !== entry || stale.value.get(id)!.ask > n);
      });
    },
    failed(e: unknown) {
      // With none on screen, nor on its way, there's nothing to keep
      if (late() || !(reviews.value.has(entry) || loading.value.has(entry))) {
        return;
      }
      const was = stale.value.get(entry);
      const since = was?.since ?? Date.now();
      stale.value = new Map(stale.value).set(entry, {
        since,
        why: e instanceof Error ? e.message : String(e),
        said: Date.now() - since >= MOMENT,
        ask: Math.max(n, was?.ask ?? 0),
      });
      if (!was) {
        setTimeout(() => {
          if (name.value === at && stale.value.has(entry)) {
            void reread(entry);
          }
        }, MOMENT);
      }
    },
  };
}

const pending = new Map<string, Promise<Review>>();
/** A review, read once per project and entry; concurrent asks share one read. */
export function loadReview(entry: string): Promise<Review> {
  const have = reviews.value.get(entry);
  if (have) {
    return Promise.resolve(have);
  }
  const key = `${name.value}\u0000${entry}`;
  let p = pending.get(key);
  if (!p) {
    const at = name.value;
    loading.value = new Set(loading.value).add(entry);
    const { put, failed } = asking(entry);
    p = src.value
      .review(at, entry, put, false, failed)
      .then((r) => (put(r), r))
      .catch((e: unknown) => {
        if (name.value === at) {
          errors.value = new Map(errors.value).set(
            entry,
            e instanceof Error ? e.message : String(e)
          );
        }
        throw e;
      })
      .finally(() => {
        pending.delete(key);
        const s = new Set(loading.value);
        s.delete(entry);
        loading.value = s;
      });
    pending.set(key, p);
  }
  return p;
}

/** Reads a review again after its files changed: the one built from now on. */
export function reread(entry: string) {
  const { put, failed } = asking(entry);
  return src.value.review(name.value, entry, undefined, true).then(put, failed);
}

/** Where a file is read: on a side of a change, or, with no `entry`, in the working tree; in the project open, or a linked repo's. */
export interface ReadAt {
  entry: string;
  side: Side;
  /** A linked repo's project, by its name (modules/settings/LinkedRepos.tsx). */
  repo?: string;
}
/** The project a read asks, and the side it asks for, none for the working tree. */
export const askAt = (at?: ReadAt) =>
  [at?.repo ?? name.value, at?.entry ? at : undefined] as const;

/**
 * Files' texts as the app reads them, by repo, change, side and path: what a commit holds is kept, the rest read again after a few
 * seconds; reads of one file share one request. What was read draws at once (`fileNow`), so a file seen before opens with no wait.
 */
const texts = new Map<
  string,
  {
    at: number;
    text: Promise<string | undefined>;
    done: boolean;
    got?: string;
    failed?: true;
  }
>();
const textKey = (path: string, at?: ReadAt) =>
  `${askAt(at)[0]}\u0000${at?.entry ?? ""}\u0000${at?.side ?? ""}\u0000${path}`;
export function readFile(
  path: string,
  at?: ReadAt,
  /** Read now, past what was read: for lines that must match a review just read. */
  fresh = false
) {
  const key = textKey(path, at);
  const hit = texts.get(key);
  if (
    hit &&
    !fresh &&
    (at?.entry.startsWith("commit:") || Date.now() - hit.at < 8000)
  ) {
    return hit.text;
  }
  const read: {
    at: number;
    text: Promise<string | undefined>;
    done: boolean;
    got?: string;
    failed?: true;
  } = { at: Date.now(), text: Promise.resolve(undefined), done: false };
  const [of, side] = askAt(at);
  read.text = src.value.file(of, path, side).then(
    (t) => ((read.done = true), (read.got = t), t),
    () => ((read.done = true), (read.failed = true), undefined)
  );
  if (texts.size >= 400) {
    texts.delete(texts.keys().next().value!);
  }
  texts.set(key, read);
  return read.text;
}
/** A file's text when it was read already, else null. */
export function fileNow(path: string, at?: ReadAt): string | undefined | null {
  const hit = texts.get(textKey(path, at));
  return hit?.done ? hit.got : null;
}

/** Whether a file's last read failed: it may be there all the same. */
export const failed = (path: string, at?: ReadAt) =>
  !!texts.get(textKey(path, at))?.failed;

/** The change a review shows: the entry's, or the commits of it picked (a commit, or a range of them), whose files the review reads. */
export const shown = computed(() =>
  route.value.commits ? `commit:${route.value.commits}` : route.value.entry
);

/** The entry being worked on: the one picked, else the first branch or worktree, else the newest commit. */
export const active = computed(() => {
  const e = project.value?.entries;
  return (
    route.value.entry ??
    (e?.find((x) => x.target.kind !== "commit") ?? e?.[0])?.id
  );
});

/**
 * Your review of each entry of the project: its marks (see lib/marks), what each remembers, the answers to its flags (by flag text),
 * the verdict and when you last looked; through the Source, the server's file every app shares, or a snapshot's browser. A change
 * shows at once and goes to the Source behind, each in turn.
 */
export const reviewed = signal<Readonly<Record<string, Reviewed>>>({});
const mine = computed(() => reviewed.value[active.value ?? ""]);
/** The entry on screen's marks, and what each remembers: when, at what revision of its change (`revNow`), and a code change's lines. */
const itsReview = computed(() => reviews.value.get(active.value ?? ""));
export const marks = computed<ReadonlySet<string>>(() =>
  marksFor(itsReview.value, mine.value)
);
export const marked = computed<Readonly<Record<string, Marked>>>(
  () => mine.value?.marked ?? {}
);
/** The revision of the change on screen: a branch's head commits, or a hash of what a worktree changed. */
export const revNow = signal("");
/** The project whose marks were read: till they are, nothing says what you checked. */
export const marksFrom = signal<string | undefined>(undefined);

// The Source's reads and writes, one after another, so each change lands in the order made; and how many changes were made here
let turn: Promise<unknown> = Promise.resolve();
let made = 0;
/** The review as the Source last had it, by entry: what a change it didn't take goes back to. */
let held: Readonly<Record<string, Reviewed>> = {};
/** Reads the project's review again: as it opens, and as the file changes. A read a change here overtook is dropped, the change's own news bringing the next. */
export function loadMarks() {
  const at = name.value;
  const before = made;
  if (!at) {
    return;
  }
  turn = turn
    .then(async () => {
      const all = await src.value.reviewed(at);
      if (name.value !== at) {
        return;
      }
      held = all;
      if (made !== before) {
        // The first read of a project, overtaken as you look at its change: asked for again behind that change, or none would come
        if (marksFrom.value !== at) {
          loadMarks();
        }
        return;
      }
      // An entry read the same as shown stays as it was, so nothing redraws for it
      const now = reviewed.value;
      reviewed.value = Object.fromEntries(
        Object.entries(all).map(([e, r]) => [
          e,
          now[e] && JSON.stringify(now[e]) === JSON.stringify(r) ? now[e] : r,
        ])
      );
      marksFrom.value = at;
    })
    .catch(() => {});
}
let marksOf: string | undefined;
effect(() => {
  if (name.value === marksOf) {
    return;
  }
  marksOf = name.value;
  reviewed.value = {};
  marksFrom.value = undefined;
  held = {};
  loadMarks();
});

/**
 * Changes an entry's review, the one on screen unless named: here at once, then in the Source; refused there, it says so, and shows what
 * the Source has, never as read what it won't have read, with no server left to ask too.
 */
export function changeReview(
  c: Omit<ReviewChange, "entry">,
  entry = active.value ?? ""
) {
  const at = name.value;
  const change = { entry, ...c };
  const mine = ++made;
  reviewed.value = {
    ...reviewed.value,
    [entry]: applied(reviewed.value[entry], change),
  };
  turn = turn
    .then(() => src.value.saveReview(at, change))
    .then((now) => {
      if (name.value === at) {
        held = { ...held, ...now };
      }
    })
    .catch((e: unknown) => {
      toast(`Not saved: ${e instanceof Error ? e.message : String(e)}`);
      if (name.value === at && made === mine) {
        const { [entry]: _, ...rest } = reviewed.value;
        reviewed.value = held[entry] ? { ...rest, [entry]: held[entry] } : rest;
      }
      loadMarks();
    });
}

/** Marks these reviewed, or not; each mark remembers when, at what revision, and what it marked, as `what` says. */
export function mark(
  keys: readonly string[],
  on: boolean,
  what?: (key: string) => Omit<Marked, "rev" | "at"> | undefined,
  /** What marks taken back remembered (an undo): each made again as it was. */
  was: Readonly<Record<string, Marked>> = {},
  /** What the check was on, for the recorder (types.ts#Used). */
  by: Extract<Used, { t: "check" }>["by"] = "all"
) {
  const n = keys.filter((k) => marks.value.has(k) !== on).length;
  if (n && active.value) {
    used({ t: "check", change: active.value, on, by, n });
  }
  const at = new Date().toISOString();
  const r = itsReview.value;
  const its = r && on ? sumsIn(r, keys) : undefined;
  const sums = keys.flatMap((k) => {
    const sum = its?.get(k);
    return sum ? [[k, sum] as const] : [];
  });
  changeReview(
    on
      ? {
          ...(sums.length && { sums: Object.fromEntries(sums) }),
          mark: Object.fromEntries(
            keys.map((k) => {
              const w = what?.(k);
              return [
                k,
                was[k] ?? {
                  rev: revNow.value,
                  at,
                  ...w,
                },
              ];
            })
          ),
        }
      : { unmark: [...keys] }
  );
}
/** What is marked reviewed in any entry, the one shown or not, as it holds in its review `r`. */
export const marksIn = (
  entry: string,
  r = reviews.value.get(entry)
): ReadonlySet<string> => marksFor(r, reviewed.value[entry]);

/**
 * The review session the app shows: its notes in the order written, open and resolved; every session; whether its window is open,
 * and where the next note points. The session the app shows is the one `treefy notes` reads, so an agent picks up where you are.
 */
export const notes = signal<Note[]>([]);
export const sessionId = signal<string | undefined>(undefined);
export const sessionList = signal<Session[]>([]);
export const sessionOpen = signal(kept.get("treefy:session-open", false));
effect(() => kept.set("treefy:session-open", sessionOpen.value));
/** The places the next note points at, as chips in its composer: what c, a note button, a menu or a selection added. */
export const noteRefs = signal<Anchor[]>([]);
/** What the next note asks of the agent, picked in the composer, or by asking for changes: a must-fix, a question, an FYI, a BTW, or nothing said. */
export const nextKind = signal<NoteKind | undefined>(undefined);
/** The sent note the composer edits back as a draft, its words and places as they were; sent again, it keeps its id. */
export const editing = signal<Note | undefined>(undefined);
/** A place as one word: the same place, wherever it was added. */
export const placeKey = (a: Anchor) =>
  JSON.stringify([
    a.doc,
    a.node,
    a.file,
    a.lines,
    a.symbol,
    a.pr,
    a.text,
    a.quote,
  ]);
export const noteId = () =>
  `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
export const newSessionId = () => `s${Date.now().toString(36)}`;

/** The folder the project's notes keep their images in: a copied note names each one's path. */
export const imageFolder = signal("");

/** What every session's notes ask of each change, as last read: a must-fix holds its change whichever session it's in. */
const askedOf = signal<readonly Asked[]>([]);
/** The session whose notes are the ones here; none while they're read. */
export const notesIn = signal<string | undefined>(undefined);
/** What the notes ask, in every session: the one here as it is here, the others as last read. */
const askedNow = () => [
  ...askedIn(notes.value),
  ...askedOf.value.filter((n) => n.session !== notesIn.value),
];
export const askedOn = (entry: string): readonly Asked[] =>
  askedNow().filter((n) => n.entry === entry);

/** The project whose notes were read: till they are, no must-fix here doesn't mean there is none. And why they can't be, when they can't. */
export const notesFrom = signal<string | undefined>("");
export const notesWhy = signal<string | undefined>(undefined);
let notesOf = "";
// Reads of the notes asked for, and the newest one heard, or what was changed here since: what one before it gives is older
let sought = 0;
let heard = 0;
/** Shows the notes as changed here, over any read asked for before that. */
export function setNotes(list: Note[]) {
  heard = ++sought;
  notes.value = list;
}
/** Reads the sessions, and the active one's notes: once a project, and again when forced, as an agent answers. */
export async function loadNotes(force = false) {
  const at = name.value;
  if (!at || (!force && at === notesOf)) {
    return;
  }
  notesOf = at;
  const n = ++sought;
  try {
    const s = await src.value.sessions(at);
    // Before the first note there is no session: one starts with it
    const id = s.active ?? sessionId.value ?? newSessionId();
    const list = s.active ? await src.value.notes(at, id) : [];
    if (name.value !== at || n < heard) {
      return;
    }
    heard = n;
    batch(() => {
      sessionId.value = id;
      imageFolder.value = s.images ?? "";
      sessionList.value = s.sessions;
      askedOf.value = s.asked;
      notesIn.value = id;
      notes.value = list;
      notesFrom.value = at;
      notesWhy.value = undefined;
    });
  } catch (e) {
    if (name.value === at && n >= heard) {
      notesWhy.value = e instanceof Error ? e.message : String(e);
    }
  }
}
/** Waits till the project's notes are read, asking for them again; whether they are, as it's still the one open. */
export async function notesKnown() {
  const at = name.value;
  const here = () => name.value === at;
  notesWhy.value = undefined;
  while (here() && notesFrom.value !== at && !notesWhy.value) {
    await loadNotes(true);
  }
  return here() && notesFrom.value === at;
}
effect(() => void (name.value, loadNotes()));

/** What the key that adds to the review session adds where you are: the view sets it (the pick in Review, the step in the Wizard). */
export const here: {
  note?: () => void;
  /** The pane the arrows scroll, what you read: a view's right side, whichever side the keys are on (ADR-111). */
  read?: () => Element | null | undefined;
  /** What's picked, for the change's other pages to open at, where the route doesn't say it: the Wizard's step (modules/shell/pages.ts). */
  place?: () => Pick<Route, "doc" | "node" | "file" | "hunk"> | undefined;
} = {};

/** A note written in place: the place, the change it's on and where in the app, as they were when its box opened. */
export interface Noting {
  id: number;
  at: Anchor;
  entry?: string;
  from?: NoteFrom;
  /** What the box opens beside, where its opener knows; else what was pressed, or what the keys picked. */
  on?: Element | Range;
  /** The lines it was on before shift stretched them: what's written there comes along. */
  was?: Anchor;
  /** It opens as a must-fix: what Request changes asks for. */
  must?: true;
}
/** The note being written in place, in a small box over the page (modules/session/NoteBox.tsx); one at a time. */
export const noting = signal<Noting | undefined>(undefined);

/** Writes a note on a place, right there; while the session's window is open, the place joins the note written in it, once. */
export function writeNote(at: Anchor = {}, on?: Element | Range, was?: Anchor) {
  const placed = !!(placeText(at) || at.quote);
  // Where it was added, to go back there from the note
  const from = at.from ?? fromHere(at);
  const its = placed && from ? { ...at, from } : at;
  if (!sessionOpen.value) {
    noting.value = {
      id: ++next,
      at: its,
      entry: route.value.entry,
      from: fromHere(),
      on,
      was,
    };
  } else if (
    placed &&
    !noteRefs.value.some((x) => placeKey(x) === placeKey(at))
  ) {
    noteRefs.value = [...noteRefs.value, its];
  }
}

/** The app's tour on screen, by its name, and its step from 0: a note written during it goes back there. Tour.tsx keeps it. */
export const tourHere = signal<{ name: string; step: number } | undefined>(
  undefined
);
/** Where the app stands, as a note or a place added now keeps it, a place given said in its words (shared/from.ts#fromRoute). */
export function fromHere(at?: Anchor) {
  const r = route.value;
  // The trees, for the node's name, only where a doc shows
  const trees = r.doc && {
    review: r.entry ? reviews.value.get(r.entry) : undefined,
    flows: project.value?.catalog.flows,
  };
  return fromRoute(r, { ...trees, tour: tourHere.value }, at);
}

/** Asks your agent something in the session shown, as a note of its own: the app's ask buttons go through here (modules/session/Ask.tsx). */
export function askAgent(
  text: string,
  at: Anchor = {},
  kind?: NoteKind,
  /** The change it's on. */
  entry = route.value.entry
) {
  const from = fromHere(at);
  return addNote({
    ...(entry && { entry }),
    at,
    ...(kind && { kind }),
    text,
    ask: true,
    ...(from && { from }),
  });
}

/** A repo with no root tree: what your agent is asked, to set treefy up in it as the treefy skill says, or to have you install treefy first. */
export const SETUP_ASK =
  "Set treefy up in this repo, as the treefy skill's “Setting treefy up in a repo” says: the few flows that change most as tree docs under docs/, the root tree docs/index.md attaching them, then `treefy review` until no flag is left but the ones to answer. " +
  "If you don't have the treefy skill or the treefy command, ask me to install treefy first: `curl -fsSL https://treefy.ouzx.me/install.sh | sh` on Linux and macOS, `irm https://treefy.ouzx.me/install.ps1 | iex` in PowerShell on Windows.";

/** Keeps a new note in the session shown, which starts with it when there is none yet. */
export const addNote = (n: Omit<Note, "id" | "session" | "created">) =>
  putNote({
    id: noteId(),
    session: (sessionId.value ??= newSessionId()),
    created: new Date().toISOString(),
    ...n,
  });

/** Saves a note in the session shown, which becomes the agent's too if it wasn't yet. */
export async function putNote(note: Note) {
  // In the project it's written in, another opened meanwhile
  const at = name.value;
  if (!sessionList.value.some((x) => x.id === note.session)) {
    await src.value.activate(at, note.session);
  }
  const saved = await src.value.saveNote(at, note);
  if (name.value === at) {
    setNotes(
      [...notes.value.filter((n) => n.id !== saved.id), saved].sort((a, b) =>
        a.created.localeCompare(b.created)
      )
    );
    void loadNotes(true);
  }
  return saved;
}
/** Deletes a note: what it was as the store held it then, a reply your agent wrote since the page read it in it, for undo to bring back. */
export async function dropNote(id: string) {
  // In the project it was written in, another opened meanwhile
  const at = name.value;
  const session = notes.value.find((n) => n.id === id)?.session;
  const was = session
    ? (await src.value.notes(at, session).catch(() => [])).find(
        (n) => n.id === id
      )
    : undefined;
  await src.value.deleteNote(at, id);
  if (name.value === at) {
    setNotes(notes.value.filter((n) => n.id !== id));
    void loadNotes(true);
  }
  return was;
}
/** Names a review session, or with no words takes its name away: the list and the panel show it, and `treefy notes --sessions`. */
export async function renameSession(id: string, to: string) {
  await src.value.renameSession(name.value, id, to);
  await loadNotes(true);
}

/** Shows another session, or a new one: the app and `treefy notes` both point at it. */
export async function openSession(id = newSessionId()) {
  const at = name.value;
  await src.value.activate(at, id);
  if (name.value === at) {
    batch(() => {
      sessionId.value = id;
      // What the one left asks still holds its changes, a note just written in it too
      askedOf.value = askedNow();
      notesIn.value = undefined;
      setNotes([]);
    });
    await loadNotes(true);
  }
}

/** The open notes that point at a node, or at lines of a file that overlap these. */
export const notesOn = (list: Note[], at: Anchor) =>
  list.filter(
    (n) =>
      !n.resolved &&
      (at.node === undefined
        ? at.file !== undefined &&
          n.at.file === at.file &&
          !n.at.node &&
          (!at.lines ||
            !n.at.lines ||
            (n.at.lines[0] <= at.lines[1] && n.at.lines[1] >= at.lines[0]))
        : n.at.doc === at.doc && n.at.node === at.node)
  );

/** The tour an agent wrote for each entry, once read; null when there is none. */
export const tours = signal<ReadonlyMap<string, Tour | null>>(new Map());
export async function loadTour(entry: string, again = false) {
  if (!again && tours.value.has(entry)) {
    return;
  }
  const at = name.value;
  let t: Tour | undefined;
  try {
    t = await src.value.tour(at, entry);
  } catch {}
  if (name.value === at) {
    tours.value = new Map(tours.value).set(entry, t ?? null);
  }
}

/** The pre-review a fresh agent wrote for each entry, once read; null when there is none. */
export const prereviews = signal<ReadonlyMap<string, Tour | null>>(new Map());
export async function loadPrereview(entry: string, again = false) {
  if (!again && prereviews.value.has(entry)) {
    return;
  }
  const at = name.value;
  let t: Tour | undefined;
  try {
    t = await src.value.prereview(at, entry);
  } catch {}
  if (name.value === at) {
    prereviews.value = new Map(prereviews.value).set(entry, t ?? null);
  }
}

/** Every doubt the agents recorded in the project, read as it opens and as the server tells a change; each review finds its own (doubtsIn). */
export const doubts = signal<readonly Doubt[]>([]);
export async function loadDoubts() {
  const at = name.value;
  try {
    const d = await src.value.doubts(at);
    if (name.value === at) {
      doubts.value = d;
    }
  } catch {}
}

/** A route as a page hash (`#review?entry=…&doc=…`), and back. Only the local app keeps routes in its address. */
export function toHash(r: Route) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(r)) {
    if (k !== "view" && v !== undefined && v !== "") {
      p.set(k, String(v));
    }
  }
  const q = p.toString();
  return `#${r.view}${q ? `?${q}` : ""}`;
}
export function fromHash(hash: string): Route | undefined {
  const m = /^#(\w+)(?:\?(.*))?$/.exec(hash);
  // The atlas was one page of both: its links open the docs', or the PRs' when they named it
  const view =
    m?.[1] === "atlas"
      ? /(^|&)atlas=prs(&|$)/.test(m[2] ?? "")
        ? "prs"
        : "docs"
      : m?.[1];
  if (!m || !VIEWS.includes(view as View)) {
    return undefined;
  }
  const r: Route = { view: view as View };
  for (const [k, v] of new URLSearchParams(m[2] ?? "")) {
    if (k !== "atlas") {
      (r as unknown as Record<string, unknown>)[k] =
        k === "hunk" || k === "line" || k === "to" || k === "step"
          ? Number(v)
          : v;
    }
  }
  return r;
}
