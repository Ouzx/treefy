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
    title: "The repo's health",
    text: "Whether a root tree reaches every tree doc, and whether two branches change the same flow at once.",
    route: { view: "overview" },
    target: ".health",
  },
  {
    title: "The views",
    text: "Overview, Review, Wizard and Diff for a change; PRs, Files and Docs, at the right, for the repo around it. The number row goes to each, [[overview]] to [[docs]].",
    route: { view: "overview" },
    target: ".tabs",
  },
  {
    title: "Review by the flows",
    text: "A change is rarely a file or a few lines: you update many places at once, and a tool that lists them A to Z scatters it. treefy groups the changes by the flows they touch, with your agent's idea behind them: press a node, a step of a flow, and you see every change it explains. [[up]] and [[down]] walk the nodes.",
    route: { view: "review", entry: BRANCH, doc: "docs/brew.md" },
    target: ".flowpane",
  },
  {
    title: "The changes",
    text: "The code a node explains, beside it, a file's changes on one card. A press on a card picks it; check it once you've read it, [[act]]. A node is done once its changes are.",
    route: { view: "review", entry: BRANCH, doc: "docs/brew.md" },
    target: ".chgpane",
  },
  {
    title: "Your agent's calls",
    text: "A fresh agent's pre-review calls each place: ✓ fine to skim, ? worth a look, ✗ wrong; a ~ is where your agent was unsure. Its mark is the dashed square with a spark, beside your own round check: its call, never your review. Hover a mark to read it, press it to keep it open; one on lines sits at the first of them.",
    route: { view: "review", entry: BRANCH, doc: "docs/brew.md" },
    target: ".flowpane .call",
  },
  {
    title: "Flags",
    text: "What doesn't match: code no node explains, a node changed with no code behind it. Answer each, and the PR body carries them. [[prevTab]] and [[nextTab]] switch Flows, Map and Flags.",
    route: { view: "review", entry: BRANCH, mode: "flags" },
    target: ".flags",
  },
  {
    title: "The Wizard",
    text: "Your agent sets up a tour of the change: which change to read first, and in which order, not a list of files A to Z. A step at a time; with no tour, every node with something to review, the core first. [[act]] marks a step and goes on.",
    route: { view: "wizard", entry: BRANCH },
    target: ".wside",
  },
  {
    title: "Files",
    text: "Every file, each line under the nodes that name it. [[peek]] on a name peeks at where it's defined, [[uses]] where it's used.",
    route: { view: "files", file: "src/brew.ts" },
    target: ".vmain",
  },
  {
    title: "The atlas",
    text: "The tree docs as one map, lit along the paths to a change; the PRs have one of their own. [[prevTab]] and [[nextTab]] change its shape.",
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
    text: "Not an AI feature: the review session is how you talk to your agent from treefy. Your notes, questions and references, on code, changes, nodes and flags, go in it; your agent reads them with treefy notes and answers beside them. [[session]] opens it, and [[note]] adds what you picked.",
    route: { view: "overview" },
    target: ".dockfab",
  },
  {
    title: "A session",
    text: "One conversation with your agent, from its first note until you start the next. Its title lists your sessions, the plus starts a new one, and [[session]] folds it away.",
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
    title: "Write it",
    text: "What you picked comes along as a reference above the field: a node, a change, lines, words. [[note]] adds what you picked anywhere in the app, and the field takes your words.",
    route: { view: "overview" },
    target: ".dockc textarea",
    session: true,
  },
  {
    title: "Copy review notes",
    text: "Your agent reads the session with treefy notes. For one that can't run it, this copies every open note as one prompt to paste.",
    route: { view: "overview" },
    target: ".dockf .vivid",
    session: true,
  },
  {
    title: "Settings and keys",
    text: "The theme, the app's size, how trees and code read: [[settings]]. [[theme]] switches the theme, [[mute]] mutes the chime, and [[help]] lists every key. This tour waits in the box and the keys' dialog.",
    route: { view: "overview" },
    target: '.topbar [aria-label="Settings"]',
  },
];

/** The keys' tour: how treefy moves, as a game does, on the sample. */
export const KEY_STEPS: TourStop[] = [
  {
    title: "Tree motions",
    text: "Your left hand moves what's picked, as in a game, and the same way on every page: [[up]] and [[down]] walk the nodes of a flow, then a node's changes a card at a time, its description first. The two keys that step this tour go into a node's changes, where you left them, else at its description, and back out to the tree, on the node you were at. [[nextNode]] goes on to the next node, [[prevNode]] back; [[prevFlow]] and [[nextFlow]] change flows. After a key, a line along the top of a side says the keys are there, and what they pick comes into view.",
    route: { view: "review", entry: BRANCH, doc: "docs/brew.md" },
    target: ".flowpane",
  },
  {
    title: "Scroll",
    text: "Your right hand scrolls what you read: the arrows always scroll the changes, whatever side the keys are on, a few lines at a time, [[scrollUp]] and [[scrollDown]]; a page at a time, [[pageUp]] and [[pageDown]]; the code picked sideways, [[scrollLeft]] and [[scrollRight]]. Your left hand scrolls the side the keys are on, [[sideUp]] and [[sideDown]]. [[jump]] goes to the next change or the one before, a notch each; [[moreUp]] and [[moreDown]] open the file above or below what you read, the view staying where it is; [[narrower]] and [[wider]] move the line between the tree and the changes.",
    route: { view: "review", entry: BRANCH, doc: "docs/brew.md" },
    target: ".chgpane",
  },
  {
    title: "Act",
    text: "[[act]] does the main thing where you are: it marks the change or the node picked reviewed and goes on, within the node, or a step of the Wizard, and never unmarks. [[uncheck]] marks it not reviewed. With Double Space on in the settings, [[act]] twice marks it or unmarks it, and once does neither. [[fold]] folds it or opens it, its mark kept. [[markNode]] twice marks the whole node reviewed, [[unmarkNode]] twice unmarks it. [[sinceWhole]] shows a file changed since your review as what moved, or whole. A press on a card picks it, so the keys act on that one, and what they act on comes into view.",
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
    title: "Views and panes",
    text: "The number row goes to each view, [[overview]] to [[docs]]; [[prevTab]] and [[nextTab]] switch the tabs within one; [[leftPanel]] and [[rightPanel]] show or hide a review's side panels.",
    route: { view: "review", entry: BRANCH, doc: "docs/brew.md" },
    target: ".tabs",
  },
  {
    title: "Every key",
    text: "[[help]] lists every key, place by place, and its search finds one by what it does or by its keys. [[settings]] opens the settings.",
    route: { view: "review", entry: BRANCH, doc: "docs/brew.md" },
    target: '.topbar [aria-label="Keyboard shortcuts"]',
  },
];

/** The tours, each started from the box or the Tours dialog: the app's main parts, and its keys. */
export const TOURS: { name: string; steps: TourStop[] }[] = [
  { name: "The app", steps: STEPS },
  { name: "The keys", steps: KEY_STEPS },
];
