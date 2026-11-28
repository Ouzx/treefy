import type { Catalog, Review, Target } from '../../src'

export type { Catalog, Review, Target }

/** A commit, as lists show it. */
export interface Commit {
  rev: string
  short: string
  subject: string
  author: string
  /** ISO 8601. */
  date: string
}

/** Something to review: a branch, a worktree's uncommitted changes, or one commit. */
export interface Entry {
  /** The target's id, as the core's idOf writes it. */
  id: string
  target: Target
  /** `wt/refunds`, `shop-receipts · uncommitted`, `commit 68795d1`. */
  label: string
  /** The newest commit's subject, author and date: the branch tip's, or the commit's own. */
  subject?: string
  author?: string
  date?: string
}

/** A repo as the UI opens it: where HEAD is, its tree docs and variants, and what there is to review. */
export interface Project {
  /** The repo folder's name. */
  name: string
  head: { branch?: string; rev: string; dirty: boolean }
  catalog: Catalog
  /** The variants first (branches, worktrees with changes), then the newest commits on HEAD. */
  entries: Entry[]
}

/** A side of a review a file is read from. */
export type Side = 'base' | 'head'

/** What a note or a tour step points at: a node of a tree doc (by its label, which survives edits), and/or lines of a file. */
export interface Anchor {
  /** A tree doc's path, as the review names it. */
  doc?: string
  /** The node's label in that doc, as sections head it. */
  node?: string
  file?: string
  /** First and last line, on the side after the change. */
  lines?: [number, number]
  /** A symbol in `file`, as code references name one. */
  symbol?: string
}

/**
 * A note the person leaves their agent in a review session: on a node or lines, or on nothing, a question written straight in.
 * The agent reads the open notes of the session the app shows with `treefy notes`, and resolves them.
 */
export interface Note {
  /** Made by whoever writes it first: unique, URL-safe. */
  id: string
  /** The review session it belongs to. */
  session: string
  /** The change it was written on, if any. */
  entry?: string
  at: Anchor
  /** Markdown. */
  text: string
  /** ISO 8601. */
  created: string
  /** ISO 8601, once resolved. */
  resolved?: string
  /** The agent's answer when it resolved the note. */
  reply?: string
}

/** A review session as lists show it: when it began, its first note's first line, how many notes it has and how many are open. */
export interface Session {
  id: string
  /** ISO 8601: its first note's; none before the first. */
  started?: string
  title: string
  notes: number
  open: number
}

/** A session's summary from its notes, oldest first; and sessions newest first, one with no note yet before them. */
export const summary = (id: string, list: Note[]): Session => ({ id, ...(list[0] && { started: list[0].created }), title: list[0]?.text.split('\n')[0]!.trim().slice(0, 80) ?? '', notes: list.length, open: list.filter((n) => !n.resolved).length })
export const newestFirst = (a: Session, b: Session) => (b.started ? Date.parse(b.started) : Infinity) - (a.started ? Date.parse(a.started) : Infinity)

/** One stop of a tour: what to look at, and the agent's words on it. */
export interface TourStep {
  title: string
  at: Anchor
  /** Markdown. */
  text: string
}

/** A walk through a review entry that an agent wrote for its reviewer (`treefy tour --write`), in the order to read it. */
export interface Tour {
  entry: string
  title: string
  intro?: string
  steps: TourStep[]
  /** ISO 8601. */
  written: string
}

/** Where the UI reads its data: the local server, or a snapshot embedded in the page. */
export interface Source {
  /** Whether this is a snapshot: a page that holds its data and can't read more. */
  readonly snapshot: boolean
  projects(): Promise<string[]>
  project(name: string): Promise<Project>
  review(name: string, entry: string): Promise<Review>
  /** A file's text on one side of a review, or as the working tree holds it when `at` is left out; undefined when there is none. */
  file(name: string, path: string, at?: { entry: string; side: Side }): Promise<string | undefined>
  /** The commits that changed a path, newest first. */
  log(name: string, path: string): Promise<Commit[]>
  /** Every review session, and the active one: what the app shows and `treefy notes` reads. A snapshot keeps them in this browser. */
  sessions(name: string): Promise<{ active: string | null; sessions: Session[] }>
  /** Makes a session the active one, a new one before its first note too. */
  activate(name: string, id: string): Promise<void>
  /** A session's notes, open and resolved, oldest first. */
  notes(name: string, session: string): Promise<Note[]>
  /** Creates or replaces a note, by its id. */
  saveNote(name: string, note: Note): Promise<Note>
  deleteNote(name: string, id: string): Promise<void>
  /** The tour an agent wrote for an entry, if any. */
  tour(name: string, entry: string): Promise<Tour | undefined>
}

/** The key a snapshot stores a file's text under. */
export const fileKey = (path: string, at?: { entry: string; side: Side }) => (at ? `${at.entry}|${at.side}|${path}` : `||${path}`)

/** A page's embedded data, by project name: the project, the reviews, the files and the logs it read. */
export interface Snapshot {
  projects: Record<string, { project: Project; reviews: Record<string, Review>; files: Record<string, string>; logs: Record<string, Commit[]>; tours?: Record<string, Tour> }>
}
