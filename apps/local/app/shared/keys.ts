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
  theme: ["L"],
  center: ["Shift+L"],
  mute: ["M"],
  // Every repo fetched and the PRs read again, from any page; R alone is a change's Approve, and the PRs page's own Read again
  refresh: ["Alt+R"],
  back: ["Alt+ArrowLeft"],
  forward: ["Alt+ArrowRight"],
  undo: ["Mod+Z"],
  redo: ["Mod+Shift+Z", "Mod+Y"],
  editor: ["."],
  searchCode: ["Mod+F"],
  close: ["Escape"],
  details: ["Shift+E"],
  // A card's lines, the whole file or around the changes, as V and Shift and V set how its code reads (round 17)
  wholeFile: ["Alt+V"],
  // The PR's description: Diff's message card folded or open; Review's PR view opened, or closed to the view before (round 17)
  description: ["Shift+P"],
  // Zen mode: the top bar and the tabs folded away (ADR-120); Z and Shift and Z fold a review's panels, so Alt and Z the app's bars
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
  leftPanel: ["Z"],
  rightPanel: ["X"],
  treePanel: ["Shift+Z"],
  split: ["V"],
  space: ["Shift+V"],
  commits: ["C"],
  approve: ["R"],
  changes: ["Shift+R"],
  stackUp: ["PageUp"],
  stackDown: ["PageDown"],
  readFirst: ["N"],
  legend: ["H"],
  rounds: ["Shift+C"],
  showFlag: ["Shift+Enter"],
  // A PR's actions, on the PR side and on Overview's rows
  merge: ["Shift+M"],
  cleanup: ["Shift+X"],
  checkout: ["Shift+D"],
  restack: ["Shift+B"],
  github: ["Shift+G"],
  link: ["Shift+A"],
  reread: ["R"],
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
 * Ctrl or ⌘; Ctrl is Ctrl alone.
 */
