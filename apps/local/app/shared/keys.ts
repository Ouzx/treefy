/**
 * The app's keys, as a game lays them out, for the left hand on W A S D and the right on the arrows (ADR-111): the number row picks
 * the view, W A S D move what's picked, the arrows scroll the right side, what you read (Shift, a page), as Shift and W or S do for the
 * left hand alone, Q and E switch the tabs or panes within a view, Alt and W or S go a change on or back, Alt and Q or E switch flows, Space does the main thing where you are, Enter opens and Esc
 * backs out; Shift with a key is its variant, Ctrl or ⌘ with it a step further; the rest sit where a game puts them, around the
 * left hand. Letters and digits match by where they sit (KeyboardEvent.code), so W A S D stay together on any layout;
 * the rest by what they type (KeyboardEvent.key). Each key is written as a chord: "Mod+K", "Shift+R", "Space", "ArrowLeft".
 */
export const KEYS = {
  // Anywhere
  overview: ["1"],
  review: ["2"],
  wizard: ["3"],
  diff: ["4"],
  prs: ["5"],
  files: ["6"],
  docs: ["7"],
  // Ctrl or ⌘ and P as VS Code's Quick Open, and with Shift its commands: the box at >
  box: ["Mod+K", "Mod+P", "Mod+Shift+P", "/", "F3"],
  help: ["?", "F1"],
  settings: ["P", "F2"],
  // F4 in its text box too, as F1 to F3 work in a field
  session: ["T", "F4"],
  nextNote: ["Shift+T"],
  note: ["F"],
  yours: ["G"],
  // Every repo fetched and the PRs read again, from any page; R alone is a change's Approve
  refresh: ["Alt+R"],
  back: ["Alt+ArrowLeft"],
  forward: ["Alt+ArrowRight"],
  undo: ["Mod+Z"],
  redo: ["Mod+Shift+Z", "Mod+Y"],
  editor: ["."],
  searchCode: ["Mod+F"],
  close: ["Escape"],
  // A card's lines, the whole file or around the changes, as V and Shift and V set how its code reads (round 17)
  wholeFile: ["Alt+V"],
  // The PR's description, in the corner of Review, the Wizard and Diff
  description: ["Shift+P"],
  // Zen mode: the top bar and the tabs folded away (ADR-120)
  zen: ["Alt+Z"],
  // Pressed twice: the box at prs:, to switch to a PR by its name; a third, at projects:
  switchPr: ["`"],
  // The review session's, in its field too; Alt and N beside Alt and T, as Ctrl+N is Chrome's own, which no page sees (ADR-045)
  newSession: ["Alt+T", "Alt+N"],
  copyNotes: ["Mod+Enter"],
  // Moving, in the list at hand
  up: ["W"],
  down: ["S"],
  out: ["A"],
  in: ["D"],
  // The arrows scroll the right side, what you read, whichever side the keys are on (ADR-111); Shift and W or S do the same, for the
  // left hand on the keys and the right on the mouse (ADR-140)
  scrollUp: ["ArrowUp", "Shift+W"],
  scrollDown: ["ArrowDown", "Shift+S"],
  scrollLeft: ["ArrowLeft"],
  scrollRight: ["ArrowRight"],
  pageUp: ["Shift+ArrowUp"],
  pageDown: ["Shift+ArrowDown"],
  prevTab: ["Q"],
  nextTab: ["E"],
  act: ["Space"],
  fold: ["Shift+Space"],
  // Ctrl itself, on a Mac too, where ⌘ and Space is the system's search
  uncheck: ["Ctrl+Space"],
  open: ["Enter"],
  // In Review and the Wizard, pressed twice: the whole node or step reviewed, or not; with Shift once, the next one or the one before
  markNode: ["Enter"],
  unmarkNode: ["Backspace"],
  nextNode: ["Shift+Enter"],
  prevNode: ["Shift+Backspace"],
  // A review: the flow before or after, as Q and E switch the tabs
  prevFlow: ["Alt+Q"],
  nextFlow: ["Alt+E"],
  // The card picked: what moved since your review, or the whole; more of the file around what you read, above or below
  sinceWhole: ["Shift+Q"],
  moreUp: ["Alt+Shift+W"],
  moreDown: ["Alt+Shift+S"],
  // Alt and the wheel over Review's or Diff's cards: the next change down, the one before up, a notch each (modules/review/wheel.ts);
  // a wheel's, so no key press is it; the same for the left hand alone, Alt and W or S
  jump: ["Alt+Wheel"],
  jumpUp: ["Alt+W"],
  jumpDown: ["Alt+S"],
  // A page's main line, moved left or right: between Review's tree and the changes, elsewhere its side's (ADR-116, ADR-140)
  narrower: ["Shift+ArrowLeft"],
  wider: ["Shift+ArrowRight"],
  rightPanel: ["X"],
  split: ["V"],
  space: ["Shift+V"],
  commits: ["C"],
  approve: ["R"],
  changes: ["Shift+R"],
  rounds: ["Shift+C"],
  // A PR's actions, on the PR side and on Overview's rows
  merge: ["Shift+M"],
  cleanup: ["Shift+X"],
  checkout: ["Shift+D"],
  restack: ["Shift+B"],
  github: ["Shift+G"],
  // Files and the atlases
  blame: ["B"],
  filter: ["Shift+F"],
  peek: ["F12"],
  uses: ["Shift+F12"],
  zoomIn: ["="],
  zoomOut: ["-"],
  // The project switcher: the project focused up or down among its siblings (ADR-119)
  moveUp: ["Alt+ArrowUp"],
  moveDown: ["Alt+ArrowDown"],
} as const satisfies Record<string, readonly string[]>;
export type Action = keyof typeof KEYS;

