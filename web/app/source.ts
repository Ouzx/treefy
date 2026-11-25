import { fileKey, type Commit, type Project, type Review, type Side, type Snapshot, type Source } from './types'

const enc = encodeURIComponent

/** The local server's API (`treefy web`): one project, the repo it serves. */
export function api(): Source {
  const json = async <T>(url: string): Promise<T> => {
    const r = await fetch(url)
    if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? `${r.status} ${r.statusText}`)
    return r.json() as Promise<T>
  }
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
  }
}

/** A page's embedded data: everything it holds, nothing more. */
export function snapshot(s: Snapshot): Source {
  const p = (name: string) => {
    const x = s.projects[name]
    if (!x) throw new Error(`No project named ${name} in this snapshot`)
    return x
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
  }
}
