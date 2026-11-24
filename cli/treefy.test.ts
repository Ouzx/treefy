import { expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { t } from '../test/shape'

const samples = `${import.meta.dir}/../samples`

/** Runs the CLI in a folder; gives back what it prints, errors included. */
const treefy = (args: string[], cwd?: string) => {
  const run = Bun.spawnSync([process.execPath, `${import.meta.dir}/treefy.ts`, ...args], { cwd })
  return run.stdout.toString() + run.stderr.toString()
}

/** Writes files into a folder; null deletes one. */
const write = (dir: string, files: Record<string, string | null>) => {
  for (const [name, text] of Object.entries(files)) {
    if (text === null) rmSync(join(dir, name))
    else {
      mkdirSync(dirname(join(dir, name)), { recursive: true })
      writeFileSync(join(dir, name), text)
    }
  }
  return dir
}

const scratch = (files: Record<string, string>) => write(mkdtempSync(join(tmpdir(), 'treefy-')), files)

/** A Git repo: main commits `base`, and the checked-out feature branch commits `head` on top. */
const repo = (base: Record<string, string>, head: Record<string, string | null>) => {
  const dir = scratch(base)
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir })
  git('init', '-qb', 'main')
  git('add', '-A')
  git('commit', '-qm', 'base')
  git('checkout', '-qb', 'feature')
  write(dir, head)
  git('add', '-A')
  git('commit', '-qm', 'head')
  return dir
}

test('treefy diff marks the lines that changed between two versions of a flow', () => {
  expect(treefy(['diff', `${samples}/flow.before.txt`, `${samples}/flow.txt`])).toBe(readFileSync(`${samples}/flow.diff.md`, 'utf8'))
})

test('in Markdown docs, treefy diff compares the trees that changed, one diff block each', () => {
  const dir = scratch({
    'before.md': t(
      '# Backups', '', 'How a backup runs.', '',
      '```text', 'Upload job', '├── 1. success → mark files copied', '└── 2. failed → alert', '```', '',
      '```ts', 'const retries = 3', '```', '',
      '```text', 'Nightly run', '└── retry while W is open', '```', '',
    ),
    'after.md': t(
      '# Backups', '', 'How a backup runs, and what a failure sends.', '',
      '```text', 'Upload job', '├── 1. success → mark files copied', '└── 2. failed → alert', '    └── nothing sent → slots handed back', '```', '',
      '```text', 'Restore check', '└── a stale volume → back up now', '```', '',
      '```ts', 'const retries = 5', '```', '',
      '```text', 'Nightly run', '└── retry while W is open', '```', '',
    ),
  })
  expect(treefy(['diff', `${dir}/before.md`, `${dir}/after.md`])).toBe(t(
    '```diff', ' Upload job', ' ├── 1. success → mark files copied', ' └── 2. failed → alert', '+    └── nothing sent → slots handed back', '```', '',
    '```diff', '+Restore check', '+└── a stale volume → back up now', '```', '',
  ))
  expect(treefy(['diff', `${dir}/after.md`, `${dir}/after.md`])).toBe('')
})

test("treefy diff reads a doc's base version from Git as <rev>:<path>", () => {
  const dir = repo(
    { 'docs/flow.md': t('# Flow', '', '```text', 'Upload job', '└── 2. failed → alert', '```', '') },
    { 'docs/flow.md': t('# Flow', '', '```text', 'Upload job', '└── 2. failed → alert', '    └── nothing sent → slots handed back', '```', '') },
  )
  expect(treefy(['diff', 'main:docs/flow.md', 'docs/flow.md'], dir)).toBe(t(
    '```diff', ' Upload job', ' └── 2. failed → alert', '+    └── nothing sent → slots handed back', '```', '',
  ))
})
