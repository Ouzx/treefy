import { afterAll, describe, expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { symlinkSync } from 'node:fs'
import * as fx from '../test/fixture'
import { io } from './io'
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

const made: string[] = []
afterAll(() => { for (const dir of made) rmSync(dir, { recursive: true, force: true }) })
const scratch = (files: Record<string, string>) => {
  const dir = mkdtempSync(join(tmpdir(), 'treefy-'))
  made.push(dir)
  return write(dir, files)
}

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

test('treefy files lists the changed files as a tree with lines added and removed, each linked to its first hunk', () => {
  const ten = Array.from({ length: 10 }, (_, i) => `line ${i + 1}\n`).join('')
  const dir = repo(
    { 'README.md': 'treefy\n', 'src/job.ts': ten, 'src/old.ts': 'a\nb\n' },
    {
      'README.md': 'treefy\nPlain-text trees.\n',
      'src/job.ts': ten.replace('line 3', 'line three').replace('line 9', 'line nine'),
      'src/old.ts': null,
      'cli/treefy.ts': 'one\ntwo\nthree\n',
      'docs/how it works.md': 'a doc\n',
      'docs/logo.png': '\0PNG',
    },
  )
  // GitHub anchors a file's diff at diff-<sha256 of its path>, and a line at R<new line> or L<old line>
  const link = (path: string, line = '') => `<a href="https://github.com/o/r/pull/1/files#diff-${createHash('sha256').update(path).digest('hex')}${line}">`
  expect(treefy(['files', 'main', 'https://github.com/o/r/pull/1/files'], dir)).toBe(t(
    '<pre>',
    'Changed files ... +7 −4',
    `├── ${link('README.md', 'R2')}README.md</a> ... +1 −0`,
    '├── cli',
    `│   └── ${link('cli/treefy.ts', 'R1')}treefy.ts</a> ... +3 −0`,
    '├── docs',
    `│   ├── ${link('docs/how it works.md', 'R1')}how it works.md</a> ... +1 −0`,
    `│   └── ${link('docs/logo.png')}logo.png</a> .......... binary`,
    '└── src',
    `    ├── ${link('src/job.ts', 'R3')}job.ts</a> ... +2 −2`,
    `    └── ${link('src/old.ts', 'L1')}old.ts</a> ... +0 −2`,
    '</pre>',
    '',
  ))
})

test('given a PR body, treefy files writes the tree under its "## Changed files" heading, above the closing lines', () => {
  const dir = repo({ 'job.ts': 'a\n' }, { 'job.ts': 'b\n' })
  const body = `${scratch({ 'body.md': t('Summary.', '', '## Changed files', '', 'Closes #12', '') })}/body.md`
  expect(treefy(['files', 'main', 'https://github.com/o/r/pull/1/files', body], dir)).toBe('')
  const link = `<a href="https://github.com/o/r/pull/1/files#diff-${createHash('sha256').update('job.ts').digest('hex')}R1">`
  expect(readFileSync(body, 'utf8')).toBe(t(
    'Summary.', '', '## Changed files', '', '<pre>', 'Changed files ... +1 −1', `└── ${link}job.ts</a> ... +1 −1`, '</pre>', '', 'Closes #12', '',
  ))
  writeFileSync(body, 'Summary.\n')
  expect(treefy(['files', 'main', 'https://github.com/o/r/pull/1/files', body], dir)).toContain(`${body} has no "## Changed files" heading`)
})

test('treefy files links a file whose name holds $& or a quote, and escapes the link', () => {
  const dir = repo({ 'x$&y".ts': 'a\n' }, { 'x$&y".ts': 'b\n' })
  const anchor = `diff-${createHash('sha256').update('x$&y".ts').digest('hex')}R1`
  expect(treefy(['files', 'main', 'https://github.com/o/r/pull/1/files?w="1"&x'], dir)).toContain(
    `└── <a href="https://github.com/o/r/pull/1/files?w=&quot;1&quot;&amp;x#${anchor}">x$&amp;y&quot;.ts</a> ... +1 −1`,
  )
})

test('treefy diff pairs changed trees by their root line, and leaves out examples in longer fences', () => {
  const upload = ['```text', 'Upload job', '└── 2. failed → alert']
  const example = (leaf: string) => ['````markdown', '```text', 'Example', `└── ${leaf}`, '```', '````']
  const nightly = ['```text', 'Nightly run', '└── retry while W is open', '```']
  const dir = scratch({
    'before.md': t(...upload, '```', '', ...example('one'), '', ...nightly, ''),
    'after.md': t('```text', 'Restore check', '└── a stale volume → back up now', '```', '', ...upload, '    └── nothing sent → slots handed back', '```', '', ...example('two'), '', ...nightly, ''),
  })
  expect(treefy(['diff', `${dir}/before.md`, `${dir}/after.md`])).toBe(t(
    '```diff', '+Restore check', '+└── a stale volume → back up now', '```', '',
    '```diff', ' Upload job', ' └── 2. failed → alert', '+    └── nothing sent → slots handed back', '```', '',
  ))
})

test('treefy diff reads CRLF docs, and trees in fences indented under a list item', () => {
  const doc = (...leaf: string[]) =>
    t('1. The flow:', '   ```text', '   Legend: ① first', '   Upload job', '   └── 2. failed → alert', ...leaf, '   ```', '').replace(/\n/g, '\r\n')
  const dir = scratch({ 'before.md': doc(), 'after.md': doc('       └── nothing sent') })
  expect(treefy(['diff', `${dir}/before.md`, `${dir}/after.md`])).toBe(t(
    '```diff', ' Legend: ① first', ' Upload job', ' └── 2. failed → alert', '+    └── nothing sent', '```', '',
  ))
  expect(treefy(['diff', `${dir}/after.md`, `${dir}/after.md`])).toBe('')
})

test('treefy docs lists the tree docs here; given files, the ones whose nodes name them, with those nodes', () => {
  const dir = fx.repo({
    'src/job.ts': 'export function send(batch: string[]) {\n  return batch.length\n}\n',
    'src/retry.ts': 'export const again = 3\n',
    'docs/job.md': t(
      '# Uploads', '',
      '```text', 'Upload job (src/job.ts)', '├── pick the batch', '│     the oldest first, by src/job.ts:2', '└── send it → job.ts#send', '```', '',
      '## send it', '', 'A failure retries by `../src/retry.ts#again`.', '',
    ),
    'docs/notes.md': t('# Notes', '', 'Words come first, so this is no tree doc.', '', '```text', 'Upload job', '└── send it → src/job.ts#send', '```', ''),
    'docs/restore.md': t('# Restores', '', '```text', 'Restore check', '└── a stale volume → back up now (/src/retry.ts)', '```', ''),
  })
  expect(treefy(['docs'], dir)).toBe(t('docs/job.md: Uploads', 'docs/restore.md: Restores', ''))
  expect(treefy(['docs', 'src/job.ts'], dir)).toBe(t('docs/job.md: Uploads', '- Upload job (src/job.ts)', '- pick the batch (src/job.ts:2)', '- send it (job.ts#send)', ''))
  // Paths from the folder it runs in; a reference names a file from the repo's top, the doc's folder, or as the one file whose path ends with it
  expect(treefy(['docs', 'retry.ts'], `${dir}/src`)).toBe(t(
    'docs/job.md: Uploads', '- send it (../src/retry.ts#again)', 'docs/restore.md: Restores', '- a stale volume (/src/retry.ts)', '',
  ))
  expect(treefy(['docs', 'src/other.ts'], dir)).toBe('')
})

describe('treefy review', () => {
  const job = 'export function send(batch: string[]) {\n  return batch.length\n}\n'
  const doc = (tail = '') => `# Uploads\n\n\`\`\`text\nUpload job (src/job.ts)\n└── send it → src/job.ts#send\n\`\`\`\n${tail}`
  const SEND = job.replace('batch.length', 'batch.length > 0')

  test('prints the flows a branch changes, their sections, the flags and the code with its links', () => {
    const dir = fx.repo({ 'src/job.ts': job, 'docs/job.md': doc() })
    fx.branch(dir, 'wt/send', { 'src/job.ts': SEND, 'src/other.ts': 'x\n', 'docs/job.md': doc('\n## send it\n\nOne upload.\n') })
    expect(treefy(['review', 'wt/send'], dir)).toBe(t(
      `Review of the branch wt/send, since ${fx.git(dir, 'rev-parse', '--short', 'main').trim()}`,
      '',
      '## docs/job.md: Uploads (modified)',
      '',
      '```diff', ' Upload job (src/job.ts)', ' └── send it → src/job.ts#send', '```',
      '',
      '#### send it (added)',
      '',
      '```diff', '+One upload.', '```',
      '',
      '## Flags',
      '',
      '- src/other.ts: 1 hunk no node explains',
      '',
      '## Code',
      '',
      '- src/job.ts (modified)',
      '  - @@ -1,3 +1,3 @@ → docs/job.md › send it (src/job.ts#send)',
      '- src/other.ts (added)',
      '  - @@ -0,0 +1 @@',
      '',
    ))
  })

  test('--body prints a PR body: the flows under ## Flow, the flags to answer, and the heading treefy files writes under', () => {
    const dir = fx.repo({ 'src/job.ts': job, 'docs/job.md': doc(), 'README.md': 'treefy\n' })
    fx.branch(dir, 'wt/send', { 'src/job.ts': SEND, 'src/other.ts': 'x\n', 'docs/job.md': doc('\n## send it\n\nOne upload.\n') })
    expect(treefy(['review', 'wt/send', '--body'], dir)).toBe(t(
      '## Flow',
      '',
      '### docs/job.md: Uploads (modified)',
      '',
      '```diff', ' Upload job (src/job.ts)', ' └── send it → src/job.ts#send', '```',
      '',
      '#### send it (added)',
      '',
      '```diff', '+One upload.', '```',
      '',
      '## Flags',
      '',
      '- src/other.ts: 1 hunk no node explains',
      '',
      '## Changed files',
      '',
    ))
    // A change that touches no flow has no ## Flow
    fx.branch(dir, 'typo', { 'README.md': 'treefy, fixed\n' })
    expect(treefy(['review', 'typo', '--body'], dir)).toBe(t('## Flags', '', 'None.', '', '## Changed files', ''))
  })

  test('treefy check passes a PR body that answers every flag of the branch here, and fails naming each one it leaves unanswered', () => {
    const dir = fx.repo({ 'src/job.ts': job, 'docs/job.md': doc() })
    fx.branch(dir, 'wt/send', { 'src/job.ts': SEND, 'src/more.ts': 'y\n', 'src/other.ts': 'x\n' })
    fx.git(dir, 'checkout', '-q', 'wt/send')
    const body = `${fx.scratch()}/body.md`
    const check = (...flags: string[]) => {
      writeFileSync(body, t('Sends only full batches.', '', '## Flags', '', ...flags, '', '## Changed files', ''))
      const run = Bun.spawnSync([process.execPath, `${import.meta.dir}/treefy.ts`, 'check', body], { cwd: dir })
      return [run.exitCode, run.stdout.toString() + run.stderr.toString()]
    }
    expect(check('- src/more.ts: 1 hunk no node explains → a fixture, not code', '- src/other.ts: 1 hunk no node explains →')).toEqual([
      1,
      t(`treefy: ${body} leaves these flags unanswered; answer each as "- <flag> → <answer>":`, '- src/other.ts: 1 hunk no node explains', ''),
    ])
    expect(check('- src/more.ts: 1 hunk no node explains → a fixture, not code', '- src/other.ts: 1 hunk no node explains → one too')).toEqual([0, ''])
  })

  test("a changed section's diff block is fenced longer than the fences inside it, so they can't close it", () => {
    const dir = fx.repo({ 'src/job.ts': job, 'docs/job.md': doc('\n## send it\n\n```ts\nsend([])\n```\n') })
    fx.branch(dir, 'wt/send', { 'docs/job.md': doc('\n## send it\n\n```ts\nsend([])\n```\n\nOne upload.\n') })
    expect(treefy(['review', 'wt/send'], dir)).toContain(t('#### send it (changed)', '', '````diff', ' ```ts', ' send([])', ' ```', '+', '+One upload.', '````', ''))
  })

  test('--json prints the review, and what else there is to review here', () => {
    const dir = fx.repo({ 'src/job.ts': job, 'docs/job.md': doc() })
    fx.write(dir, { 'src/job.ts': SEND })
    const out = JSON.parse(treefy(['review', '--json'], dir))
    expect(out.target).toEqual({ kind: 'worktree', path: dir })
    expect(out.links).toEqual([{ file: 'src/job.ts', hunk: 0, doc: 'docs/job.md', node: '0.0', ref: 'src/job.ts#send', by: 'symbol', lines: { side: '+', first: 1, last: 3 } }])
    expect(out.root).toBe('docs/job.md')
    expect(out.flows.map(({ tree: _, ...f }: { tree: string }) => f)).toEqual([{ path: 'docs/job.md', title: 'Uploads', attach: [], variants: [] }])
  })

  test("a PR body mentions no one: an @ outside code is written @<!-- -->, and check asks for the line as the body holds it", () => {
    const dir = fx.repo({ 'src/job.ts': job, 'docs/job.md': doc() })
    fx.branch(dir, 'wt/at', { 'docs/job.md': doc().replace('# Uploads', '# Uploads for @alice, with `@backoff`').replace('└── send it', '└── send it, @bob') })
    const body = treefy(['review', '--body', 'wt/at'], dir)
    const flag = '- docs/job.md › send it, @<!-- -->bob: changed, with no code change behind it'
    expect(body).toContain('### docs/job.md: Uploads for @<!-- -->alice, with `@backoff` (modified)')
    expect(body).toContain(flag)
    expect(body.split('\n').filter((l) => !/^[ +-]/.test(l) && /@(?!<!-- -->)/.test(l.replace(/`[^`]*`/g, '')))).toEqual([])
    const file = `${fx.scratch()}/body.md`
    writeFileSync(file, body)
    fx.git(dir, 'checkout', '-q', 'wt/at')
    expect(treefy(['check', file], dir)).toContain(`\n${flag}`)
    writeFileSync(file, body.replace(flag, `${flag} → only words`))
    expect(treefy(['check', file], dir)).toBe('')
  })

  test('the CLI reads only regular files: a link to a device reads as no file', async () => {
    const dir = fx.scratch()
    symlinkSync('/dev/zero', `${dir}/zero.ts`)
    expect(await io.read(`${dir}/zero.ts`)).toBeUndefined()
  })

  test('a name that is no branch, worktree or commit is an error', () => {
    expect(treefy(['review', 'nope'], fx.repo({ 'a.ts': 'a\n' }))).toContain('no branch, worktree or commit named nope')
  })

  test('a word names a branch even where a folder has its name; a path to a worktree starts with . or /', () => {
    const dir = fx.repo({ 'src/job.ts': job, 'docs/job.md': doc() })
    fx.branch(dir, 'docs', { 'src/job.ts': SEND })
    expect(treefy(['review', 'docs'], dir)).toStartWith('Review of the branch docs,')
    fx.git(dir, 'worktree', 'add', '-q', '-b', 'wt/x', `${dir}/wt-x`, 'main')
    fx.write(`${dir}/wt-x`, { 'src/job.ts': SEND })
    expect(treefy(['review', './wt-x'], dir)).toStartWith(`Review of the uncommitted changes in ${dir}/wt-x,`)
  })
})
