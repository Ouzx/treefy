import { expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { t } from '../test/shape'

const samples = `${import.meta.dir}/../samples`

/** Runs the CLI; gives back what it prints, errors included. */
const treefy = (...args: string[]) => {
  const run = Bun.spawnSync([process.execPath, `${import.meta.dir}/treefy.ts`, ...args])
  return run.stdout.toString() + run.stderr.toString()
}

/** Writes files into a new scratch folder and gives back its path. */
const scratch = (files: Record<string, string>) => {
  const dir = mkdtempSync(join(tmpdir(), 'treefy-'))
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text)
  return dir
}

test('treefy diff marks the lines that changed between two versions of a flow', () => {
  expect(treefy('diff', `${samples}/flow.before.txt`, `${samples}/flow.txt`)).toBe(readFileSync(`${samples}/flow.diff.md`, 'utf8'))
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
  expect(treefy('diff', `${dir}/before.md`, `${dir}/after.md`)).toBe(t(
    '```diff', ' Upload job', ' ├── 1. success → mark files copied', ' └── 2. failed → alert', '+    └── nothing sent → slots handed back', '```', '',
    '```diff', '+Restore check', '+└── a stale volume → back up now', '```', '',
  ))
  expect(treefy('diff', `${dir}/after.md`, `${dir}/after.md`)).toBe('')
})