/** Whether the app runs on a Mac (or an iPad), where ⌘ ⌥ ⇧ are drawn and ⌘ is the key Mod means. */
export const isMac = (
  platform = typeof navigator === "undefined"
    ? ""
    : ((navigator as { userAgentData?: { platform?: string } }).userAgentData
        ?.platform ?? navigator.platform)
) => /mac|iphone|ipad/i.test(platform);

const NAMES: Record<string, [mac: string, other: string]> = {
  Mod: ["⌘", "Ctrl"],
  Ctrl: ["⌃", "Ctrl"],
  Shift: ["⇧", "Shift"],
  Alt: ["⌥", "Alt"],
  ArrowLeft: ["←", "←"],
  ArrowRight: ["→", "→"],
  ArrowUp: ["↑", "↑"],
  ArrowDown: ["↓", "↓"],
  Escape: ["Esc", "Esc"],
  Enter: ["Return", "Enter"],
  Backspace: ["⌫", "Backspace"],
  Space: ["Space", "Space"],
  PageUp: ["PgUp", "PgUp"],
  PageDown: ["PgDn", "PgDn"],
  Wheel: ["Wheel", "Wheel"],
};

/** A chord's caps, in the order pressed, as the keyboard of this OS labels them: Mod+Shift+F is ⌘ ⇧ F on a Mac, Ctrl Shift F elsewhere. */
export const caps = (chord: string, mac = isMac()) =>
  parts(chord).map((p) => NAMES[p]?.[mac ? 0 : 1] ?? p);

/** An action's first key, as a sentence names it: "Shift Enter", "⇧ Return" on a Mac. */
export const keyName = (a: Action) => caps(KEYS[a][0]).join(" ");

/** The actions a key does pressed twice, and once doesn't. */
export const TWICE: ReadonlySet<Action> = new Set([
  "markNode",
  "unmarkNode",
  "switchPr",
]);

/** The long names as signs, on every keyboard, where a key has a button's corner to fit in. */
const SIGNS: Record<string, string> = {
  Shift: "⇧",
  Enter: "↵",
  Return: "↵",
  Backspace: "⌫",
};

/** An action's first key as it fits on a button: its signs close to what follows them, ×2 on one pressed twice: ⇧G, Alt T, ⌘K, ↵×2. */
export const cap = (a: Action, mac = isMac()) =>
  caps(KEYS[a][0], mac)
    .map((c) => SIGNS[c] ?? c)
    .join(" ")
    .replaceAll(/([⇧⌘⌥⌃]) /g, "$1") + (TWICE.has(a) ? "×2" : "");

