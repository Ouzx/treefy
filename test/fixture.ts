import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

/** Files to write, by path; null deletes one. */
export type Files = Record<string, string | null>

const made: string[] = []
/** Removes every folder the tests made; test/clean.ts runs it once, after all test files (this module loads once for all of them). */
export const clean = () => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
}

/** A new empty folder, removed after the tests. */
export const scratch = () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'treefy-')))
  made.push(dir)
  return dir
}

/** Runs git in a folder, as a test author with no hooks or signing. */
export const git = (dir: string, ...args: string[]) =>
  execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', '-c', 'protocol.file.allow=always', ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })

export const write = (dir: string, files: Files) => {
  for (const [name, text] of Object.entries(files)) {
    if (text === null) rmSync(join(dir, name))
    else {
      mkdirSync(dirname(join(dir, name)), { recursive: true })
      writeFileSync(join(dir, name), text)
    }
  }
  return dir
}

/** Writes files and commits them all. */
export const commit = (dir: string, files: Files, message = 'change') => {
  write(dir, files)
  git(dir, 'add', '-A')
  git(dir, 'commit', '-qm', message)
  return git(dir, 'rev-parse', 'HEAD').trim()
}

/** A repo whose `main` commits `files`. */
export const repo = (files: Files, dir = scratch()) => {
  git(dir, 'init', '-qb', 'main')
  commit(dir, files, 'base')
  return dir
}

/** A branch cut from main that commits `files`; main stays checked out. */
export const branch = (dir: string, name: string, files: Files) => {
  git(dir, 'checkout', '-qb', name, 'main')
  commit(dir, files, name)
  git(dir, 'checkout', '-q', 'main')
}

/** Joins lines, so a file reads top to bottom in a test. */
export const t = (...lines: string[]) => lines.join('\n')