export function matches(e: KeyboardEvent, chord: string) {
  const ps = parts(chord);
  const key = ps.at(-1)!;
  const mods = new Set(ps.slice(0, -1));
  const mod = e.metaKey || e.ctrlKey;
  if (
    mod !== (mods.has("Mod") || mods.has("Ctrl")) ||
    (mods.has("Ctrl") && (!e.ctrlKey || e.metaKey)) ||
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

/**
 * Enter on a row that opens what it names, as a button's would: only while the keys focused it (the ring shows), and then the row's
 * alone. After a click left the focus there, Enter is the page's: Enter twice marks the node picked.
 */
export function enterOpens(e: KeyboardEvent, open: () => void) {
  if (
    e.key === "Enter" &&
    (
      e.currentTarget as Element
    ).ownerDocument.documentElement.classList.contains("kb")
  ) {
    e.stopPropagation();
    open();
  }
}

/**
 * Whether a Space on `what` at `at` (ms) is the second of two, the first `last`: on the same card or node, within 400 ms. With the
 * Double Space setting on, the second unmarks what the first found reviewed.
 */
export const twice = (
  last: { what: string; at: number } | undefined,
  what: string,
  at: number
) => !!last && last.what === what && at - last.at <= 400;

/**
 * A key pressed again and again, each within 400 ms of the one before: how many in a row, and when the last was. The backtick's
 * count: twice opens the box at prs:, a third time turns it to projects:, counted on the key wherever the third lands.
 */
export const ticks = (
  last: { n: number; at: number } | undefined,
  at: number
) => ({ n: last && at - last.at <= 400 ? last.n + 1 : 1, at });

/**
 * What a Space does: without Double Space it marks, never unmarks; with it, a first Space only waits, and a second soon after (`again`)
 * turns the mark, so neither a mark nor its undoing comes of one slip.
 */
export const spaceDoes = (double: boolean, again: boolean) =>
  double ? (again ? "turn" : "wait") : "mark";

/**
 * W or S from `i` in a list of `n` that stops at its ends, as the changes you're in do: the next index, none past an end; from none
 * picked (-1), the first going down, the last going up.
 */
export const stepTo = (n: number, i: number, down: boolean) => {
  const j = i === -1 ? (down ? 0 : n - 1) : i + (down ? 1 : -1);
  return j >= 0 && j < n ? j : undefined;
};

/**
 * A step along a walk (the nodes with something to review) from a node it may leave out, as one pressed with nothing to review: from
 * one in it, as `stepTo`; from one out of it, the walk's next after it in the tree's `order`, or the one before; none past the ends.
 */
export const stepFrom = (
  walk: readonly string[],
  order: readonly string[],
  at: string,
  down: boolean
) => {
  const i = walk.indexOf(at);
  const pos = order.indexOf(at);
  if (i !== -1 || pos === -1) {
    return stepTo(walk.length, i, down);
  }
  const j = down
    ? walk.findIndex((x) => order.indexOf(x) > pos)
    : walk.findLastIndex((x) => order.indexOf(x) < pos);
  return j === -1 ? undefined : j;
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
 * The keys' dialog: each place's keys, a row each, the actions on it drawn in its order. A place holds the keys that work there,
 * beside the ones that work anywhere; what the moving keys do there is its row's words.
 */
export const HELP: [
  place: string,
  rows: [label: string, actions: Action[]][],
][] = [
  [
    "Anywhere",
    [
      [
        "Overview, Review, Wizard, Diff, PRs, Files, Docs",
        ["overview", "review", "wizard", "diff", "prs", "files", "docs"],
      ],
      ["The box: anything a few keys away", ["box"]],
      [
        "Twice: the box at prs:, to switch to a PR; three times, at projects:",
        ["switchPr"],
      ],
      ["Talk to your agent: open or fold the review session", ["session"]],
      ["Add what you picked to the review session", ["note"]],
      ["The next open note in the session", ["nextNote"]],
      ["The next change whose turn is yours", ["yours"]],
      [
        "Close what's on top; else leave the field you type in, or back out",
        ["close"],
      ],
      [
        "Scroll the right side, what you read, whatever side the keys are on: Review's changes, the Wizard's cards, Diff's cards; a dialog or a menu too",
        ["scrollUp", "scrollDown"],
      ],
      ["The same, a page at a time", ["pageUp", "pageDown"]],
      ["Scroll the code sideways", ["scrollLeft", "scrollRight"]],
      ["Back or forward, as the mouse's side buttons", ["back", "forward"]],
      ["Undo the last mark, resolve, delete or git action", ["undo"]],
      ["Redo what undo took back", ["redo"]],
      ["Settings", ["settings"]],
      ["Theme: system, light or dark", ["theme"]],
      ["Mute the chime, or let it ring", ["mute"]],
      ["Refresh: fetch every repo, and read the PRs again", ["refresh"]],
      ["Center the content, or let it fill the pane", ["center"]],
      ["Every node in full, or each on one line", ["details"]],
      [
        "A card's whole file, or only the lines around its changes",
        ["wholeFile"],
      ],
      [
        "Zen mode: fold the top bar and the tabs away, or bring them back",
        ["zen"],
      ],
      ["Open VS Code at the line you're on", ["editor"]],
      [
        "Find in the page, every match on screen lit: the review's flows and code, the Wizard's steps, Diff's code; elsewhere, search the code",
        ["searchCode"],
      ],
      ["These keys", ["help"]],
      [
        "The legend: what the page's marks and colors mean; pressed again, it closes",
        ["legend"],
      ],
      [
        "In the review session: start a new one; copy its open notes",
        ["newSession", "copyNotes"],
      ],
    ],
  ],
  [
    "Review",
    [
      ["Flows, Map, Flags", ["prevTab", "nextTab"]],
      [
        "Up or down the list at hand: nodes, or the node's changes once in them, never past its last",
        ["up", "down"],
      ],
      [
        "Over the changes: the next change or the one before, a notch each, into the next file or the one before as one runs out",
        ["jump", "jumpUp", "jumpDown"],
      ],
      [
        "Out to the tree, at the node you're on; or into its changes, where you left them",
        ["out", "in"],
      ],
      ["Mark what you picked reviewed; it never unmarks", ["act"]],
      ["Fold or unfold what you picked, its mark kept", ["fold"]],
      ["Mark what you picked not reviewed", ["uncheck"]],
      [
        "With Double Space on in the settings: twice marks what you picked, or unmarks it; once does neither",
        ["act"],
      ],
      [
        "Twice: the whole node reviewed, from the tree or its changes",
        ["markNode"],
      ],
      ["Twice: the whole node not reviewed", ["unmarkNode"]],
      [
        "The next node, or the one before, in its changes when you were in them; past a flow's end, the next flow",
        ["nextNode", "prevNode"],
      ],
      [
        "The next thing to read first: a ✗ or ? call, a doubt, a must-read change",
        ["readFirst"],
      ],
      ["The flow before or after", ["prevFlow", "nextFlow"]],
      [
        "The file picked: what moved since your review, or the whole",
        ["sinceWhole"],
      ],
      [
        "More of the file above or below what you read: the whole gap nearest it, the view staying where it is",
        ["moreUp", "moreDown"],
      ],
      [
        "The line between the tree and the code left or right",
        ["narrower", "wider"],
      ],
      ["The root tree's panel, the files' panel", ["leftPanel", "rightPanel"]],
      ["The flow's tree beside the code, folded or back", ["treePanel"]],
      ["The change picked old beside new, or back", ["split"]],
      ["Hide or show whitespace-only changes", ["space"]],
      ["Hide the noise: reviewed, tests, generated, deleted", ["filter"]],
      ["Pick the commits to review", ["commits"]],
      ["Your last round of it, then the one before, against now", ["rounds"]],
      ["Approve the change, or take it back", ["approve"]],
      ["Open its PR on GitHub", ["github"]],
      [
        "Its PR's description: its view, or back to the view before",
        ["description"],
      ],
      ["Request changes: a must-fix to write; or take it back", ["changes"]],
      ["The branch above or below in its stack", ["stackUp", "stackDown"]],
    ],
  ],
  [
    "Review's Flags",
    [
      ["The flag before, or the next with no answer", ["up", "down"]],
      ["Show where the flag at hand is", ["showFlag"]],
    ],
  ],
  [
    "Review's Map and its PR",
    [
      ["Up or down the map's rows, or the PR's files", ["up", "down"]],
      [
        "Along a row of the map, a file at a time; or open the PR's file",
        ["out", "in"],
      ],
      ["Review the changes a number counts; open the file", ["open"]],
    ],
  ],
  [
    "Wizard",
    [
      [
        "Up or down the steps; once in a step's changes, a card at a time, never past its ends",
        ["up", "down"],
      ],
      [
        "Out to the steps; or into the step's changes, where you left them",
        ["out", "in"],
      ],
      [
        "Over the step's changes: the next one or the one before, a notch each",
        ["jump", "jumpUp", "jumpDown"],
      ],
      [
        "Mark what you picked reviewed: a step, and on to the next; a card, and on to the step's next one",
        ["act"],
      ],
      ["Fold or unfold the card picked", ["fold"]],
      [
        "The card picked: what moved since your review, or the whole",
        ["sinceWhole"],
      ],
      [
        "More of the file above or below what you read: the whole gap nearest it, the view staying where it is",
        ["moreUp", "moreDown"],
      ],
      ["Mark what you picked not reviewed", ["uncheck"]],
      [
        "With Double Space on in the settings: twice marks what you picked, or unmarks it; once does neither",
        ["act"],
      ],
      ["Twice: the whole step reviewed", ["markNode"]],
      ["Twice: the whole step not reviewed", ["unmarkNode"]],
      [
        "The next step, or the one before, in its changes when you were in them",
        ["nextNode", "prevNode"],
      ],
      ["The line beside the steps left or right", ["narrower", "wider"]],
    ],
  ],
  [
    "Files",
    [
      ["Up or down the files; in the search, its hits", ["up", "down"]],
      ["Fold a folder, or open it; open a file", ["out", "in"]],
      ["The files, or the search", ["prevTab", "nextTab"]],
      ["Filter the files", ["filter"]],
      ["The outline and history panel", ["rightPanel"]],
      ["Blame: who last changed each line", ["blame"]],
      ["Where a name is defined, under its line", ["peek"]],
      ["Where it's used", ["uses"]],
      ["In a peek: up or down its places", ["up", "down"]],
      ["In a peek: open the place picked", ["open"]],
      [
        "In the outline or the history, once pressed: up or down it, back to the files, or open",
        ["up", "down", "out", "in"],
      ],
      [
        "The line beside the files left or right; the outline's, once pressed in it",
        ["narrower", "wider"],
      ],
    ],
  ],
  ["The change picker", [["The recent commits, folded or open", ["commits"]]]],
  [
    "The project switcher",
    [
      [
        "The project focused up or down among its siblings, its submodules with it",
        ["moveUp", "moveDown"],
      ],
    ],
  ],
  [
    "Overview",
    [
      ["Up or down the rows, then the recent commits", ["up", "down"]],
      ["Review the row", ["in", "open"]],
      [
        "The row's merge when ready, clean up, review in a worktree",
        ["merge", "cleanup", "checkout"],
      ],
      ["The line between the columns left or right", ["narrower", "wider"]],
    ],
  ],
  [
    "PRs and Docs",
    [
      [
        "Up or down the list beside the map, the map gliding to each; in a doc, its sections",
        ["up", "down"],
      ],
      [
        "Out or in: let the PR go, or review it; close the doc, or read it",
        ["out", "in"],
      ],
      [
        "Move around the map; with a doc open, scroll it",
        ["scrollUp", "scrollLeft", "scrollDown", "scrollRight"],
      ],
      ["The shape before or after", ["prevTab", "nextTab"]],
      ["The line beside the map left or right", ["narrower", "wider"]],
      ["Zoom in or out", ["zoomIn", "zoomOut"]],
      ["Fit the whole map in view", ["act"]],
      ["Review the PR picked; read the doc picked", ["open"]],
      [
        "Its merge when ready, clean up, review in a worktree, restack",
        ["merge", "cleanup", "checkout", "restack"],
      ],
      ["Open it on GitHub; link it to another PR", ["github", "link"]],
      ["Read the PRs again", ["reread"]],
    ],
  ],
  [
    "Diff",
    [
      [
        "Up or down the cards, never past the first or the last",
        ["up", "down"],
      ],
      [
        "Over the cards: the next change or the one before, a notch each, into the next card or the one before as one runs out",
        ["jump", "jumpUp", "jumpDown"],
      ],
      [
        "Mark the card picked reviewed, and on to the next one left; it never unmarks",
        ["act"],
      ],
      ["Fold or unfold the card picked, its mark kept", ["fold"]],
      ["Mark the card picked not reviewed", ["uncheck"]],
      ["Twice: every change listed reviewed", ["markNode"]],
      ["Twice: every change listed not reviewed", ["unmarkNode"]],
      [
        "The card picked: what moved since your review, or the whole",
        ["sinceWhole"],
      ],
      [
        "More of the file above or below what you read: the whole gap nearest it, the view staying where it is",
        ["moreUp", "moreDown"],
      ],
      ["The card picked old beside new, or back", ["split"]],
      ["Hide or show whitespace-only changes", ["space"]],
      ["Hide the noise: reviewed, tests, generated, deleted", ["filter"]],
      ["The files' list", ["rightPanel"]],
      ["The line beside the files' list left or right", ["narrower", "wider"]],
      ["Approve the change, or take it back", ["approve"]],
      ["Request changes: a must-fix to write; or take it back", ["changes"]],
      ["Open its PR on GitHub, in a new tab", ["github"]],
      ["Show or hide its PR's message", ["description"]],
    ],
  ],
  [
    "Dialogs and menus",
    [
      [
        "Their tabs by number, as the views': Settings', Help's",
        ["overview", "review", "wizard"],
      ],
      [
        "The tabs inside the tab open: the legend's pages, the tours; with none, the dialog's tabs",
        ["prevTab", "nextTab"],
      ],
      ["Up or down a dialog's rows, a menu's items", ["up", "down"]],
      [
        "Along the row picked: its options, a switch off or on, a slider",
        ["out", "in"],
      ],
      ["Press what you picked", ["act", "open"]],
      [
        "Settings and Help open in their search: type at once; back to it from their rows",
        ["box"],
      ],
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
