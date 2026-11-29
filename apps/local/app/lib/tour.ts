import type { Route } from "../store";

/** The made-up repo the tour runs on, bundled with the app (app/sample.json, written by apps/local/sample.ts), and its branch. */
export const SAMPLE = "tea-timer";
const BRANCH = "branch:wt/steep-alarm";

/** One stop of the app's tour: where it goes, the part it points at (a selector), and what it says there. */
export interface TourStop {
  title: string;
  text: string;
  route: Route;
  target: string;
}

/** The app's tour, in order: each of its main parts, on the sample. */
export const STEPS: TourStop[] = [
  {
    title: "What's next",
    text: "Every branch, worktree and PR, sorted by whose move it waits on: yours, your agent's, ready to merge. Press a row to review it.",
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
    text: "Overview, Review, Wizard, PRs, Files and Docs: one repo, six ways in. g and a letter goes to each.",
    route: { view: "overview" },
    target: ".tabs",
  },
  {
    title: "Review by the flows",
    text: "A change is read by the flows it touches: the root tree on the left, the flow in the middle, its node lit where the code changed.",
    route: { view: "review", entry: BRANCH, doc: "docs/brew.md" },
    target: ".flowpane",
  },
  {
    title: "The changes",
    text: "The code a node explains, beside it. Check a change once you've read it; a node is done once its changes are.",
    route: { view: "review", entry: BRANCH, doc: "docs/brew.md" },
    target: ".chgpane",
  },
  {
    title: "Flags",
    text: "What doesn't match: code no node explains, a node changed with no code behind it. Answer each, and the PR body carries them.",
    route: { view: "review", entry: BRANCH, mode: "flags" },
    target: ".flags",
  },
  {
    title: "The Wizard",
    text: "The tour your agent wrote for the change, a step at a time; with none, every node with something to review, the core first.",
    route: { view: "wizard", entry: BRANCH },
    target: ".wside",
  },
  {
    title: "Files",
    text: "Every file, each line under the nodes that name it. Ctrl or ⌘ and a click on a name peeks at where it's defined and used.",
    route: { view: "files", file: "src/brew.ts" },
    target: ".vmain",
  },
  {
    title: "The atlas",
    text: "The tree docs as one map, lit along the paths to a change; the PRs have one of their own.",
    route: { view: "docs" },
    target: ".atlas-stage",
  },
  {
    title: "The box",
    text: "⌘K: any view, change, flow, node, file or command a few keys away; > lists the commands with their keys.",
    route: { view: "overview" },
    target: ".topbar .search",
  },
  {
    title: "The review session",
    text: "Notes, questions and must-fixes for your agent, in order; it reads them with treefy notes and answers beside them.",
    route: { view: "overview" },
    target: ".dockfab",
  },
  {
    title: "Settings and keys",
    text: "The theme, the app's size, how trees and code read; ? lists every key. This tour waits in the box and the keys' dialog.",
    route: { view: "overview" },
    target: '.topbar [aria-label="Settings"]',
  },
];
