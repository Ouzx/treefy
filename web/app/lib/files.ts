/** A folder: its name as shown, its path, then its folders and its files (whole paths). */
export interface Dir {
  name: string
  path: string
  dirs: Dir[]
  files: string[]
}

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
const base = (p: string) => p.slice(p.lastIndexOf('/') + 1)

/** Paths as folders and files, as VS Code lists them: folders first, then files, each by name; a folder whose only child is a folder shows as one, `a/b`. */
export function fileTree(paths: readonly string[]): Dir {
  const root: Dir = { name: '', path: '', dirs: [], files: [] }
  for (const p of paths) {
    let at = root
    const parts = p.split('/')
    for (const part of parts.slice(0, -1)) {
      const path = at.path ? `${at.path}/${part}` : part
      let next = at.dirs.find((d) => d.path === path)
      if (!next) at.dirs.push((next = { name: part, path, dirs: [], files: [] }))
      at = next
    }
    at.files.push(p)
  }
  const tidy = (d: Dir): Dir => {
    let x = d
    while (x !== root && !x.files.length && x.dirs.length === 1) x = { ...x.dirs[0]!, name: `${x.name}/${x.dirs[0]!.name}` }
    return { ...x, dirs: x.dirs.map(tidy).sort((a, b) => byName(a.name, b.name)), files: [...x.files].sort((a, b) => byName(base(a), base(b))) }
  }
  return tidy(root)
}
