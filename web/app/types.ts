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
}

/** The key a snapshot stores a file's text under. */
export const fileKey = (path: string, at?: { entry: string; side: Side }) => (at ? `${at.entry}|${at.side}|${path}` : `||${path}`)

/** A page's embedded data, by project name: the project, the reviews, the files and the logs it read. */
export interface Snapshot {
  projects: Record<string, { project: Project; reviews: Record<string, Review>; files: Record<string, string>; logs: Record<string, Commit[]> }>
}
