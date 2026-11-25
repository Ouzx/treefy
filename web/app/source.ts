import { fileKey, type Commit, type Note, type Project, type Review, type Side, type Snapshot, type Source, type Tour } from './types'

const enc = encodeURIComponent
const oldestFirst = (a: Note, b: Note) => Date.parse(a.created) - Date.parse(b.created)

/** The local server's API (`treefy web`): one project, the repo it serves. */
export function api(): Source {
  const ok = async (r: Response) => {
    if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? `${r.status} ${r.statusText}`)
    return r
  }
  const json = async <T>(url: string, init?: RequestInit): Promise<T> => (await ok(await fetch(url, init))).json() as Promise<T>
  return {
    snapshot: false,
    projects: () => json<string[]>('/api/projects'),
    project: () => json<Project>('/api/project'),
    review: (_, entry) => json<Review>(`/api/review?entry=${enc(entry)}`),
    async file(_, path, at) {
      const r = await fetch(`/api/file?path=${enc(path)}${at ? `&entry=${enc(at.entry)}&side=${at.side}` : ''}`)
      return r.ok ? r.text() : undefined
    },
    log: (_, path) => json<Commit[]>(`/api/log?path=${enc(path)}`),
    notes: (_, entry) => json<Note[]>(`/api/notes?entry=${enc(entry)}`),
    saveNote: (_, note) => json<Note>('/api/notes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(note) }),
    async deleteNote(_, id) {
      await ok(await fetch(`/api/notes?id=${enc(id)}`, { method: 'DELETE' }))
    },
    async tour(_, entry) {
      const r = await fetch(`/api/tour?entry=${enc(entry)}`)
      return r.status === 404 ? undefined : ((await ok(r)).json() as Promise<Tour>)
    },
  }
}

/** A page's embedded data: everything it holds, nothing more; and the notes left on it, in this browser. */
export function snapshot(s: Snapshot): Source {
  const p = (name: string) => {
    const x = s.projects[name]
    if (!x) throw new Error(`No project named ${name} in this snapshot`)
    return x
  }
  // A page may have no storage (an artifact's frame, a private window) or be refused it: then its notes last as long as the page
  const memory: Record<string, Note[]> = {}
  const kept = (name: string): Note[] => {
    try {
      const saved = localStorage.getItem(`treefy:notes:${name}`)
      if (saved !== null) return JSON.parse(saved) as Note[]
    } catch {}
    return memory[name] ?? []
  }
  const keep = (name: string, list: Note[]) => {
    memory[name] = list
    try {
      localStorage.setItem(`treefy:notes:${name}`, JSON.stringify(list))
    } catch {}
  }
  return {
    snapshot: true,
    projects: async () => Object.keys(s.projects),
    project: async (name) => p(name).project,
    async review(name, entry) {
      const r = p(name).reviews[entry]
      if (!r) throw new Error('This snapshot holds no review for that entry')
      return r
    },
    file: async (name, path, at?: { entry: string; side: Side }) => p(name).files[fileKey(path, at)],
    log: async (name, path) => p(name).logs[path] ?? [],
    notes: async (name, entry) => kept(name).filter((n) => n.entry === entry).sort(oldestFirst),
    async saveNote(name, note) {
      keep(name, [...kept(name).filter((n) => n.id !== note.id), note])
      return note
    },
    deleteNote: async (name, id) => keep(name, kept(name).filter((n) => n.id !== id)),
    tour: async (name, entry) => p(name).tours?.[entry],
  }
}
