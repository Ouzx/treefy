import { batch, effect, signal } from '@preact/signals'
import type { Review } from '../../src'
import { store as kept } from './lib/util'
import type { Project, Side, Source } from './types'

export type View = 'overview' | 'review' | 'atlas' | 'docs' | 'files'
export type Mode = 'split' | 'map' | 'flags'

/** Where the app stands: the view, and what it shows. */
export interface Route {
  view: View
  /** The review entry (review, atlas, files at a review's side). */
  entry?: string
  /** The tree doc shown (review's flow, docs page). */
  doc?: string
  /** A node id: in the review's diff tree, or in the docs page's tree. */
  node?: string
  /** Review: the selected hunk's file. Files: the path shown. */
  file?: string
  hunk?: number
  mode?: Mode
  line?: number
  /** Files: a symbol to show, by the core's symbolLines. */
  symbol?: string
  side?: Side
}

export const src = signal<Source>(null as unknown as Source)
export const names = signal<string[]>([])
export const name = signal('')
export const project = signal<Project | undefined>(undefined)
export const failure = signal<string | undefined>(undefined)
export const route = signal<Route>({ view: 'overview' })
export const reviews = signal<ReadonlyMap<string, Review>>(new Map())
export const loading = signal<ReadonlySet<string>>(new Set())
export const errors = signal<ReadonlyMap<string, string>>(new Map())
export const theme = signal<'system' | 'light' | 'dark'>(kept.get('treefy:theme', 'system'))
export const paletteOpen = signal(false)
export const helpOpen = signal(false)
export const toasts = signal<{ id: number; text: string }[]>([])

// A page that embeds the app (an artifact viewer) may set data-theme itself: only a theme this app set is cleared
let ours = false
effect(() => {
  const t = theme.value
  kept.set('treefy:theme', t)
  const root = document.documentElement
  if (t !== 'system') root.setAttribute('data-theme', t)
  else if (ours) root.removeAttribute('data-theme')
  ours = t !== 'system'
})

let next = 0
export function toast(text: string) {
  const id = ++next
  toasts.value = [...toasts.value, { id, text }]
  setTimeout(() => (toasts.value = toasts.value.filter((t) => t.id !== id)), 2600)
}

export const go = (r: Route) => (route.value = r)
export const patch = (r: Partial<Route>) => (route.value = { ...route.value, ...r })

/** Opens a project: forgets the last one's reviews and reads the new one. */
export async function open(projectName: string) {
  batch(() => {
    name.value = projectName
    project.value = undefined
    reviews.value = new Map()
    errors.value = new Map()
    failure.value = undefined
  })
  try {
    project.value = await src.value.project(projectName)
  } catch (e) {
    failure.value = e instanceof Error ? e.message : String(e)
  }
}

const pending = new Map<string, Promise<Review>>()
/** A review, read once per project and entry; concurrent asks share one read. */
export function loadReview(entry: string): Promise<Review> {
  const have = reviews.value.get(entry)
  if (have) return Promise.resolve(have)
  const key = `${name.value}\u0000${entry}`
  let p = pending.get(key)
  if (!p) {
    loading.value = new Set(loading.value).add(entry)
    p = src.value
      .review(name.value, entry)
      .then((r) => {
        reviews.value = new Map(reviews.value).set(entry, r)
        return r
      })
      .catch((e: unknown) => {
        errors.value = new Map(errors.value).set(entry, e instanceof Error ? e.message : String(e))
        throw e
      })
      .finally(() => {
        pending.delete(key)
        const s = new Set(loading.value)
        s.delete(entry)
        loading.value = s
      })
    pending.set(key, p)
  }
  return p
}

/** Per review, kept in this browser: the nodes marked reviewed (`doc#node`), and the answers to its flags (by flag text). */
export const reviewed = signal<ReadonlySet<string>>(new Set())
export const answers = signal<Readonly<Record<string, string>>>({})
let marksOf = ''
const keyOf = (kind: string, entry: string) => `treefy:${kind}:${name.value}:${entry}`
effect(() => {
  const entry = route.value.entry ?? ''
  const at = `${name.value}\u0000${entry}`
  if (at === marksOf) return
  marksOf = at
  reviewed.value = new Set(kept.get<string[]>(keyOf('reviewed', entry), []))
  answers.value = kept.get<Record<string, string>>(keyOf('answers', entry), {})
})
export function toggleReviewed(key: string, on?: boolean) {
  const s = new Set(reviewed.value)
  if (on ?? !s.has(key)) s.add(key)
  else s.delete(key)
  reviewed.value = s
  kept.set(keyOf('reviewed', route.value.entry ?? ''), [...s])
}
export function setAnswer(flag: string, text: string) {
  answers.value = { ...answers.value, [flag]: text }
  kept.set(keyOf('answers', route.value.entry ?? ''), answers.value)
}

/** A route as a page hash (`#review?entry=…&doc=…`), and back. Only the local app keeps routes in its address. */
export function toHash(r: Route) {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(r)) if (k !== 'view' && v !== undefined && v !== '') p.set(k, String(v))
  const q = p.toString()
  return `#${r.view}${q ? `?${q}` : ''}`
}
export function fromHash(hash: string): Route | undefined {
  const m = /^#(overview|review|atlas|docs|files)(?:\?(.*))?$/.exec(hash)
  if (!m) return undefined
  const r: Route = { view: m[1] as View }
  for (const [k, v] of new URLSearchParams(m[2] ?? '')) (r as unknown as Record<string, unknown>)[k] = k === 'hunk' || k === 'line' ? Number(v) : v
  return r
}