/** "Mod+K" as its parts; a chord of "+" alone, or ending in it, keeps it as its key. */
const parts = (chord: string) => {
  const ps = chord.split("+");
  return ps.at(-1) === "" ? [...ps.slice(0, -2), "+"] : ps;
};

/**
 * Whether a key press is the chord: its modifiers exactly, its letter or digit where it sits, any other key by what it types. Mod is
 * Ctrl or ⌘, on a Mac ⌘ alone, where Ctrl with K, P or F edits the text you write; Ctrl is Ctrl alone.
 */
export function matches(e: KeyboardEvent, chord: string, mac = isMac()) {
  const ps = parts(chord);
  const key = ps.at(-1)!;
  const mods = new Set(ps.slice(0, -1));
  const mod = e.metaKey || e.ctrlKey;
  if (
    mod !== (mods.has("Mod") || mods.has("Ctrl")) ||
    (mods.has("Ctrl") && (!e.ctrlKey || e.metaKey)) ||
    (mac && mods.has("Mod") && e.ctrlKey) ||
    e.altKey !== mods.has("Alt")
  ) {
    return false;
  }
  if (/^[A-Z]$/.test(key)) {
    return e.shiftKey === mods.has("Shift") && e.code === `Key${key}`;
  }
  if (/^[0-9]$/.test(key)) {
    return e.shiftKey === mods.has("Shift") && e.code === `Digit${key}`;
  }
  // A mark one types with Shift (?, >) matches whatever Shift says; a named key wants Shift only when the chord says so
  if (key.length === 1) {
    return e.key.toLowerCase() === key.toLowerCase();
  }
  return (
    e.shiftKey === mods.has("Shift") &&
    (key === "Space" ? e.key === " " : e.key === key)
  );
}

/** The action a key press was last found to be, before anything took it: what the recorder names it by (modules/record/recorder.ts). */
export const takenAs = new WeakMap<Event, Action>();

/** Whether a key press is the action's, by any of its keys. */
export function hit(e: KeyboardEvent, a: Action) {
  const is = KEYS[a].some((c) => matches(e, c));
  if (is && !e.defaultPrevented) {
    takenAs.set(e, a);
  }
  return is;
}

/** The first action of `of` the key press is, if any; a verdict only by a press of its own, never by its key held down. */
export const which = <A extends Action>(e: KeyboardEvent, of: readonly A[]) =>
  of.find(
    (a) => hit(e, a) && !(e.repeat && (a === "approve" || a === "changes"))
  );

/** A check's key still down: it marks what was picked as it was pressed, never what comes after, which you haven't read. */
export const stillDown = (e: KeyboardEvent, a: Action) =>
  e.repeat && (a === "act" || a === "uncheck");

/**
 * For what opens with a field: the key that opened it, still down, is no word in it, nor the press again. Till it's let go or another
 * is pressed; gives the way to stop it.
 */
export function noRepeats() {
  const on = (e: KeyboardEvent) => {
    if (e.repeat) {
      e.preventDefault();
      e.stopImmediatePropagation();
    } else {
      off();
    }
  };
  const off = () => {
    removeEventListener("keydown", on, true);
    removeEventListener("keyup", off, true);
  };
  addEventListener("keydown", on, true);
  addEventListener("keyup", off, true);
  return off;
}

/** A key press in a field (text, a list box, editable text) is the field's: no key of the app's fires there. */
export const inField = (e: Event) => {
  const t = e.target as HTMLElement | null;
  return (
    !!t &&
    (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))
  );
};

/** A field that takes what's typed: not a slider, a check or a radio, which keep only their own keys (the arrows, Space), so a dialog's moving keys go on there. */
export const takesText = (t: EventTarget | null) =>
  inField({ target: t } as unknown as Event) &&
  !/^(range|checkbox|radio)$/.test((t as HTMLInputElement).type);

/**
 * The control a key press lands on that keeps Space and Enter for its own press: only one the keys focused, while the ring shows
 * (modules/shell/ring.ts). A click leaves focus on its control; Space and Enter then do what they do where you are, on what's picked.
 */
export const controlOf = (t: EventTarget | null, root: Element) =>
  root.classList.contains("kb")
    ? ((t as Element | null)?.closest?.("button, a, [role=button], summary") ??
      null)
    : null;

