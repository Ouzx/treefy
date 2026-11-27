import { describe, expect, test } from 'bun:test'
import { fileTree, type Dir } from './files'

/** A folder as an outline: each folder's name with a slash, its files' names, indented by depth. */
const outline = (d: Dir, depth = 0): string[] => [
  ...d.dirs.flatMap((x) => [`${'  '.repeat(depth)}${x.name}/`, ...outline(x, depth + 1)]),
  ...d.files.map((f) => `${'  '.repeat(depth)}${f.slice(f.lastIndexOf('/') + 1)}`),
]

describe('fileTree: paths as folders and files, as VS Code lists them', () => {
  test('folders hold their files and folders; files keep their whole path', () => {
    const t = fileTree(['src/a.ts', 'src/b/c.ts', 'README.md'])
    expect(outline(t)).toEqual(['src/', '  b/', '    c.ts', '  a.ts', 'README.md'])
    expect(t.dirs[0]!.dirs[0]!.files).toEqual(['src/b/c.ts'])
    expect(t.dirs[0]!.dirs[0]!.path).toBe('src/b')
  })

  test('a folder whose only child is a folder shows as one, its names joined', () => {
    const t = fileTree(['web/app/ui/Tree.tsx', 'web/app/ui/Review.tsx', 'web/app/lib/tree.ts'])
    expect(outline(t)).toEqual(['web/app/', '  lib/', '    tree.ts', '  ui/', '    Review.tsx', '    Tree.tsx'])
    expect(t.dirs[0]!.path).toBe('web/app')
  })

  test('folders before files, each by name, case aside and numbers as numbers', () => {
    expect(outline(fileTree(['b.ts', 'a.ts', 'z/x.ts', 'A/y.ts', 'f10.ts', 'f9.ts']))).toEqual(['A/', '  y.ts', 'z/', '  x.ts', 'a.ts', 'b.ts', 'f9.ts', 'f10.ts'])
  })

  test('no paths, no folders', () => {
    expect(fileTree([])).toEqual({ name: '', path: '', dirs: [], files: [] })
  })
})
