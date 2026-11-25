import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { io } from '../cli/io'
import { commit, git, repo, scratch, write } from '../test/fixture'
import type { Note, Tour } from './app/types'
import { deleteNote, home, notes, resolveNote, saveNote, saveTour, tour } from './notes'

const note = (id: string, created: string, text = 'a note'): Note => ({ id, entry: 'branch:wt/send', at: { file: 'src/job.ts', lines: [1, 3] }, text, created })

describe('home', () => {
  test('a plain repo is its own home: its root, and a folder in its git folder', async () => {
    const dir = write(repo({ 'a.ts': 'a\n' }), { 'src/b.ts': 'b\n' })
    expect(await home(io, dir)).toEqual({ root: dir, store: `${dir}/.git/treefy` })
    expect(await home(io, `${dir}/src`)).toEqual({ root: dir, store: `${dir}/.git/treefy` })
  })

  test("a linked worktree's home is its main checkout", async () => {
    const dir = repo({ 'a.ts': 'a\n' })
    const other = `${scratch()}/wt-x`
    git(dir, 'worktree', 'add', '-q', '-b', 'wt/x', other)
    expect(await home(io, other)).toEqual({ root: dir, store: `${dir}/.git/treefy` })
  })

  test('a submodule, one inside it and a worktree of it: the outermost superproject', async () => {
    const inner = repo({ 'i.ts': 'i\n' })
    const lib = repo({ 'l.ts': 'l\n' })
    git(lib, 'submodule', 'add', '-q', inner, 'inner')
    commit(lib, {}, 'add inner')
    const ws = repo({ '.gitignore': 'worktrees/\n' })
    git(ws, 'submodule', 'add', '-q', lib, 'lib')
    git(ws, 'submodule', 'update', '-q', '--init', '--recursive')
    commit(ws, {}, 'add lib')
    git(`${ws}/lib`, 'worktree', 'add', '-q', '-b', 'wt/x', `${ws}/worktrees/wt-lib-x`)
    // Their git folders are in the workspace's: .git/modules/lib, .git/modules/lib/modules/inner
    expect(git(`${ws}/lib/inner`, 'rev-parse', '--git-common-dir').trim()).toBe(`${ws}/.git/modules/lib/modules/inner`)
    for (const dir of [`${ws}/lib`, `${ws}/lib/inner`, `${ws}/worktrees/wt-lib-x`]) expect(await home(io, dir)).toEqual({ root: ws, store: `${ws}/.git/treefy` })
  })

  test('a submodule that keeps its git folder in its checkout, as adding an existing clone leaves it, and a worktree of it', async () => {
    const lib = repo({ 'l.ts': 'l\n' })
    const ws = repo({ '.gitignore': 'worktrees/\n' })
    git(ws, 'clone', '-q', lib, 'lib')
    git(ws, 'submodule', 'add', '-q', lib, 'lib')
    commit(ws, {}, 'add lib')
    git(`${ws}/lib`, 'worktree', 'add', '-q', '-b', 'wt/x', `${ws}/worktrees/wt-lib-x`)
    expect(statSync(`${ws}/lib/.git`).isDirectory()).toBe(true)
    for (const dir of [`${ws}/lib`, `${ws}/worktrees/wt-lib-x`]) expect(await home(io, dir)).toEqual({ root: ws, store: `${ws}/.git/treefy` })
  })

  test('outside a repo, it says so', async () => {
    await expect(home(io, scratch())).rejects.toThrow(/not a git repository/)
  })
})

describe('the store', () => {
  test('notes: oldest first, a note saved again replaced whole in one write, deleted, resolved with a reply', () => {
    const store = `${scratch()}/treefy`
    expect(notes(store)).toEqual([])
    saveNote(store, note('late', '2026-11-25T10:00:00.000Z'))
    saveNote(store, note('early', '2026-11-25T09:00:00.000Z'))
    expect(notes(store).map((n) => n.id)).toEqual(['early', 'late'])

    // Replaced by id: a new file renamed over the old one, so a reader never sees half of it, and no temp file is left
    const file = `${store}/notes.json`
    const before = statSync(file).ino
    expect(saveNote(store, note('late', '2026-11-25T10:00:00.000Z', 'changed'))).toEqual(note('late', '2026-11-25T10:00:00.000Z', 'changed'))
    expect(statSync(file).ino).not.toBe(before)
    expect(readdirSync(store)).toEqual(['notes.json'])
    expect(notes(store).map((n) => [n.id, n.text])).toEqual([['early', 'a note'], ['late', 'changed']])
    expect(JSON.parse(readFileSync(file, 'utf8'))).toHaveLength(2)

    const done = resolveNote(store, 'early', 'Made it a setting.')
    expect(done).toEqual({ ...note('early', '2026-11-25T09:00:00.000Z'), resolved: expect.stringMatching(/^\d{4}-\d\d-\d\dT/), reply: 'Made it a setting.' })
    expect(Date.now() - Date.parse(done.resolved!)).toBeLessThan(60_000)
    expect(notes(store)[0]).toEqual(done)
    expect(() => resolveNote(store, 'nope')).toThrow('no note nope')

    expect(deleteNote(store, 'late')).toBe(true)
    expect(deleteNote(store, 'late')).toBe(false)
    expect(notes(store).map((n) => n.id)).toEqual(['early'])
  })

  test('tours: one file each, by entry, which no entry can lead out of the folder', () => {
    const store = `${scratch()}/treefy`
    const entry = 'worktree:/x/../../../y'
    const t: Tour = { entry, title: 'Send only full batches', steps: [{ title: 'send it', at: { doc: 'docs/job.md', node: 'send it' }, text: 'Why.' }], written: '2026-11-25T10:00:00.000Z' }
    expect(tour(store, entry)).toBeUndefined()
    saveTour(store, t)
    expect(tour(store, entry)).toEqual(t)
    expect(readdirSync(`${store}/tours`)).toEqual([`${encodeURIComponent(entry)}.json`])
    saveTour(store, { ...t, title: 'Again' })
    expect(tour(store, entry)?.title).toBe('Again')
    expect(readdirSync(`${store}/tours`)).toHaveLength(1)
  })
})