/** Whether a press on `what` at `at` (ms) is the second of two, the first `last`: on the same node, step or list, within 400 ms. */
export const twice = (
  last: { what: string; at: number } | undefined,
  what: string,
  at: number
) => !!last && last.what === what && at - last.at <= 400;

/** The first Space of the Lab's Double Space, and the word that one alone does nothing. */
let first: { what: string; at: number } | undefined;
let alone: ReturnType<typeof setTimeout> | undefined;
/**
 * What a Space on `what` does with Double Space on: a first one waits, and says so when no second comes; the second, soon after, turns
 * the mark. So neither a mark nor its undoing comes of one slip.
 */
export function doubled(
  what: string,
  e: Pick<KeyboardEvent, "repeat" | "timeStamp">,
  say: (text: string) => void
): "wait" | "turn" {
  clearTimeout(alone);
  if (!e.repeat && twice(first, what, e.timeStamp)) {
    first = undefined;
    return "turn";
  }
  first = { what, at: e.timeStamp };
  alone = setTimeout(
    () => say("Double Space is on: twice marks it reviewed, or unmarks it"),
    450
  );
  return "wait";
}

/**
 * A key pressed again and again, each within 400 ms of the one before: how many in a row, and when the last was. The backtick's
 * count: twice opens the box at prs:, a third time turns it to projects:, counted on the key wherever the third lands.
 */
export const ticks = (
  last: { n: number; at: number } | undefined,
  at: number
) => ({ n: last && at - last.at <= 400 ? last.n + 1 : 1, at });

/**
 * W or S from `i` in a list of `n` that stops at its ends, as the changes you're in do: the next index, none past an end; from none
 * picked (-1), the first going down, the last going up.
 */
export const stepTo = (n: number, i: number, down: boolean) => {
  const j = i === -1 ? (down ? 0 : n - 1) : i + (down ? 1 : -1);
  return j >= 0 && j < n ? j : undefined;
};

/** A sentence's keys, written [[action]] in it: the words between them, and each action, in order. */
export const keyed = (text: string): (string | { key: Action })[] =>
  text
    .split(/\[\[(\w+)\]\]/)
    .map((s, i) =>
      i % 2 === 0
        ? s
        : Object.hasOwn(KEYS, s)
          ? { key: s as Action }
          : `[[${s}]]`
    )
    .filter((s) => s !== "");

/**
 * Help's keys: each place's, a row each, the actions on it drawn in its order. What a review takes comes first, in the order you do it;
 * a key that does the same on several pages is said once, for them all.
 */
