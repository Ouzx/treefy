import type { Route } from "../store";
import { keyed } from "./keys";

/** The made-up repo the tour runs on, bundled with the app (app/sample.json, written by apps/local/sample.ts), and its branch. */
export const SAMPLE = "tea-timer";
const BRANCH = "branch:wt/steep-alarm";

/** One stop of the app's tour: where it goes, the part it points at (a selector), and what it says there, its keys written [[action]]. */
export interface TourStop {
  title: string;
  text: string;
  route: Route;
  target: string;
  /** The review session open for this step, as it points at a part of it; folded for the others. */
  session?: boolean;
}

/** The keys a step shows: pressing one there does what it does in the app, and the tour notices. */
export const keysOf = (s: TourStop) =>
  keyed(s.text).flatMap((p) => (typeof p === "string" ? [] : [p.key]));

/** The app's tour, in order: each of its main parts, on the sample. */
export const STEPS: TourStop[] = [
  {
    title: "What's next",
    text: "Every PR, then each branch and worktree with none, sorted by whose move it waits on: yours, your agent's, ready to merge. [[down]] walks the rows, and [[open]] reviews one.",
    route: { view: "overview" },
    target: ".ix",
  },
  {
    title: "The views",
    text: "Overview, Review, Wizard and Diff for a change; PRs, Files and Docs, at the right, for the repo around it. The number row goes to each, [[overview]] to [[docs]].",
    route: { view: "overview" },
    target: ".tabs",
  },
  {
    title: "Review by the flows",
    text: "A change is rarely one file: a tool that lists its files A to Z scatters it. treefy hangs it in the repo's own tree instead, on the flows it touches, and folds what it leaves alone. All it says and does is one page beside the tree: pick a node and the page goes to it, scroll the page and the tree comes along. [[up]] and [[down]] walk the nodes that changed.",
    route: { view: "review", entry: BRANCH, doc: "docs/brew.md" },
    target: ".flowpane",
  },
  {
    title: "The changes",
    text: "The code under the words that explain it, a file's changes on one card. A name in the words opens what it names right there, and closes to the same spot. Check a card once you've read it, or the whole node, [[act]], and it goes on to the next.",
    route: { view: "review", entry: BRANCH, doc: "docs/brew.md" },
    target: ".chgpane",
  },
  {
    title: "Your agent's calls",
    text: "A fresh agent reads the change before you, and calls each place: ? worth a look, ✗ wrong; a ~ is where the one who wrote it was unsure. Its mark is the dashed square with a spark, beside your own round check: its call, never your review. Hover a mark to read it, press it to keep it open.",
    route: { view: "wizard", entry: BRANCH, step: 0 },
    target: ".wside .call",
  },
  {
    title: "The Wizard",
    text: "The same change a step at a time: your agent sets which change to read first, and in which order, and says why. With no tour of its own, every node that changed, the core first. [[act]] marks a step, all of it, and goes on; the last one folds what needs no reading.",
    route: { view: "wizard", entry: BRANCH },
    target: ".wside",
  },
  {
    title: "Files",
    text: "The repo's code, for looking around. [[peek]] on a name opens where it's defined, right there, and [[uses]] where it's used; Blame says who last changed each line.",
    route: { view: "files", file: "src/brew.ts" },
    target: ".vmain",
  },
  {
    title: "The maps",
    text: "The tree docs around their root: pick one, and its flow is beside it. The PRs have a map of their own, along the branches they merge into, with what each waits for in words.",
    route: { view: "docs" },
    target: ".atlas-stage",
  },
  {
    title: "The box",
    text: "[[box]]: any view, change, flow, node, file or command a few keys away; type > for the commands, each with its key, and prs:, branches:, commits: or projects: for that kind by name. [[switchPr]] twice opens it at the PRs, three times at the projects.",
    route: { view: "overview" },
    target: ".topbar .search",
  },
  {
    title: "Talk to your agent",
    text: "Not an AI feature: the review session is how you talk to your agent from treefy. Pick words, lines, a change or a node and press [[note]]: a small box opens there, and what you write goes to your agent, who reads it with treefy notes. An exclamation mark and a space first make it a must-fix, and an image can be pasted in.",
    route: { view: "overview" },
    target: ".edgetab",
  },
  {
    title: "A session",
    text: "One conversation with your agent, from its first note until you start the next. [[session]] opens it, or its tab at the window's edge, to change a note or delete one. Its title lists your sessions, and the plus starts a new one.",
    route: { view: "overview" },
    target: ".dockh",
    session: true,
  },
  {
    title: "Your notes, in order",
    text: "Each note in the order you wrote it, with the places it's about; your agent's answer shows under it, and comes in while the session is open. Mark one resolved once it's settled.",
    route: { view: "overview" },
    target: ".dockl",
    session: true,
  },
  {
    title: "What a note asks",
    text: "A must-fix keeps the change from approval while it's open; a question wants an answer; an FYI just tells. Pick one before you write.",
    route: { view: "overview" },
    target: ".nkinds",
    session: true,
  },
  {
    title: "Several places in one note",
    text: "While the session is open, [[note]] adds what you picked to the note you write here, above the field: a node, a change, lines, words.",
    route: { view: "overview" },
    target: ".dockc textarea",
    session: true,
  },
  {
    title: "Copy your notes",
    text: "For an agent that can't run treefy notes, this copies every open note as one prompt to paste.",
    route: { view: "overview" },
    target: '.dockh [data-keys="copyNotes"]',
    session: true,
  },
  {
    title: "Settings and help",
    text: "The theme, the app's size, how code reads: [[settings]]. [[help]] has a review's keys on one page, then every other. This tour waits there too.",
    route: { view: "overview" },
    target: '.topbar [aria-label="Help"]',
  },
];

