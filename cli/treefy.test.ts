import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

const samples = `${import.meta.dir}/../samples`

/** Runs the CLI; gives back what it prints, errors included. */
const treefy = (...args: string[]) => {
  const run = Bun.spawnSync([process.execPath, `${import.meta.dir}/treefy.ts`, ...args])
  return run.stdout.toString() + run.stderr.toString()
}

test('treefy diff marks the lines that changed between two versions of a flow', () => {
  expect(treefy('diff', `${samples}/flow.before.txt`, `${samples}/flow.txt`)).toBe(readFileSync(`${samples}/flow.diff.md`, 'utf8'))
})
