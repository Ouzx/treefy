import { describe, expect, test } from 'bun:test'
import { fileTree, iconFor, type Dir } from './files'
import { file, fileExtensions, fileNames, folder, folderNames, svgs } from './material'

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

describe("iconFor: a path's icon in Material Icon Theme, as VS Code picks it", () => {
  test('a file by its exact name first, before its extension', () => {
    expect(iconFor('package.json')).toBe('nodejs')
    expect(iconFor('docker-compose.yml')).toBe('docker')
    expect(iconFor('data.json')).toBe('json')
  })

  test('else by the longest extension that matches', () => {
    expect(iconFor('index.d.ts')).toBe('typescript-def')
    expect(iconFor('files.test.ts')).toBe('test-ts')
    expect(iconFor('index.ts')).toBe('typescript')
    expect(iconFor('jquery.min.js')).toBe('javascript')
  })

  test('else the generic file icon', () => {
    expect(iconFor('notes.xyz')).toBe('file')
    expect(iconFor('notes')).toBe('file')
    expect(iconFor('notes.')).toBe('file')
  })

  test('a dotfile by its name, else what follows the dot is its extension', () => {
    expect(iconFor('.gitignore')).toBe('git')
    expect(iconFor('.env.local')).toBe('tune')
    expect(iconFor('.env')).toBe('tune')
    expect(iconFor('.bashrc')).toBe('console')
  })

  test('names and extensions in any case', () => {
    expect(iconFor('README.md')).toBe('readme')
    expect(iconFor('Dockerfile')).toBe('docker')
    expect(iconFor('LICENSE')).toBe('license')
    expect(iconFor('MAIN.TS')).toBe('typescript')
    expect(iconFor('SRC', { folder: true })).toBe('folder-src')
  })

  test('a full path by its last part, and that part under its folder first', () => {
    expect(iconFor('web/app/README.md')).toBe('readme')
    expect(iconFor('src/types/index.d.ts')).toBe('typescript-def')
    expect(iconFor('.github/workflows', { folder: true })).toBe('folder-gh-workflows')
    expect(iconFor('ci/.github/workflows', { folder: true })).toBe('folder-gh-workflows')
    expect(iconFor('src/workflows', { folder: true })).toBe('folder')
  })

  test('a folder by its name, closed or open; else the generic folder', () => {
    expect(iconFor('src', { folder: true })).toBe('folder-src')
    expect(iconFor('web/src', { folder: true, open: true })).toBe('folder-src-open')
    expect(iconFor('.vscode', { folder: true })).toBe('folder-vscode')
    expect(iconFor('__tests__', { folder: true })).toBe('folder-test')
    expect(iconFor('stuff', { folder: true })).toBe('folder')
    expect(iconFor('stuff', { folder: true, open: true })).toBe('folder-open')
  })

  test('an icon outside the set gives way to the next rule, then the generic icon', () => {
    // The pack draws Vite's logo for it, and Nim's for .nim, which the set leaves out
    expect(iconFor('vite.config.ts')).toBe('typescript')
    expect(iconFor('main.nim')).toBe('file')
    expect(iconFor('node_modules', { folder: true })).toBe('folder')
  })

  test('every icon the tables name is drawn, an open folder too, and each twin for light themes beside its icon', () => {
    const named = [file, folder, ...Object.keys(fileNames), ...Object.keys(fileExtensions), ...Object.keys(folderNames)]
    const open = [folder, ...Object.keys(folderNames)].map((f) => `${f}-open`)
    for (const icon of [...named, ...open]) expect(svgs[icon], icon).toStartWith('<svg')
    for (const icon of Object.keys(svgs).filter((n) => n.endsWith('_light'))) expect(svgs[icon.slice(0, -'_light'.length)], icon).toBeDefined()
    expect(svgs.toml_light).toBeDefined()
  })
})