export const HELP: [
  place: string,
  rows: [label: string, actions: Action[]][],
][] = [
  [
    "A review",
    [
      ["Up, down: nodes, steps, changes", ["up", "down"]],
      ["Into the code, back out", ["in", "out"]],
      ["Reviewed, and on to the next", ["act"]],
      ["Not reviewed after all", ["uncheck"]],
      ["Twice: the whole node or step", ["markNode"]],
      ["Twice: none of it", ["unmarkNode"]],
      ["The next node or step, or back", ["nextNode", "prevNode"]],
      ["Scroll what you read", ["scrollUp", "scrollDown"]],
      ["The next change in the code, or back", ["jumpDown", "jumpUp"]],
      ["More of the file, above or below", ["moreUp", "moreDown"]],
      ["Fold it, or open it", ["fold"]],
      ["A note on it, to your agent", ["note"]],
      ["Approve, or ask for changes", ["approve", "changes"]],
    ],
  ],
  [
    "More in a review",
    [
      ["Change to change by the wheel", ["jump"]],
      ["Old beside new, or in one", ["split"]],
      ["The whole file, or its changes", ["wholeFile"]],
      ["What's new since your last check, or all of it", ["sinceWhole"]],
      ["Whitespace-only changes, shown or not", ["space"]],
      ["Hide what's reviewed, tests, generated", ["filter"]],
      ["Diff's files, or the Wizard's whole tree", ["rightPanel"]],
      ["The flow before, or the next", ["prevFlow", "nextFlow"]],
      ["Pick the commits to review", ["commits"]],
      ["Your last round, against now", ["rounds"]],
      ["What the PR says: Review, Wizard, Diff", ["description"]],
      ["The PR on GitHub, in a new tab", ["github"]],
    ],
  ],
  [
    "Anywhere",
    [
      [
        "Overview, Review, Wizard, Diff, PRs, Files, Docs",
        ["overview", "review", "wizard", "diff", "prs", "files", "docs"],
      ],
      ["Find anything: a change, a file, a command", ["box"]],
      ["Twice: switch to a PR; three times, to a project", ["switchPr"]],
      ["Find in the page; in Files, in all the code", ["searchCode"]],
      ["The next change that waits for you", ["yours"]],
      ["Your notes to your agent, open or shut", ["session"]],
      ["The next open note", ["nextNote"]],
      ["Undo the last thing you did, or do it again", ["undo", "redo"]],
      ["Back or forward", ["back", "forward"]],
      ["Scroll a page at a time", ["pageUp", "pageDown"]],
      ["Scroll the code sideways", ["scrollLeft", "scrollRight"]],
      ["The line between two sides, left or right", ["narrower", "wider"]],
      ["Zen: the bars away, or back", ["zen"]],
      ["Fetch every repo, and read the PRs again", ["refresh"]],
      ["VS Code, at the line you're on", ["editor"]],
      ["Settings", ["settings"]],
      ["This help", ["help"]],
      ["Close what's on top", ["close"]],
    ],
  ],
  [
    "Overview",
    [
      ["Up or down the rows; into the review", ["up", "down", "in"]],
      [
        "Merge when ready, clean up, try it in a worktree",
        ["merge", "cleanup", "checkout"],
      ],
      ["In the project switcher: move a project", ["moveUp", "moveDown"]],
    ],
  ],
  [
    "Files",
    [
      ["Up or down the files; into one, or out", ["up", "down", "in", "out"]],
      ["The files, or the search", ["prevTab", "nextTab"]],
      ["Filter the files", ["filter"]],
      ["The outline and the history", ["rightPanel"]],
      ["Who last changed each line", ["blame"]],
      ["What a name is, in place; or where it's used", ["peek", "uses"]],
    ],
  ],
  [
    "PRs and Docs",
    [
      ["Up or down the list; into one, or out", ["up", "down", "in", "out"]],
      [
        "Around the map",
        ["scrollUp", "scrollLeft", "scrollDown", "scrollRight"],
      ],
      ["Closer, or further; the whole map", ["zoomIn", "zoomOut", "act"]],
      ["Review the PR, or read the doc", ["open"]],
      [
        "Merge when ready, clean up, try it in a worktree, restack",
        ["merge", "cleanup", "checkout", "restack"],
      ],
      ["The PR on GitHub, in a new tab", ["github"]],
    ],
  ],
  [
    "Dialogs, menus and your notes",
    [
      [
        "The tabs, by number, or one along",
        ["overview", "review", "prevTab", "nextTab"],
      ],
      ["Up or down the rows; along the row", ["up", "down", "out", "in"]],
      ["Press what you picked", ["act", "open"]],
      ["Back to the search", ["box"]],
      ["Notes: a new session; copy the open ones", ["newSession", "copyNotes"]],
    ],
  ],
];

/**
 * The keys' dialog as a search finds it: each row with a word or a key, as this keyboard labels them, starting with each word
 * typed, in any order; nothing typed, every row.
 */
export function findKeys(query: string, mac = isMac()): typeof HELP {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) {
    return HELP;
  }
  return HELP.flatMap(([place, rows]) => {
    const found = rows.filter(([label, actions]) => {
      // Its words, and its keys each cap alone and all of them as one: a word typed matches the start of one
      const tokens = [
        ...`${place} ${label}`.toLowerCase().split(/[^\p{L}\p{N}]+/u),
        ...actions.flatMap((a) =>
          KEYS[a].flatMap((c) => {
            const cs = caps(c, mac).map((x) => x.toLowerCase());
            return [...cs, cs.join("")];
          })
        ),
      ];
      return words.every((w) => tokens.some((t) => t.startsWith(w)));
    });
    return found.length ? [[place, found] as (typeof HELP)[number]] : [];
  });
}