/** The keys' tour: how treefy moves, as a game does, on the sample. */
export const KEY_STEPS: TourStop[] = [
  {
    title: "Tree motions",
    text: "Your left hand moves what's picked, as in a game, and the same way on every page: [[up]] and [[down]] walk the nodes of the tree; in the page beside it, its titles and cards, on from a node to the next. The two keys that step this tour go into the page, and back out to the tree, on the node you were at. [[nextNode]] goes on to the next node, [[prevNode]] back; [[prevFlow]] and [[nextFlow]] change flows. After a key, the side it moves lights up, and what it picks comes into view.",
    route: { view: "review", entry: BRANCH, doc: "docs/brew.md" },
    target: ".flowpane",
  },
  {
    title: "Scroll",
    text: "Either hand scrolls what you read, always the changes, whatever side the keys are on: a few lines at a time, [[scrollUp]] and [[scrollDown]]; a page at a time, [[pageUp]] and [[pageDown]]; the code picked sideways, [[scrollLeft]] and [[scrollRight]]. [[jump]] goes to the next change or the one before, a notch each, as [[jumpDown]] and [[jumpUp]] do; [[moreUp]] and [[moreDown]] open the file above or below what you read, the view staying where it is; [[narrower]] and [[wider]] move the line between the tree and the changes.",
    route: { view: "review", entry: BRANCH, doc: "docs/brew.md" },
    target: ".chgpane",
  },
  {
    title: "Act",
    text: "[[act]] does the main thing where you are: it marks the node or the change picked reviewed and goes on, or a step of the Wizard, and never unmarks; [[uncheck]] does that. [[fold]] folds it or opens it, its mark kept. [[markNode]] twice marks the whole node, [[unmarkNode]] twice unmarks it. [[sinceWhole]] turns the page to what's new since your last check, once something you checked has moved, or back to all of the change. A press on a card picks it, so the keys act on that one.",
    route: { view: "review", entry: BRANCH, doc: "docs/brew.md" },
    target: ".chgpane",
  },
  {
    title: "A key's variant",
    text: "A key with its capital does the next thing along: [[approve]] approves the change, [[changes]] asks for changes, in Review too, their bar here in Diff; [[note]] adds what you picked to the review session, [[nextNote]] goes where its next note points.",
    route: { view: "diff", entry: BRANCH },
    target: ".verdict",
  },
  {
    title: "A step further",
    text: "Held with the key beside the space bar, a key reaches further: [[undo]] takes back your last mark and shows you what came back, [[redo]] takes it again; [[box]] finds anything a few keys away, [[switchPr]] twice opens it at the PRs, [[searchCode]] finds words in the page: here every flow and line of the change, in the Wizard its steps, elsewhere the code.",
    route: { view: "review", entry: BRANCH, doc: "docs/brew.md" },
    target: ".topbar .search",
  },
  {
    title: "Views",
    text: "The number row goes to each view, [[overview]] to [[docs]]; [[prevTab]] and [[nextTab]] switch the tabs of a dialog.",
    route: { view: "review", entry: BRANCH, doc: "docs/brew.md" },
    target: ".tabs",
  },
  {
    title: "Every key",
    text: "[[help]] opens on the dozen a review takes; its search finds any other by what it does or by its keys. [[settings]] opens the settings.",
    route: { view: "review", entry: BRANCH, doc: "docs/brew.md" },
    target: '.topbar [aria-label="Help"]',
  },
];

/** The tours, each started from the box or the Tours dialog: the app's main parts, and its keys. */
export const TOURS: { name: string; steps: TourStop[] }[] = [
  { name: "The app", steps: STEPS },
  { name: "The keys", steps: KEY_STEPS },
];
